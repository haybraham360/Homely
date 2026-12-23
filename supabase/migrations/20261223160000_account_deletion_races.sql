-- Phase 6 review fixes: deleting an account at the same moment as a booking or a payment.
--
-- Lock order everywhere stays listing, then profile, then booking:
--   create_booking:      listing, then the guest's profile (shared)
--   confirm_payment:     listing, payment, booking, then the guest's profile (shared)
--   delete_account_data: the listings of the person's holds, then the profile, then the holds
-- If a new hold appears between those steps, Postgres may stop one side with a deadlock error.
-- Either outcome is safe: the deletion is refused and can be tried again, or Paystack sends the
-- payment again and it is refunded.

-- ───────────── Saving: name the column fully ─────────────
drop policy own_saved_add on saved_listings;
create policy own_saved_add on saved_listings for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from listings l where l.id = saved_listings.listing_id));

-- ───────────── delete_account_data ─────────────
-- Holds are let go first and the paid-booking check comes last, so a payment that lands while
-- this runs is seen and the whole deletion is undone.
create or replace function delete_account_data(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.listings
   where id in (select listing_id from public.bookings where guest_id = p_user and status = 'held')
   order by id for update;
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'account_not_found'; end if;
  if exists (select 1 from public.listings where host_id = p_user) then raise exception 'host_contact_support'; end if;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_user
   where guest_id = p_user and status = 'held';
  delete from public.saved_listings where user_id = p_user;
  delete from public.push_tokens where user_id = p_user;
  delete from public.user_blocks where p_user in (blocker_id, blocked_id);
  update public.profiles set first_name = '', last_name = '', phone = null, avatar_path = null,
         deleted_at = coalesce(deleted_at, now())
   where id = p_user;
  -- Any confirmed booking blocks deletion, including one whose dates have passed but which
  -- complete_stays() has not marked completed yet. Raising undoes everything above.
  if exists (select 1 from public.bookings where guest_id = p_user and status = 'confirmed') then
    raise exception 'has_upcoming_booking';
  end if;
end $$;
revoke all on function delete_account_data(uuid) from public, anon, authenticated;
grant execute on function delete_account_data(uuid) to service_role;

-- ───────────── create_booking: no holds for a deleted account ─────────────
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
  -- Held until this finishes, so a deletion running now waits, then lets this hold go.
  perform 1 from public.profiles where id = p_guest and deleted_at is null for share;
  if not found then raise exception 'account_not_found'; end if;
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

-- ───────────── confirm_payment: a deleted account's payment is refunded ─────────────
create or replace function confirm_payment(p_reference text, p_amount_kobo bigint, p_currency text,
                                           p_provider_id text, p_channel text)
returns text
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; b public.bookings; v_listing uuid; v_guest_live boolean;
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
  -- Held until this finishes, so a deletion running now waits, then sees the confirmed booking.
  perform 1 from public.profiles where id = b.guest_id and deleted_at is null for share;
  v_guest_live := found;
  if b.status in ('held', 'expired') and v_guest_live then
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
  -- Paid, but the stay can't be given (taken, blocked, cancelled, account deleted, or already paid).
  insert into public.refunds (payment_id, amount_kobo, reason)
  values (pay.id, pay.amount_kobo, 'booking_not_available') on conflict do nothing;
  return 'needs_refund';
end $$;
