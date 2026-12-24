-- Phase 8 security review: a hold that ended with nothing paid must not keep showing a paused
-- stay's name. Only a hold still running, a booking that was confirmed, or one that was paid for.
create or replace function my_booked_stays()
returns table (listing_id uuid, title text, area text, check_in_time time, check_out_time time, host_first_name text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, p.name, l.check_in_time, l.check_out_time, h.first_name
    from public.listings l
    join public.places p on p.slug = l.area_slug
    join public.profiles h on h.id = l.host_id
   where exists (
     select 1 from public.bookings b
      where b.listing_id = l.id and b.guest_id = (select auth.uid())
        and (b.status in ('confirmed', 'completed')
             or (b.status = 'held' and b.hold_expires_at > now())
             or exists (select 1 from public.payments pay where pay.booking_id = b.id and pay.status = 'succeeded')));
$$;
