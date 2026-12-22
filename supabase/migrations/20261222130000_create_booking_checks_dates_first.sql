-- create_booking() built a date range from the guest's dates before checking them, so
-- check-out before check-in failed with a raw Postgres error. Check the dates first.
-- Found by supabase/tests/database/010_bookings.test.sql in Phase 1.
-- create or replace keeps the function's existing grants (service role only).

create or replace function create_booking(p_guest uuid, p_listing uuid, p_in date, p_out date, p_guests integer)
returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare q record; s public.app_settings; h uuid; b public.bookings;
begin
  select * into s from public.app_settings;
  if not s.bookings_enabled then raise exception 'bookings_paused'; end if;
  -- Check the dates before anything builds a date range from them, so bad dates
  -- give a clear 'invalid_dates' instead of a raw range error.
  if p_in is null or p_out is null or p_out <= p_in then raise exception 'invalid_dates'; end if;
  -- One booking attempt at a time per listing.
  select host_id into h from public.listings where id = p_listing for update;
  if h is null then raise exception 'listing_unavailable'; end if;
  if h = p_guest then raise exception 'own_listing'; end if;
  update public.bookings set status = 'expired'
   where listing_id = p_listing and status = 'held' and hold_expires_at <= now();
  -- Same guest, same dates, still held: return the existing hold instead of failing.
  select * into b from public.bookings where listing_id = p_listing and guest_id = p_guest and status = 'held'
     and check_in = p_in and check_out = p_out and guests = p_guests;
  if found then return b; end if;
  -- Same guest changed their mind: release their earlier overlapping hold.
  update public.bookings set status = 'expired'
   where listing_id = p_listing and guest_id = p_guest and status = 'held' and stay && daterange(p_in, p_out, '[)');
  select * into q from public.quote_booking(p_listing, p_in, p_out, p_guests);
  if not public.is_available(p_listing, p_in, p_out) then raise exception 'dates_unavailable'; end if;
  insert into public.bookings (listing_id, guest_id, host_id, check_in, check_out, guests, hold_expires_at,
      nightly_price_kobo, subtotal_kobo, cleaning_fee_kobo, service_fee_kobo, tax_kobo, total_kobo)
  values (p_listing, p_guest, h, p_in, p_out, p_guests, now() + make_interval(mins => s.hold_minutes),
      q.nightly_price_kobo, q.subtotal_kobo, q.cleaning_fee_kobo, q.service_fee_kobo, q.tax_kobo, q.total_kobo)
  returning * into b;
  return b;
exception when exclusion_violation then raise exception 'dates_unavailable';
end $$;
