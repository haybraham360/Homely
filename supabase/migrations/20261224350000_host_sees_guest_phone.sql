-- A host sees a guest's phone, to help them find the place (owner, 24 December 2026).
-- Only for a paid booking, and only until the stay ends. The date is checked here too, so the phone
-- goes even if complete_stays() didn't run. A new column means making the function again.
drop function host_bookings();
create function host_bookings()
returns table (id uuid, code text, listing_id uuid, listing_title text, check_in date, check_out date, guests integer,
               status public.booking_status, guest_first_name text, payout_kobo bigint,
               payout_status public.payout_status, payout_paid_at timestamptz, guest_phone text)
language sql stable security definer set search_path = '' as $$
  select b.id, b.code, b.listing_id, l.title, b.check_in, b.check_out, b.guests, b.status,
         case when g.deleted_at is null then g.first_name end, p.amount_kobo, p.status, p.paid_at,
         case when g.deleted_at is null and b.status = 'confirmed'
               and b.check_out >= (now() at time zone 'Africa/Lagos')::date then g.phone end
    from public.bookings b
    join public.payouts p on p.booking_id = b.id   -- made when a booking is confirmed
    join public.listings l on l.id = b.listing_id
    join public.profiles g on g.id = b.guest_id
   where b.host_id = (select auth.uid())
   order by b.check_in desc, b.id
   limit 500;
$$;
revoke all on function host_bookings() from public, anon, authenticated;
grant execute on function host_bookings() to authenticated;
