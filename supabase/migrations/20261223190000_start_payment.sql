-- Phase 7: start_payment() records a payment for a hold, in one step, only if the hold is still
-- live, belongs to the person in the session and their account isn't deleted (Phase 6 payments
-- review). Called only by the create-booking Edge Function with the secret key.
-- Locks in the agreed order: listing, then profile, then booking.

create function start_payment(p_booking uuid, p_guest uuid, p_reference text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_listing uuid; b public.bookings;
begin
  select listing_id into v_listing from public.bookings where id = p_booking;
  if not found then raise exception 'booking_not_found'; end if;
  perform 1 from public.listings where id = v_listing for update;
  perform 1 from public.profiles where id = p_guest and deleted_at is null for share;
  if not found then raise exception 'account_not_found'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if b.guest_id is distinct from p_guest then raise exception 'booking_not_found'; end if;
  if b.status <> 'held' or b.hold_expires_at <= now() then raise exception 'hold_ended'; end if;
  insert into public.payments (booking_id, reference, amount_kobo) values (b.id, p_reference, b.total_kobo);
  return b.total_kobo;
end $$;
revoke all on function start_payment(uuid, uuid, text) from public, anon, authenticated;
grant execute on function start_payment(uuid, uuid, text) to service_role;
