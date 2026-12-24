-- Blocking a range with nights already blocked in its middle adds several parts. The first
-- version could only return one. Returns the first part's id, or null when nothing was added.
create or replace function block_dates(p_listing uuid, p_from date, p_to date, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h uuid; new_id uuid; today date := (now() at time zone 'Africa/Lagos')::date;
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to > today + 1096 then raise exception 'invalid_dates'; end if;
  if length(p_note) > 500 then raise exception 'invalid_note'; end if;
  select host_id into h from public.listings where id = p_listing for update;
  if h is null or (h is distinct from auth.uid() and not public.is_operator()) then raise exception 'listing_not_found'; end if;
  if exists (select 1 from public.bookings where listing_id = p_listing and stay && daterange(p_from, p_to, '[)')
              and (status = 'confirmed' or (status = 'held' and hold_expires_at > now()))) then
    raise exception 'dates_booked'; end if;
  with added as (
    insert into public.listing_blocks (listing_id, blocked, note)
    select p_listing, gap, p_note
      from unnest(datemultirange(daterange(p_from, p_to, '[)'))
                  - coalesce((select range_agg(k.blocked) from public.listing_blocks k where k.listing_id = p_listing), '{}'::datemultirange)) gap
    returning id, blocked
  )
  select a.id into new_id from added a order by lower(a.blocked) limit 1;
  return new_id;
end $$;
