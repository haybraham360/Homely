-- db-reviewer, Phase 5: unavailable_nights() starts at today in Lagos. Past stays become
-- 'completed', so past nights would wrongly look free, and the past is nobody's business.
-- Also reads each overlapping booking and block once, rather than twice per day.
create or replace function unavailable_nights(p_listing uuid, p_from date, p_to date)
returns table (night date)
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Africa/Lagos')::date;
  d_from date;
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > 400 then
    raise exception 'invalid_dates';
  end if;
  d_from := greatest(p_from, today);
  if p_to <= d_from then
    return;
  end if;
  if not exists (select 1 from public.listings l where l.id = p_listing
                   and ((l.status = 'published' and public.sample_ok(l.is_sample))
                        or l.host_id = auth.uid() or public.is_operator())) then
    return;
  end if;
  return query
    with taken as (
      select b.stay as r from public.bookings b
       where b.listing_id = p_listing
         and b.stay && daterange(d_from, p_to, '[)')
         and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > now()))
      union all
      select k.blocked from public.listing_blocks k
       where k.listing_id = p_listing and k.blocked && daterange(d_from, p_to, '[)')
    )
    select distinct d::date
      from taken
      join generate_series(d_from, p_to - 1, interval '1 day') d on taken.r @> d::date
     order by 1;
end $$;

revoke execute on function unavailable_nights(uuid, date, date) from public, anon, authenticated;
grant execute on function unavailable_nights(uuid, date, date) to anon, authenticated, service_role;
