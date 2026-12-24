-- Phase 10: the hosting view, blocking dates, and loading real stays (docs/07, docs/12).

-- A trip's address goes when complete_stays() runs at 12:00, so nobody may check out after that.
alter table listings add constraint listings_check_out_by_noon check (check_out_time <= '12:00');

-- ───────────── What a host sees ─────────────
-- Their bookings once paid for, with the guest's first name only, and what they are owed.
create function host_bookings()
returns table (id uuid, code text, listing_id uuid, listing_title text, check_in date, check_out date, guests integer,
               status public.booking_status, guest_first_name text, payout_kobo bigint,
               payout_status public.payout_status, payout_paid_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, b.code, b.listing_id, l.title, b.check_in, b.check_out, b.guests, b.status,
         case when g.deleted_at is null then g.first_name end, p.amount_kobo, p.status, p.paid_at
    from public.bookings b
    join public.payouts p on p.booking_id = b.id   -- made when a booking is confirmed
    join public.listings l on l.id = b.listing_id
    join public.profiles g on g.id = b.guest_id
   where b.host_id = (select auth.uid())
   order by b.check_in desc, b.id
   limit 500;
$$;

-- ───────────── Blocking dates ─────────────
-- Only the nights not blocked yet are added, so choosing some twice is not an error.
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
  insert into public.listing_blocks (listing_id, blocked, note)
  select p_listing, gap, p_note
    from unnest(datemultirange(daterange(p_from, p_to, '[)'))
                - coalesce((select range_agg(k.blocked) from public.listing_blocks k where k.listing_id = p_listing), '{}'::datemultirange)) gap
  returning id into new_id;
  return new_id;
end $$;

-- Opens these nights again and leaves the rest of any longer block as it was.
create function unblock_dates(p_listing uuid, p_from date, p_to date) returns void
language plpgsql security definer set search_path = '' as $$
declare h uuid; k record; opened daterange;
begin
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'invalid_dates'; end if;
  opened := daterange(p_from, p_to, '[)');
  select host_id into h from public.listings where id = p_listing for update;
  if h is null or (h is distinct from auth.uid() and not public.is_operator()) then raise exception 'listing_not_found'; end if;
  for k in select * from public.listing_blocks where listing_id = p_listing and blocked && opened loop
    delete from public.listing_blocks where id = k.id;
    insert into public.listing_blocks (listing_id, blocked, note)
    select p_listing, rest, k.note from unnest(datemultirange(k.blocked) - datemultirange(opened)) rest;
  end loop;
end $$;

-- ───────────── Loading real stays ─────────────
-- How we know we may list it. Operators only.
create table listing_vetting (
  listing_id          uuid primary key references listings (id) on delete cascade,
  proof_of_permission text not null check (length(proof_of_permission) between 3 and 500),
  consent_date        date not null,
  checked_by          text not null check (length(checked_by) between 2 and 100)
);
alter table listing_vetting enable row level security;
revoke all on listing_vetting from anon, authenticated;
grant select on listing_vetting to authenticated;
grant all on listing_vetting to service_role;
create policy operators_read_vetting on listing_vetting for select to authenticated using (is_operator());

-- The public pin: 200 to 400 metres off, in a random direction (docs/10).
create function blurred_point(p_lat double precision, p_lng double precision, out lat double precision, out lng double precision)
language plpgsql volatile set search_path = '' as $$
declare metres double precision := 200 + 200 * random(); way double precision := 2 * pi() * random();
begin
  lat := p_lat + metres * cos(way) / 111320;
  lng := p_lng + metres * sin(way) / (111320 * cos(radians(p_lat)));
end $$;

-- One stay, all or nothing. Says 'created', 'updated' or 'unchanged'; with p_dry_run it only says.
-- Matched on external_ref. New ones are drafts, and an update never changes the status.
create function import_listing(p jsonb, p_dry_run boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  cur public.listings; want public.listings; priv public.listing_private; have jsonb; v_id uuid; pin record;
  today date := (now() at time zone 'Africa/Lagos')::date;
begin
  if coalesce(p ->> 'external_ref', '') !~ '^[a-z0-9][a-z0-9-]{2,59}$' then raise exception 'bad_ref'; end if;
  if not exists (select 1 from public.user_roles r join public.profiles h on h.id = r.user_id and h.deleted_at is null
                  where r.role = 'host' and r.user_id = (p ->> 'host_id')::uuid) then raise exception 'host_missing'; end if;
  if coalesce(trim(p ->> 'address'), '') = '' then raise exception 'address_missing'; end if;
  if coalesce(p ->> 'contact_phone', '') !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'phone_missing'; end if;
  if p ->> 'exact_lat' is null or p ->> 'exact_lng' is null then raise exception 'location_missing'; end if;
  if coalesce(trim(p ->> 'proof_of_permission'), '') = '' or coalesce(trim(p ->> 'checked_by'), '') = ''
     or p ->> 'consent_date' is null or (p ->> 'consent_date')::date > today then raise exception 'consent_missing'; end if;
  if jsonb_typeof(p -> 'photos') is distinct from 'array' or jsonb_array_length(p -> 'photos') < 5
     or exists (select 1 from jsonb_array_elements(p -> 'photos') f
                 where coalesce(trim(f ->> 'path'), '') = '' or f ->> 'path' like 'samples/%' or length(trim(coalesce(f ->> 'alt', ''))) < 5)
    then raise exception 'photos_missing'; end if;

  select * into cur from public.listings where external_ref = p ->> 'external_ref' for update;
  if found then
    if cur.is_sample then raise exception 'ref_is_a_sample'; end if;
    -- Bookings, chats and payouts belong to the host they were made with.
    if cur.host_id <> (p ->> 'host_id')::uuid then raise exception 'host_changed'; end if;
    select * into priv from public.listing_private where listing_id = cur.id;
    select jsonb_build_object(
             'external_ref', cur.external_ref, 'host_id', cur.host_id, 'title', cur.title, 'description', cur.description,
             'property_type', cur.property_type, 'area_slug', cur.area_slug, 'max_guests', cur.max_guests,
             'bedrooms', cur.bedrooms, 'beds', cur.beds, 'bathrooms', cur.bathrooms,
             'nightly_price_kobo', cur.nightly_price_kobo, 'cleaning_fee_kobo', cur.cleaning_fee_kobo,
             'min_nights', cur.min_nights, 'max_nights', cur.max_nights, 'tags', to_jsonb(cur.tags),
             'pets_allowed', cur.pets_allowed, 'events_allowed', cur.events_allowed, 'smoking_allowed', cur.smoking_allowed,
             'check_in_time', to_char(cur.check_in_time, 'HH24:MI'), 'check_out_time', to_char(cur.check_out_time, 'HH24:MI'),
             'address', priv.address, 'exact_lat', priv.exact_lat, 'exact_lng', priv.exact_lng,
             'access_instructions', priv.access_instructions, 'contact_phone', priv.contact_phone,
             'proof_of_permission', v.proof_of_permission, 'consent_date', v.consent_date, 'checked_by', v.checked_by,
             'photos', (select jsonb_agg(jsonb_build_object('path', f.path, 'alt', f.alt) order by f.position)
                          from public.listing_photos f where f.listing_id = cur.id))
      into have from (select 1) one left join public.listing_vetting v on v.listing_id = cur.id;
    if have = p then return 'unchanged'; end if;
  end if;

  want := jsonb_populate_record(null::public.listings, p);
  if cur.id is null then
    if p_dry_run then return 'created'; end if;
    select * into pin from public.blurred_point((p ->> 'exact_lat')::double precision, (p ->> 'exact_lng')::double precision);
    insert into public.listings (external_ref, host_id, title, description, property_type, area_slug, public_lat, public_lng,
        max_guests, bedrooms, beds, bathrooms, nightly_price_kobo, cleaning_fee_kobo, min_nights, max_nights, tags,
        pets_allowed, events_allowed, smoking_allowed, check_in_time, check_out_time, status, is_sample)
    values (want.external_ref, want.host_id, want.title, want.description, want.property_type, want.area_slug, pin.lat, pin.lng,
        want.max_guests, want.bedrooms, want.beds, want.bathrooms, want.nightly_price_kobo, want.cleaning_fee_kobo,
        want.min_nights, want.max_nights, want.tags, want.pets_allowed, want.events_allowed, want.smoking_allowed,
        want.check_in_time, want.check_out_time, 'draft', false)
    returning id into v_id;
  else
    if p_dry_run then return 'updated'; end if;
    v_id := cur.id;
    -- The same pin for the same place, always: many random ones would give the real one away.
    pin := row(cur.public_lat, cur.public_lng);
    if (priv.exact_lat, priv.exact_lng) is distinct from ((p ->> 'exact_lat')::double precision, (p ->> 'exact_lng')::double precision) then
      select * into pin from public.blurred_point((p ->> 'exact_lat')::double precision, (p ->> 'exact_lng')::double precision);
      update public.listings set public_lat = pin.lat, public_lng = pin.lng where id = v_id;
    end if;
    update public.listings set title = want.title, description = want.description, property_type = want.property_type,
        area_slug = want.area_slug, max_guests = want.max_guests, bedrooms = want.bedrooms, beds = want.beds,
        bathrooms = want.bathrooms, nightly_price_kobo = want.nightly_price_kobo, cleaning_fee_kobo = want.cleaning_fee_kobo,
        min_nights = want.min_nights, max_nights = want.max_nights, tags = want.tags, pets_allowed = want.pets_allowed,
        events_allowed = want.events_allowed, smoking_allowed = want.smoking_allowed,
        check_in_time = want.check_in_time, check_out_time = want.check_out_time
     where id = v_id;
  end if;
  insert into public.listing_private (listing_id, address, exact_lat, exact_lng, access_instructions, contact_phone)
  values (v_id, p ->> 'address', (p ->> 'exact_lat')::double precision, (p ->> 'exact_lng')::double precision,
          coalesce(p ->> 'access_instructions', ''), p ->> 'contact_phone')
  on conflict (listing_id) do update set address = excluded.address, exact_lat = excluded.exact_lat, exact_lng = excluded.exact_lng,
     access_instructions = excluded.access_instructions, contact_phone = excluded.contact_phone;
  insert into public.listing_vetting (listing_id, proof_of_permission, consent_date, checked_by)
  values (v_id, p ->> 'proof_of_permission', (p ->> 'consent_date')::date, p ->> 'checked_by')
  on conflict (listing_id) do update set proof_of_permission = excluded.proof_of_permission,
     consent_date = excluded.consent_date, checked_by = excluded.checked_by;
  if have -> 'photos' is distinct from p -> 'photos' then
    delete from public.listing_photos where listing_id = v_id;
    insert into public.listing_photos (listing_id, path, alt, position)
    select v_id, f ->> 'path', f ->> 'alt', n - 1 from jsonb_array_elements(p -> 'photos') with ordinality x(f, n);
  end if;
  return case when cur.id is null then 'created' else 'updated' end;
end $$;

-- After an operator has looked at the draft in the app (docs/runbook.md).
create function publish_listing(p_ref text) returns text
language plpgsql security definer set search_path = '' as $$
declare l public.listings;
begin
  select * into l from public.listings where external_ref = p_ref for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.is_sample then raise exception 'ref_is_a_sample'; end if;
  if not exists (select 1 from public.listing_vetting where listing_id = l.id)
     or not exists (select 1 from public.listing_private where listing_id = l.id)
     or (select count(*) from public.listing_photos where listing_id = l.id) < 5 then raise exception 'not_ready'; end if;
  update public.listings set status = 'published' where id = l.id and status <> 'published';
  return l.title;
end $$;

-- After an operator has paid the host by hand (docs/08). Once only, and never before check-in.
create function mark_payout_paid(p_code text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare amount bigint;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'note_missing'; end if;
  update public.payouts p set status = 'paid', paid_at = now(), note = p_note
    from public.bookings b
   where b.id = p.booking_id and b.code = upper(trim(p_code)) and p.status = 'due'
     and b.status in ('confirmed', 'completed') and b.check_in <= (now() at time zone 'Africa/Lagos')::date
  returning p.amount_kobo into amount;
  if amount is null then raise exception 'payout_not_due'; end if;
  return amount;
end $$;

revoke all on function host_bookings(), unblock_dates(uuid, date, date), blurred_point(double precision, double precision),
  import_listing(jsonb, boolean), publish_listing(text), mark_payout_paid(text, text) from public, anon, authenticated, service_role;
grant execute on function host_bookings(), unblock_dates(uuid, date, date) to authenticated;
grant execute on function import_listing(jsonb, boolean), publish_listing(text), mark_payout_paid(text, text) to service_role;
