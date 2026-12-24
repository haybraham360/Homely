-- Phase 8 database review: refunds are never matched to, or resent for, the wrong thing.

-- ───────────── claim_refunds ─────────────
-- created_at: how far back to look for the refund at Paystack; it can't exist there before our row.
-- stuck: the answer was lost 8 times (about 2 hours). It goes to needs_attention for an operator.
drop function claim_refunds(integer);
create function claim_refunds(p_limit integer)
returns table (refund_id uuid, transaction_reference text, amount_kobo bigint, mode text, provider_id text, created_at timestamptz)
language sql security definer set search_path = '' as $$
  with picked as (
    select r.id,
           case when r.status = 'requested' then 'send'
                when r.provider_id is not null then 'check'
                when r.attempts >= 8 then 'stuck'
                else 'find' end as mode
      from public.refunds r
     where r.status = 'requested'
        or (r.status = 'processing' and coalesce(r.claimed_at, r.created_at)
              < now() - case when r.provider_id is null then interval '15 minutes' else interval '6 hours' end)
     order by r.created_at
     limit greatest(p_limit, 0)
       for update of r skip locked),
  claimed as (
    update public.refunds r
       set status = case when picked.mode = 'stuck' then 'needs_attention' else 'processing' end::public.refund_status,
           claimed_at = now(), attempts = r.attempts + 1
      from picked where r.id = picked.id
    returning r.id, r.payment_id, r.amount_kobo, picked.mode, r.provider_id, r.created_at)
  select c.id, p.reference, c.amount_kobo, c.mode, c.provider_id, c.created_at
    from claimed c join public.payments p on p.id = c.payment_id;
$$;

-- ───────────── set_refund_status ─────────────
-- A message about a different Paystack refund than the one we sent changes nothing: 'mismatch'.
-- Returns updated | unchanged | unknown | mismatch.
create or replace function set_refund_status(p_refund uuid, p_status refund_status, p_provider_id text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare r public.refunds;
begin
  select * into r from public.refunds where id = p_refund for update;
  if not found then return 'unknown'; end if;
  if r.provider_id <> p_provider_id then return 'mismatch'; end if;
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

-- ───────────── find_refund ─────────────
-- By Paystack's id. Otherwise by payment and exact amount, and only a refund that was sent and is
-- waiting for its id: one still `requested` never reached Paystack, so a refund made by hand in
-- the dashboard can't tick it off.
drop function find_refund(text, text);
create function find_refund(p_provider_id text, p_transaction_reference text, p_amount_kobo bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.id from public.refunds r where r.provider_id = p_provider_id limit 1),
    (select (array_agg(r.id))[1] from public.refunds r join public.payments p on p.id = r.payment_id
      where p.reference = p_transaction_reference and r.amount_kobo = p_amount_kobo
        and r.provider_id is null and r.attempts > 0 and r.status in ('processing', 'needs_attention')
     having count(*) = 1));
$$;

-- ───────────── payments_to_reconcile ─────────────
-- The least recently checked first, so many abandoned payments can't hide a real one. Payments
-- over an hour old are checked hourly.
alter table payments add column checked_at timestamptz;
create or replace function payments_to_reconcile(p_limit integer) returns setof text
language sql volatile security definer set search_path = '' as $$
  with picked as (
    select id from public.payments
     where status = 'initialized'
       and created_at <= now() - interval '10 minutes' and created_at > now() - interval '3 days'
       and (checked_at is null or checked_at < now()
              - case when created_at > now() - interval '1 hour' then interval '4 minutes' else interval '1 hour' end)
     order by checked_at nulls first, created_at
     limit greatest(p_limit, 0)
       for update skip locked)
  update public.payments p set checked_at = now() from picked where p.id = picked.id returning p.reference;
$$;

-- ───────────── clean_up: also the scheduler's own history ─────────────
create or replace function clean_up() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare logs integer; limits integer; tokens integer; runs integer;
begin
  delete from public.search_logs where created_at < now() - interval '90 days';
  get diagnostics logs = row_count;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  get diagnostics limits = row_count;
  delete from public.push_tokens where updated_at < now() - interval '90 days';
  get diagnostics tokens = row_count;
  delete from cron.job_run_details where start_time < now() - interval '7 days';
  get diagnostics runs = row_count;
  return jsonb_build_object('search_logs', logs, 'rate_limits', limits, 'push_tokens', tokens, 'job_runs', runs);
end $$;

revoke all on function claim_refunds(integer), find_refund(text, text, bigint) from public, anon, authenticated;
grant execute on function claim_refunds(integer), find_refund(text, text, bigint) to service_role;
