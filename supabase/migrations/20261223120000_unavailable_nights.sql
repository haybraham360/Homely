-- Phase 5: the taken nights for a stay's calendar (docs/07, Stay).
-- Returns only dates: never who booked, why a night is blocked, or any note.
-- Same visibility as is_available(): published stays (and samples only where allowed),
-- or the host's own, or an operator. Anything else returns no rows.
create function unavailable_nights(p_listing uuid, p_from date, p_to date)
returns table (night date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > 400 then
    raise exception 'invalid_dates';
  end if;
  if not exists (select 1 from public.listings l where l.id = p_listing
                   and ((l.status = 'published' and public.sample_ok(l.is_sample))
                        or l.host_id = auth.uid() or public.is_operator())) then
    return;
  end if;
  return query
    select d::date
      from generate_series(p_from, p_to - 1, interval '1 day') d
     where exists (select 1 from public.bookings b
                    where b.listing_id = p_listing
                      and b.stay @> d::date
                      and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > now())))
        or exists (select 1 from public.listing_blocks k
                    where k.listing_id = p_listing and k.blocked @> d::date)
     order by 1;
end $$;

revoke execute on function unavailable_nights(uuid, date, date) from public, anon, authenticated;
grant execute on function unavailable_nights(uuid, date, date) to anon, authenticated, service_role;
