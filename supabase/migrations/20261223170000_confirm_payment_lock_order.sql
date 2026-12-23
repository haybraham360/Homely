-- Phase 6 payments review: confirm_payment takes the guest's profile lock straight after the
-- listing, before the payment and booking. All three functions now lock listing, then profile,
-- then booking, so deleting an account and confirming a payment can't wait on each other.
-- Only the order of the locks changes; what the function decides is the same.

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
