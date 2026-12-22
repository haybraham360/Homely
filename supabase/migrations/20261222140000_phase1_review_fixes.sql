-- Fixes from the Phase 1 database and security reviews (22 December 2026).
-- Each one has a test in supabase/tests/database/ that failed before this migration.
-- create or replace keeps each function's existing grants.

-- ───────────── New objects start locked ─────────────
-- Tables, sequences and functions created by our migrations get no rights for app users
-- until a migration grants them on purpose.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated;

-- ───────────── confirm_payment ─────────────
-- 1. A missing amount or currency never confirms (a comparison with null is not "true").
-- 2. Lock the stay first, then the payment, then the booking: the same order as create_booking
--    and block_dates, so a host blocking dates and a late payment can't both win, or deadlock.
create or replace function confirm_payment(p_reference text, p_amount_kobo bigint, p_currency text,
                                           p_provider_id text, p_channel text)
returns text
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; b public.bookings; v_listing uuid;
begin
  select bk.listing_id into v_listing
    from public.payments p join public.bookings bk on bk.id = p.booking_id
   where p.reference = p_reference;
  if not found then return 'unknown_reference'; end if;
  perform 1 from public.listings where id = v_listing for update;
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
  if b.status in ('held', 'expired') then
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
  -- Paid, but the stay can't be given (taken, blocked, cancelled, or already paid by another attempt).
  insert into public.refunds (payment_id, amount_kobo, reason)
  values (pay.id, pay.amount_kobo, 'booking_not_available') on conflict do nothing;
  return 'needs_refund';
end $$;

-- ───────────── cancel_booking ─────────────
-- A cancel with no person attached is refused, and a missing refundable payment is a named error.
create or replace function cancel_booking(p_booking uuid, p_actor uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; s public.app_settings; pay public.payments; days integer; amount bigint; by_guest boolean;
begin
  if p_actor is null then raise exception 'booking_not_found'; end if;
  select * into s from public.app_settings;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking_not_found'; end if;
  by_guest := p_actor = b.guest_id;
  if not by_guest and p_actor <> b.host_id
     and not exists (select 1 from public.user_roles where user_id = p_actor and role = 'operator') then
    raise exception 'booking_not_found'; end if;
  if b.status = 'held' then
    update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor where id = b.id;
    return 0;
  end if;
  if b.status <> 'confirmed' then raise exception 'cannot_cancel'; end if;
  days := b.check_in - (now() at time zone 'Africa/Lagos')::date;
  if by_guest and days <= 0 then raise exception 'cannot_cancel'; end if;
  amount := case
    when not by_guest                   then b.total_kobo
    when days >= s.full_refund_days     then b.total_kobo
    when days >= s.partial_refund_days  then round(b.total_kobo * s.partial_refund_bps / 10000.0)
    else 0 end;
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

-- ───────────── create_booking ─────────────
-- Price and stay checks run before an existing hold is handed back, so a hold on a stay that
-- has since been paused, or is a sample with samples off, is never returned.
create or replace function create_booking(p_guest uuid, p_listing uuid, p_in date, p_out date, p_guests integer)
returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare q record; s public.app_settings; h uuid; b public.bookings;
begin
  select * into s from public.app_settings;
  if not s.bookings_enabled then raise exception 'bookings_paused'; end if;
  if p_in is null or p_out is null or p_out <= p_in then raise exception 'invalid_dates'; end if;
  -- One booking attempt at a time per listing.
  select host_id into h from public.listings where id = p_listing for update;
  if h is null then raise exception 'listing_unavailable'; end if;
  if h = p_guest then raise exception 'own_listing'; end if;
  update public.bookings set status = 'expired'
   where listing_id = p_listing and status = 'held' and hold_expires_at <= now();
  select * into q from public.quote_booking(p_listing, p_in, p_out, p_guests);
  -- Same guest, same dates, still held: return the existing hold instead of failing.
  select * into b from public.bookings where listing_id = p_listing and guest_id = p_guest and status = 'held'
     and check_in = p_in and check_out = p_out and guests = p_guests;
  if found then return b; end if;
  -- Same guest changed their mind: release their earlier overlapping hold.
  update public.bookings set status = 'expired'
   where listing_id = p_listing and guest_id = p_guest and status = 'held' and stay && daterange(p_in, p_out, '[)');
  if not public.is_available(p_listing, p_in, p_out) then raise exception 'dates_unavailable'; end if;
  insert into public.bookings (listing_id, guest_id, host_id, check_in, check_out, guests, hold_expires_at,
      nightly_price_kobo, subtotal_kobo, cleaning_fee_kobo, service_fee_kobo, tax_kobo, total_kobo)
  values (p_listing, p_guest, h, p_in, p_out, p_guests, now() + make_interval(mins => s.hold_minutes),
      q.nightly_price_kobo, q.subtotal_kobo, q.cleaning_fee_kobo, q.service_fee_kobo, q.tax_kobo, q.total_kobo)
  returning * into b;
  return b;
exception when exclusion_violation then raise exception 'dates_unavailable';
end $$;

-- ───────────── is_available ─────────────
-- Says nothing about stays the caller can't see, and bad dates give a clear error.
create or replace function is_available(p_listing uuid, p_in date, p_out date) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_in is null or p_out is null or p_out <= p_in then raise exception 'invalid_dates'; end if;
  if not exists (select 1 from public.listings l where l.id = p_listing
                   and ((l.status = 'published' and public.sample_ok(l.is_sample))
                        or l.host_id = auth.uid() or public.is_operator())) then
    return false;
  end if;
  return not exists (
           select 1 from public.bookings b
            where b.listing_id = p_listing
              and b.stay && daterange(p_in, p_out, '[)')
              and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > now())))
     and not exists (
           select 1 from public.listing_blocks k
            where k.listing_id = p_listing and k.blocked && daterange(p_in, p_out, '[)'));
end $$;

-- ───────────── block_dates ─────────────
create or replace function block_dates(p_listing uuid, p_from date, p_to date, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h uuid; new_id uuid;
begin
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'invalid_dates'; end if;
  if length(p_note) > 500 then raise exception 'invalid_note'; end if;
  select host_id into h from public.listings where id = p_listing for update;
  if h is null or (h <> auth.uid() and not public.is_operator()) then raise exception 'listing_not_found'; end if;
  if exists (select 1 from public.bookings where listing_id = p_listing and stay && daterange(p_from, p_to, '[)')
              and (status = 'confirmed' or (status = 'held' and hold_expires_at > now()))) then
    raise exception 'dates_booked'; end if;
  insert into public.listing_blocks (listing_id, blocked, note)
  values (p_listing, daterange(p_from, p_to, '[)'), p_note) returning id into new_id;
  return new_id;
end $$;

-- ───────────── search_listings: limits for signed-out callers ─────────────
-- The search itself is unchanged and renamed; the public name now checks the request first,
-- so nobody can make it run for a long time. Limits match docs/reference/search-contract.ts.
alter function search_listings(jsonb, integer, integer) rename to search_listings_unchecked;
revoke execute on function search_listings_unchecked(jsonb, integer, integer) from public, anon, authenticated;

create function search_listings(p jsonb, p_limit integer default 20, p_offset integer default 0)
returns table (
  id uuid, title text, property_type public.property_type, area_slug text, area_name text,
  public_lat double precision, public_lng double precision,
  max_guests integer, bedrooms integer, beds integer, bathrooms integer,
  nightly_price_kobo bigint, cleaning_fee_kobo bigint, tags text[],
  total_kobo bigint, photo_path text, photo_alt text, matched_vibes integer, distance_km double precision, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; d_in date; d_out date; w_from date; w_to date; n integer;
begin
  begin
    d_in := (p ->> 'check_in')::date;  d_out := (p ->> 'check_out')::date;
    w_from := (p ->> 'window_from')::date;  w_to := (p ->> 'window_to')::date;
    n := (p ->> 'nights')::int;
  exception when data_exception then raise exception 'invalid_search';
  end;
  if n is not null and n not between 1 and 90 then raise exception 'invalid_search'; end if;
  if d_in is not null and d_out is not null
     and (d_out <= d_in or d_out - d_in > 90 or d_in < today) then raise exception 'invalid_search'; end if;
  if w_from is not null and w_to is not null
     and (w_to <= w_from or w_to - w_from > 366 or w_to < today) then raise exception 'invalid_search'; end if;
  return query select * from public.search_listings_unchecked(p, p_limit, p_offset);
end $$;
revoke execute on function search_listings(jsonb, integer, integer) from public;
grant execute on function search_listings(jsonb, integer, integer) to anon, authenticated, service_role;
grant execute on function search_listings_unchecked(jsonb, integer, integer) to service_role;

-- ───────────── Who sees what ─────────────
-- Hosts see a booking only once it was paid, including after it is cancelled (docs/04).
drop policy read_bookings on bookings;
create policy read_bookings on bookings for select to authenticated
  using (guest_id = (select auth.uid())
         or (host_id = (select auth.uid()) and confirmed_at is not null)
         or is_operator());

-- Reports only about stays you can see or conversations you are in.
drop policy send_report on reports;
create policy send_report on reports for insert to authenticated with check (
  reporter_id = (select auth.uid())
  and ((listing_id is not null and exists (select 1 from listings l where l.id = listing_id))
       or (conversation_id is not null and exists (select 1 from conversations c where c.id = conversation_id))));

-- Public names: hosts, yourself, and people you are talking to. Not every guest
-- (decided by the owner, 22 December 2026; see docs/13).
create or replace view public_profiles with (security_barrier) as
  select p.id, p.first_name, p.avatar_path
    from profiles p
   where p.deleted_at is null
     and (p.id = auth.uid()
          or exists (select 1 from user_roles r where r.user_id = p.id and r.role = 'host')
          or exists (select 1 from conversations c
                      where p.id in (c.guest_id, c.host_id) and auth.uid() in (c.guest_id, c.host_id)));
