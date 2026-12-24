-- Phase 8: what the Trips screens need.

-- The stays the caller has booked, even if the host has since paused them. No address or phone:
-- those stay in listing_private, readable only while the booking is confirmed.
create function my_booked_stays()
returns table (listing_id uuid, title text, area text, check_in_time time, check_out_time time, host_first_name text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, p.name, l.check_in_time, l.check_out_time, h.first_name
    from public.listings l
    join public.places p on p.slug = l.area_slug
    join public.profiles h on h.id = l.host_id
   where exists (select 1 from public.bookings b where b.listing_id = l.id and b.guest_id = (select auth.uid()));
$$;
revoke all on function my_booked_stays() from public, anon, authenticated;
grant execute on function my_booked_stays() to authenticated;

-- cancel_booking() can be told the refund the person was shown. If it has changed since (the
-- rules move at midnight in Lagos), nothing is cancelled: refund_changed.
drop function cancel_booking(uuid, uuid);
create function cancel_booking(p_booking uuid, p_actor uuid, p_expected_refund_kobo bigint default null) returns bigint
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
  update public.payouts set status = 'withheld', note = 'booking cancelled' where booking_id = b.id and status = 'due';
  if amount > 0 then
    insert into public.refunds (payment_id, amount_kobo, reason) values (pay.id, amount, 'cancelled');
  end if;
  return amount;
end $$;
revoke all on function cancel_booking(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function cancel_booking(uuid, uuid, bigint) to service_role;
