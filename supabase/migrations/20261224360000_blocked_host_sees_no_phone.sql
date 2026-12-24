-- A guest who blocks their host is no longer called by them (owner, 24 December 2026). The booking
-- stands, and unblocking gives the phone back.
create or replace function host_bookings()
returns table (id uuid, code text, listing_id uuid, listing_title text, check_in date, check_out date, guests integer,
               status public.booking_status, guest_first_name text, payout_kobo bigint,
               payout_status public.payout_status, payout_paid_at timestamptz, guest_phone text)
language sql stable security definer set search_path = '' as $$
  select b.id, b.code, b.listing_id, l.title, b.check_in, b.check_out, b.guests, b.status,
         case when g.deleted_at is null then g.first_name end, p.amount_kobo, p.status, p.paid_at,
         case when g.deleted_at is null and b.status = 'confirmed'
               and b.check_out >= (now() at time zone 'Africa/Lagos')::date
               and not exists (select 1 from public.user_blocks k where k.blocker_id = b.guest_id and k.blocked_id = b.host_id)
              then g.phone end
    from public.bookings b
    join public.payouts p on p.booking_id = b.id   -- made when a booking is confirmed
    join public.listings l on l.id = b.listing_id
    join public.profiles g on g.id = b.guest_id
   where b.host_id = (select auth.uid())
   order by b.check_in desc, b.id
   limit 500;
$$;
