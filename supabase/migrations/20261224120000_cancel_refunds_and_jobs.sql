-- Phase 8: cancelling with a refund preview, sending refunds safely, and the scheduled jobs.
-- docs/05 (cancel-booking, jobs), docs/08 (Cancelling, Refunds), docs/13.

-- ───────────── Refunds: who is sending them ─────────────
-- claimed_at: when the send-refunds job last took the refund. attempts: how many times.
-- A refund in `processing` with no provider_id was claimed, but Paystack's answer never came.
alter table refunds
  add column claimed_at timestamptz,
  add column attempts   integer not null default 0;

-- ───────────── The refund for a cancel, in one place ─────────────
-- Used by cancel_preview() and cancel_booking(), so what a guest is shown and what they get
-- back can't disagree (docs/05). Internal: only the two functions below call it.
create function cancel_refund(b public.bookings, p_actor uuid) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare s public.app_settings; days integer; by_guest boolean;
begin
  if p_actor is null or b.id is null then raise exception 'booking_not_found'; end if;
  by_guest := p_actor = b.guest_id;
  if not by_guest and p_actor <> b.host_id
     and not exists (select 1 from public.user_roles where user_id = p_actor and role = 'operator') then
    raise exception 'booking_not_found'; end if;
  if b.status = 'held' then return 0; end if;
  if b.status <> 'confirmed' then raise exception 'cannot_cancel'; end if;
  select * into s from public.app_settings;
  days := b.check_in - (now() at time zone 'Africa/Lagos')::date;
  if by_guest and days <= 0 then raise exception 'cannot_cancel'; end if;
  return case
    when not by_guest                  then b.total_kobo
    when days >= s.full_refund_days    then b.total_kobo
    when days >= s.partial_refund_days then round(b.total_kobo * s.partial_refund_bps / 10000.0)::bigint
    else 0 end;
end $$;
revoke all on function cancel_refund(public.bookings, uuid) from public, anon, authenticated, service_role;

-- What cancelling would give back, without cancelling.
create function cancel_preview(p_booking uuid, p_actor uuid) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare b public.bookings;
begin
  if p_actor is null then raise exception 'booking_not_found'; end if;
  select * into b from public.bookings where id = p_booking;
  if not found then raise exception 'booking_not_found'; end if;
  if not exists (select 1 from public.profiles where id = p_actor and deleted_at is null) then
    raise exception 'account_not_found'; end if;
  return public.cancel_refund(b, p_actor);
end $$;
revoke all on function cancel_preview(uuid, uuid) from public, anon, authenticated;
grant execute on function cancel_preview(uuid, uuid) to service_role;

-- cancel_booking(): now takes its locks in the agreed order (listing, profile, booking), refuses a
-- deleted account, and works out the refund with cancel_refund().
create or replace function cancel_booking(p_booking uuid, p_actor uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; pay public.payments; lid uuid; amount bigint;
begin
  if p_actor is null then raise exception 'booking_not_found'; end if;
  select listing_id into lid from public.bookings where id = p_booking;
  if lid is null then raise exception 'booking_not_found'; end if;
  perform 1 from public.listings where id = lid for update;
  perform 1 from public.profiles where id = p_actor and deleted_at is null for share;
  if not found then raise exception 'account_not_found'; end if;
  select * into b from public.bookings where id = p_booking for update;
  amount := public.cancel_refund(b, p_actor);
  if amount > 0 then
    select * into pay from public.payments where booking_id = b.id and status = 'succeeded'
       and not exists (select 1 from public.refunds r where r.payment_id = payments.id) order by paid_at limit 1;
    if not found then raise exception 'payment_not_found'; end if;   -- an operator sorts this out
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor where id = b.id;
  update public.payouts set status = 'withheld', note = 'booking cancelled' where booking_id = b.id and status = 'due';
  if amount > 0 then
    insert into public.refunds (payment_id, amount_kobo, reason) values (pay.id, amount, 'cancelled');
  end if;
  return amount;
end $$;
revoke all on function cancel_booking(uuid, uuid) from public, anon, authenticated;
grant execute on function cancel_booking(uuid, uuid) to service_role;

-- ───────────── send-refunds ─────────────
-- Claims up to p_limit refunds. Two jobs at once never get the same one (skip locked).
--   send:  new, send it to Paystack.
--   find:  claimed over 15 minutes ago and Paystack's answer never came. Look for it at Paystack
--          before sending again, never resend blindly (docs/08).
--   check: sent over 6 hours ago with no news from the webhook. Ask Paystack how it is going.
create function claim_refunds(p_limit integer)
returns table (refund_id uuid, transaction_reference text, amount_kobo bigint, mode text, provider_id text)
language sql security definer set search_path = '' as $$
  with picked as (
    select r.id,
           case when r.status = 'requested' then 'send' when r.provider_id is null then 'find' else 'check' end as mode
      from public.refunds r
     where r.status = 'requested'
        or (r.status = 'processing' and r.provider_id is null     and r.claimed_at < now() - interval '15 minutes')
        or (r.status = 'processing' and r.provider_id is not null and r.claimed_at < now() - interval '6 hours')
     order by r.created_at
     limit greatest(p_limit, 0)
       for update of r skip locked),
  claimed as (
    update public.refunds r set status = 'processing', claimed_at = now(), attempts = r.attempts + 1
      from picked where r.id = picked.id
    returning r.id, r.payment_id, r.amount_kobo, picked.mode, r.provider_id)
  select c.id, p.reference, c.amount_kobo, c.mode, c.provider_id
    from claimed c join public.payments p on p.id = c.payment_id;
$$;

-- Paystack accepted the refund: keep its id. Nothing is resent once this is set.
create function refund_sent(p_refund uuid, p_provider_id text) returns void
language sql security definer set search_path = '' as $$
  update public.refunds set provider_id = coalesce(provider_id, p_provider_id), claimed_at = now()
   where id = p_refund and status = 'processing';
$$;

-- What Paystack says about a refund, from the webhook or a check. Processed and failed are final,
-- so a late or out-of-order message never moves a refund backwards.
-- Returns updated | unchanged | unknown.
create function set_refund_status(p_refund uuid, p_status refund_status, p_provider_id text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare r public.refunds;
begin
  select * into r from public.refunds where id = p_refund for update;
  if not found then return 'unknown'; end if;
  if r.status in ('processed', 'failed') or p_status = 'requested' then return 'unchanged'; end if;
  if r.status = p_status and (p_provider_id is null or r.provider_id is not distinct from p_provider_id) then
    return 'unchanged'; end if;
  update public.refunds
     set status = p_status,
         provider_id = coalesce(r.provider_id, p_provider_id),
         claimed_at = case when p_status = 'processing' then now() else r.claimed_at end
   where id = p_refund;
  return 'updated';
end $$;

-- Which of our refunds a Paystack message is about: by Paystack's refund id, or else by the
-- payment's reference when exactly one refund is still open for that payment.
create function find_refund(p_provider_id text, p_transaction_reference text) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.id from public.refunds r where p_provider_id is not null and r.provider_id = p_provider_id limit 1),
    (select (array_agg(r.id))[1] from public.refunds r join public.payments p on p.id = r.payment_id
      where p_transaction_reference is not null and p.reference = p_transaction_reference
        and r.status in ('requested', 'processing', 'needs_attention')
     having count(*) = 1));
$$;

-- ───────────── reconcile-payments ─────────────
-- Payments still unpaid after 10 minutes, for up to 3 days, newest first (docs/05).
create function payments_to_reconcile(p_limit integer) returns setof text
language sql stable security definer set search_path = '' as $$
  select reference from public.payments
   where status = 'initialized'
     and created_at <= now() - interval '10 minutes' and created_at > now() - interval '3 days'
   order by created_at desc
   limit greatest(p_limit, 0);
$$;

-- ───────────── clean-up ─────────────
create function clean_up() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare logs integer; limits integer; tokens integer;
begin
  delete from public.search_logs where created_at < now() - interval '90 days';
  get diagnostics logs = row_count;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  get diagnostics limits = row_count;
  delete from public.push_tokens where updated_at < now() - interval '90 days';
  get diagnostics tokens = row_count;
  return jsonb_build_object('search_logs', logs, 'rate_limits', limits, 'push_tokens', tokens);
end $$;

revoke all on function claim_refunds(integer), refund_sent(uuid, text),
  set_refund_status(uuid, refund_status, text), find_refund(text, text),
  payments_to_reconcile(integer), clean_up() from public, anon, authenticated;
grant execute on function claim_refunds(integer), refund_sent(uuid, text),
  set_refund_status(uuid, refund_status, text), find_refund(text, text),
  payments_to_reconcile(integer), clean_up() to service_role;

-- ───────────── The schedule ─────────────
-- Jobs that are only SQL run in the database. The two that call Paystack go to the `jobs`
-- function, with its address and key kept in Supabase Vault (`jobs_url`, `jobs_secret`).
-- Until both are stored (a hosted project), those two do nothing.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create function call_jobs_function(p_job text) returns void
language plpgsql security definer set search_path = '' as $$
declare url text; key text;
begin
  select decrypted_secret into url from vault.decrypted_secrets where name = 'jobs_url';
  select decrypted_secret into key from vault.decrypted_secrets where name = 'jobs_secret';
  if url is null or key is null then return; end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('job', p_job),
    headers := jsonb_build_object('content-type', 'application/json', 'x-jobs-key', key),
    timeout_milliseconds := 55000);
end $$;
revoke all on function call_jobs_function(text) from public, anon, authenticated, service_role;

select cron.schedule('expire-holds', '* * * * *', 'select public.expire_holds()');
select cron.schedule('complete-stays', '0 11 * * *', 'select public.complete_stays()');   -- 12:00 Lagos
select cron.schedule('clean-up', '30 2 * * *', 'select public.clean_up()');               -- 03:30 Lagos
select cron.schedule('reconcile-payments', '*/5 * * * *', $$select public.call_jobs_function('reconcile-payments')$$);
select cron.schedule('send-refunds', '2-59/5 * * * *', $$select public.call_jobs_function('send-refunds')$$);
