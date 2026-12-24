-- Fixes from the Phase 11 reviews: payouts nobody can forget or pay twice, payments that get stuck
-- are noticed, no booking for days already gone, one pin for stays in one building, a crash table
-- that can't be flooded, and search only through our own server.

-- ───────────── Payouts: the decision has its own column, never read from a note ─────────────
-- When an operator settled what a held host gets. Empty while nobody has.
alter table payouts add column decided_at timestamptz;
update payouts set started_at = paid_at where status = 'paid' and started_at is null;
alter table payouts add constraint paid_was_started check (status <> 'paid' or started_at is not null);

-- The most a host can still get: what the guest paid, less what they got back.
create function payout_limit(p_booking uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select b.total_kobo - coalesce((select sum(r.amount_kobo) from public.refunds r join public.payments y on y.id = r.payment_id
                                   where y.booking_id = b.id and r.reason <> 'booking_not_available'), 0)::bigint
    from public.bookings b where b.id = p_booking;
$$;

create or replace function start_payout(p_code text) returns table (naira numeric, host_email text, host_first_name text, host_id uuid)
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code); b public.bookings;
begin
  select * into b from public.bookings where id = o.booking_id;
  if o.started_at is not null and o.status <> 'paid' then raise exception 'payout_already_started'; end if;
  -- A cancelled booking's payout is due only once an operator has released a share of it.
  if o.status <> 'due' or o.amount_kobo = 0 or b.status not in ('confirmed', 'completed', 'cancelled')
     or (b.status <> 'cancelled' and b.check_in > (now() at time zone 'Africa/Lagos')::date) then raise exception 'payout_not_due'; end if;
  if o.amount_kobo > public.payout_limit(b.id) then raise exception 'guest_was_refunded'; end if;
  update public.payouts p set started_at = now() where p.booking_id = o.booking_id;
  return query select round(o.amount_kobo / 100.0, 2), u.email::text, h.first_name, h.id
    from public.profiles h left join auth.users u on u.id = h.id where h.id = o.host_id;
end $$;

-- The transfer never went, failed or came back. It can be sent again as it was, unless the booking
-- was cancelled or refunded since: then someone decides first.
create or replace function reopen_payout(p_code text, p_reason text) returns public.payout_status
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code); after public.payout_status;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'note_missing'; end if;
  if o.started_at is null then raise exception 'payout_not_started'; end if;
  select case when o.decided_at is not null then 'due'
              when b.status = 'cancelled' or public.payout_limit(b.id) < b.total_kobo then 'withheld'
              else 'due' end::public.payout_status
    into after from public.bookings b where b.id = o.booking_id;
  update public.payouts set status = after, started_at = null, paid_at = null, note = p_reason where booking_id = o.booking_id;
  return after;
end $$;

-- A dispute. Nobody is paid, and an operator is reminded, until it is released or closed.
create or replace function hold_payout(p_code text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'note_missing'; end if;
  if o.started_at is not null then raise exception 'payout_already_started'; end if;
  update public.payouts set status = 'withheld', decided_at = null, note = p_reason where booking_id = o.booking_id;
end $$;

-- The decision that the host gets nothing.
create function close_payout(p_code text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'note_missing'; end if;
  if o.started_at is not null then raise exception 'payout_already_started'; end if;
  if o.status <> 'withheld' then raise exception 'payout_not_withheld'; end if;
  update public.payouts set decided_at = now(), note = p_reason where booking_id = o.booking_id;
end $$;

create or replace function release_payout(p_code text, p_amount_kobo bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'note_missing'; end if;
  if o.started_at is not null then raise exception 'payout_already_started'; end if;
  if o.status <> 'withheld' then raise exception 'payout_not_withheld'; end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 or p_amount_kobo > public.payout_limit(o.booking_id) then raise exception 'invalid_amount'; end if;
  update public.payouts set status = 'due', amount_kobo = p_amount_kobo, decided_at = now(), note = p_reason where booking_id = o.booking_id;
end $$;

create or replace function refund_completed_stay(p_code text, p_amount_kobo bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code); pay public.payments; new_id uuid;
begin
  if not exists (select 1 from public.bookings where id = o.booking_id and status = 'completed') then raise exception 'not_completed'; end if;
  if o.status = 'due' then raise exception 'hold_payout_first'; end if;
  select * into pay from public.payments y where y.booking_id = o.booking_id and y.status = 'succeeded'
     and not exists (select 1 from public.refunds r where r.payment_id = y.id) order by y.paid_at limit 1;
  if not found then raise exception 'payment_not_found'; end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 or p_amount_kobo > pay.amount_kobo then raise exception 'invalid_amount'; end if;
  insert into public.refunds (payment_id, amount_kobo, reason) values (pay.id, p_amount_kobo, 'after_stay') returning id into new_id;
  -- Whatever was decided for the host was decided before this money went back.
  update public.payouts set decided_at = null where booking_id = o.booking_id;
  return new_id;
end $$;

-- As before, but a payout already held for a dispute also waits for a new decision.
create or replace function cancel_booking(p_booking uuid, p_actor uuid, p_expected_refund_kobo bigint default null) returns bigint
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
  if p_expected_refund_kobo <> amount then raise exception 'refund_changed'; end if;
  if amount > 0 then
    select * into pay from public.payments where booking_id = b.id and status = 'succeeded'
       and not exists (select 1 from public.refunds r where r.payment_id = payments.id) order by paid_at limit 1;
    if not found then raise exception 'payment_not_found'; end if;   -- an operator sorts this out
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor where id = b.id;
  update public.payouts set status = 'withheld', decided_at = null,
         note = case when status = 'due' then 'booking cancelled' else note end
   where booking_id = b.id and status in ('due', 'withheld');
  if amount > 0 then
    insert into public.refunds (payment_id, amount_kobo, reason) values (pay.id, amount, 'cancelled');
  end if;
  return amount;
end $$;

-- ───────────── A payment that arrives after the first night has gone ─────────────
create or replace function confirm_payment(p_reference text, p_amount_kobo bigint, p_currency text,
                                           p_provider_id text, p_channel text)
returns text
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; b public.bookings; v_listing uuid; v_guest uuid; v_guest_live boolean;
begin
  select bk.listing_id, bk.guest_id into v_listing, v_guest
    from public.payments p join public.bookings bk on bk.id = p.booking_id
   where p.reference = p_reference;
  if not found then return 'unknown_reference'; end if;
  perform 1 from public.listings where id = v_listing for update;
  -- Held until this finishes, so a deletion running now waits, then sees the confirmed booking.
  perform 1 from public.profiles where id = v_guest and deleted_at is null for share;
  v_guest_live := found;
  select * into pay from public.payments where reference = p_reference for update;
  select * into b from public.bookings where id = pay.booking_id for update;
  if pay.status = 'succeeded' then
    return case when exists (select 1 from public.refunds where payment_id = pay.id and reason = 'booking_not_available')
                then 'needs_refund' else 'already_confirmed' end;
  end if;
  if p_currency is distinct from 'NGN' or p_amount_kobo is distinct from pay.amount_kobo
     or pay.amount_kobo <> b.total_kobo then
    return 'amount_mismatch';   -- leave untouched, alert an operator
  end if;
  update public.payments set status = 'succeeded', provider_transaction_id = p_provider_id,
         channel = p_channel, paid_at = now() where id = pay.id;
  -- Once the hold has run out, a stay whose check-in day has passed is refunded, not booked.
  if b.status in ('held', 'expired') and v_guest_live
     and (b.check_in >= (now() at time zone 'Africa/Lagos')::date or (b.status = 'held' and b.hold_expires_at > now())) then
    begin
      if exists (select 1 from public.listing_blocks k where k.listing_id = b.listing_id and k.blocked && b.stay) then
        raise exclusion_violation; end if;
      -- An expired hold belonging to someone else must not stop a guest who has paid.
      update public.bookings set status = 'expired' where listing_id = b.listing_id and id <> b.id
         and status = 'held' and hold_expires_at <= now();
      update public.bookings set status = 'confirmed', confirmed_at = now() where id = b.id;
      insert into public.payouts (booking_id, host_id, amount_kobo)
      values (b.id, b.host_id, b.subtotal_kobo + b.cleaning_fee_kobo);
      return 'confirmed';
    exception when exclusion_violation then null;
    end;
  end if;
  -- Paid, but the stay can't be given (taken, blocked, over, cancelled, account deleted, or already paid).
  insert into public.refunds (payment_id, amount_kobo, reason)
  values (pay.id, pay.amount_kobo, 'booking_not_available') on conflict do nothing;
  return 'needs_refund';
end $$;

-- ───────────── Reading payments back: often enough for "within an hour" ─────────────
create or replace function payments_to_reconcile(p_limit integer) returns setof text
language sql volatile security definer set search_path = '' as $$
  with picked as (
    select id from public.payments
     where status = 'initialized'
       and created_at <= now() - interval '10 minutes' and created_at > now() - interval '3 days'
       and (checked_at is null or checked_at < now()
              - case when created_at > now() - interval '1 hour' then interval '4 minutes'
                     when created_at > now() - interval '1 day' then interval '14 minutes' else interval '1 hour' end)
     order by checked_at nulls first, created_at
     limit greatest(p_limit, 0)
       for update skip locked)
  update public.payments p set checked_at = now() from picked where p.id = picked.id returning p.reference;
$$;

-- Money Paystack told us about that never became a paid booking or a refund, once an operator has sorted it out.
alter table payment_events add column handled_note text;
create function settle_payment_by_hand(p_reference text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'note_missing'; end if;
  update public.payment_events set handled_note = trim(p_note)
   where event = 'charge.success' and payload #>> '{data,reference}' = trim(p_reference);
  if not found then raise exception 'payment_not_found'; end if;
end $$;

-- ───────────── Warnings ─────────────
create or replace function warn_operator() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare counts jsonb;
begin
  select jsonb_build_object(
    'refunds_not_sent', count(*) filter (where status = 'requested' and created_at < now() - interval '30 minutes'),
    'refunds_needing_attention', count(*) filter (where status = 'needs_attention'),
    'refunds_unfinished', count(*) filter (where status = 'processing' and created_at < now() - interval '14 days'),
    'refunds_failed', count(*) filter (where status = 'failed'),
    -- Paystack says paid, and we have no paid record: a failing webhook, a wrong amount or an unknown reference.
    'payments_stuck', (select count(distinct coalesce(e.payload #>> '{data,reference}', e.body_sha256)) from public.payment_events e
       where e.event = 'charge.success' and e.handled_note is null and e.created_at < now() - interval '30 minutes'
         and not exists (select 1 from public.payments p where p.reference = e.payload #>> '{data,reference}' and p.status = 'succeeded')),
    'payments_not_checked', (select count(*) from public.payments
       where status = 'initialized' and created_at between now() - interval '3 days' and now() - interval '40 minutes'
         and coalesce(checked_at, created_at) < now() - case when created_at > now() - interval '1 day' then interval '40 minutes' else interval '2 hours' end),
    -- Without both, no job that needs our server ever runs.
    'jobs_not_set_up', case when exists (select 1 from public.bookings)
       then 2 - (select count(*) from vault.decrypted_secrets where name in ('jobs_url', 'jobs_secret') and decrypted_secret <> '') else 0 end,
    'paid_out_then_cancelled', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       -- Not an agreed share: that is started only after the booking was cancelled.
       where o.status = 'paid' and b.status = 'cancelled' and b.cancelled_at > o.started_at
         and greatest(b.cancelled_at, o.paid_at) > now() - interval '7 days'),
    'payouts_not_recorded', (select count(*) from public.payouts where started_at < now() - interval '1 day' and status <> 'paid'),
    'payouts_to_decide', (select count(*) from public.payouts o
       where o.status = 'withheld' and o.decided_at is null and o.started_at is null and public.payout_limit(o.booking_id) > 0))
    into counts from public.refunds;
  if exists (select 1 from jsonb_each_text(counts) c where c.value <> '0') then
    raise warning 'operator_needed %', counts;
  end if;
  return counts;
end $$;
select cron.schedule('warn-operator', '*/15 * * * *', 'select public.warn_operator()');

-- Once a day and on its own, so that crashes never drown a warning about money.
create function warn_crashes() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  select count(*) into n from public.app_crashes where first_seen > now() - interval '1 day';
  if n > 0 then raise warning 'app_crashes %', n; end if;
  return n;
end $$;
select cron.schedule('warn-crashes', '0 7 * * *', 'select public.warn_crashes()');   -- 08:00 Lagos

-- ───────────── Crash reports: anyone can call it, so a flood must stay small ─────────────
-- The app sends nothing personal. A stranger could still make up words that fit, so few are kept.
create or replace function report_crash(p_kind text, p_screen text, p_app_version text, p_platform text, p_stack text) returns void
language plpgsql security definer set search_path = '' as $$
declare print text;
begin
  if p_kind is null or p_kind !~ '^[A-Za-z]{1,40}$' or p_platform is null or p_platform not in ('ios', 'android', 'web')
     or p_app_version is null or p_app_version !~ '^[0-9.]{1,20}$'
     or p_screen is null or p_screen !~ '^/[]a-z()[/_-]{0,80}$'
     or p_stack is null or p_stack !~ '^([A-Za-z_$.<?][A-Za-z0-9_$.<>?]{0,79} [A-Za-z0-9_.-]{1,60}:[0-9]{1,7}:[0-9]{1,8}(\n|$)){0,12}$' then
    raise exception 'invalid_report';
  end if;
  print := md5(concat_ws('|', p_kind, p_app_version, p_platform, p_stack));
  -- Repeats of a known crash are always cheap. New ones: 20 an hour from everybody, 500 in all.
  if public.hit_rate_limit('crashes', 3600, 5000) then
    update public.app_crashes set times = times + 1, last_seen = now(), screen = p_screen where fingerprint = print;
    if found then return; end if;
    if (select count(*) from public.app_crashes) >= 500 or not public.hit_rate_limit('crashes-new', 3600, 20) then return; end if;
    insert into public.app_crashes as c (fingerprint, kind, screen, app_version, platform, stack)
    values (print, p_kind, p_screen, p_app_version, p_platform, p_stack)
    on conflict (fingerprint) do update set times = c.times + 1, last_seen = now();
  end if;
end $$;

-- ───────────── One pin for one building ─────────────
-- A host's stays at one address would each get a random pin, and several pins together give the
-- real place away. So a new pin reuses that of any stay within 100 metres, if it is far enough.
create or replace function blurred_point(p_lat double precision, p_lng double precision, out lat double precision, out lng double precision)
language plpgsql security definer set search_path = '' as $$
declare metres double precision := 200 + 200 * random(); way double precision := 2 * pi() * random();
  east double precision := 111320 * cos(radians(p_lat));
begin
  select l.public_lat, l.public_lng into lat, lng
    from public.listing_private p join public.listings l on l.id = p.listing_id
   where not l.is_sample
     and sqrt(((p.exact_lat - p_lat) * 111320) ^ 2 + ((p.exact_lng - p_lng) * east) ^ 2) <= 100
     and sqrt(((l.public_lat - p_lat) * 111320) ^ 2 + ((l.public_lng - p_lng) * east) ^ 2) between 199 and 401
   order by l.created_at, l.id limit 1;
  if found then return; end if;
  lat := p_lat + metres * cos(way) / 111320;
  lng := p_lng + metres * sin(way) / east;
end $$;

-- ───────────── Who may call what ─────────────
-- The app searches through our server, which limits how often. Straight to the database had no limit.
revoke execute on function search_listings(jsonb, integer, integer) from public, anon, authenticated;
revoke all on function payout_limit(uuid), close_payout(text, text), settle_payment_by_hand(text, text), warn_crashes(),
  blurred_point(double precision, double precision) from public, anon, authenticated, service_role;
grant execute on function close_payout(text, text), settle_payment_by_hand(text, text), warn_crashes() to service_role;
