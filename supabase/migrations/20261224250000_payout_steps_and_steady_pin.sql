-- Fixes from the Phase 10 reviews: paying a host in two steps, holding and sharing payouts,
-- refunds after a stay, private payout notes, and a public pin that doesn't move.

-- ───────────── Payouts ─────────────
-- When an operator said they were about to send the money. A payout with this set and not paid
-- must be looked up in Paystack, never sent again blindly.
alter table payouts add column started_at timestamptz;
-- The note is ours. Hosts read the rest.
revoke select on payouts from authenticated;
grant select (booking_id, host_id, amount_kobo, status, paid_at) on payouts to authenticated;

create function payout_for_update(p_code text) returns public.payouts
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; o public.payouts;
begin
  -- Booking first, then payout, as cancel_booking() does.
  select * into b from public.bookings where code = upper(trim(p_code)) for update;
  select * into o from public.payouts where booking_id = b.id for update;
  if not found then raise exception 'payout_not_found'; end if;
  return o;
end $$;

-- Before sending money: claims the payout, so two people can't both send it. Says who and how much.
create function start_payout(p_code text) returns table (naira numeric, host_email text, host_first_name text, host_id uuid)
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code); b public.bookings;
begin
  select * into b from public.bookings where id = o.booking_id;
  if o.started_at is not null and o.status <> 'paid' then raise exception 'payout_already_started'; end if;
  -- A cancelled booking's payout is due only once an operator has released a share of it.
  if o.status <> 'due' or o.amount_kobo = 0 or b.status not in ('confirmed', 'completed', 'cancelled')
     or (b.status <> 'cancelled' and b.check_in > (now() at time zone 'Africa/Lagos')::date) then raise exception 'payout_not_due'; end if;
  update public.payouts p set started_at = now() where p.booking_id = o.booking_id;
  return query select round(o.amount_kobo / 100.0, 2), u.email::text, h.first_name, h.id
    from public.profiles h left join auth.users u on u.id = h.id where h.id = o.host_id;
end $$;

-- Once Paystack shows the transfer as successful. Also when the booking was cancelled in between:
-- the money did go, and paid_out_then_cancelled then warns about it.
create or replace function mark_payout_paid(p_code text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code);
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'note_missing'; end if;
  if o.status = 'paid' then raise exception 'payout_already_paid'; end if;
  if o.started_at is null then raise exception 'payout_not_started'; end if;
  update public.payouts set status = 'paid', paid_at = now(), note = p_note where booking_id = o.booking_id;
  return o.amount_kobo;
end $$;

-- The transfer never went, failed or came back: it can be sent again.
create function reopen_payout(p_code text, p_reason text) returns public.payout_status
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code); after public.payout_status;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'note_missing'; end if;
  if o.started_at is null then raise exception 'payout_not_started'; end if;
  select case when b.status = 'cancelled' then 'withheld' else 'due' end::public.payout_status into after
    from public.bookings b where b.id = o.booking_id;
  update public.payouts set status = after, started_at = null, paid_at = null, note = p_reason where booking_id = o.booking_id;
  return after;
end $$;

-- A dispute, or the decision that nothing is owed after a cancellation. Nobody is paid until released.
create function hold_payout(p_code text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'note_missing'; end if;
  if o.started_at is not null then raise exception 'payout_already_started'; end if;
  update public.payouts set status = 'withheld', note = p_reason where booking_id = o.booking_id;
end $$;

-- What the host gets after all: the same amount, or an agreed share. Never more than the guest paid less what they got back.
create function release_payout(p_code text, p_amount_kobo bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code); most bigint;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'note_missing'; end if;
  if o.started_at is not null then raise exception 'payout_already_started'; end if;
  if o.status <> 'withheld' then raise exception 'payout_not_withheld'; end if;
  select b.total_kobo - coalesce((select sum(r.amount_kobo) from public.refunds r join public.payments y on y.id = r.payment_id
                                   where y.booking_id = b.id and r.reason <> 'booking_not_available'), 0)
    into most from public.bookings b where b.id = o.booking_id;
  if p_amount_kobo is null or p_amount_kobo <= 0 or p_amount_kobo > most then raise exception 'invalid_amount'; end if;
  update public.payouts set status = 'due', amount_kobo = p_amount_kobo, note = p_reason where booking_id = o.booking_id;
end $$;

-- ───────────── Refunds by an operator ─────────────
-- After a stay is completed, when cancelling is no longer possible. Once for a booking, through
-- the same job as every other refund. The host's payout is held or already paid first.
create function refund_completed_stay(p_code text, p_amount_kobo bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.payouts := public.payout_for_update(p_code); pay public.payments; new_id uuid;
begin
  if not exists (select 1 from public.bookings where id = o.booking_id and status = 'completed') then raise exception 'not_completed'; end if;
  if o.status = 'due' then raise exception 'hold_payout_first'; end if;
  select * into pay from public.payments y where y.booking_id = o.booking_id and y.status = 'succeeded'
     and not exists (select 1 from public.refunds r where r.payment_id = y.id) order by y.paid_at limit 1;
  if not found then raise exception 'payment_not_found'; end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 or p_amount_kobo > pay.amount_kobo then raise exception 'invalid_amount'; end if;
  insert into public.refunds (payment_id, amount_kobo, reason) values (pay.id, p_amount_kobo, 'after_stay') returning id into new_id;
  return new_id;
end $$;

-- A refund Paystack couldn't send, that an operator has sent another way: nobody sends it again.
create function settle_refund_by_hand(p_refund uuid, p_transfer text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(trim(p_transfer), '') = '' then raise exception 'note_missing'; end if;
  update public.refunds set status = 'processed', provider_id = 'by hand ' || trim(p_transfer)
   where id = p_refund and status in ('failed', 'needs_attention');
  if not found then raise exception 'refund_not_failed'; end if;
end $$;

create or replace function warn_operator() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare counts jsonb;
begin
  select jsonb_build_object(
    'refunds_not_sent', count(*) filter (where status = 'requested' and created_at < now() - interval '30 minutes'),
    'refunds_needing_attention', count(*) filter (where status = 'needs_attention'),
    'refunds_unfinished', count(*) filter (where status = 'processing' and created_at < now() - interval '14 days'),
    'refunds_failed', count(*) filter (where status = 'failed'),
    'paid_out_then_cancelled', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       -- Not an agreed share: that is started only after the booking was cancelled.
       where o.status = 'paid' and b.status = 'cancelled' and b.cancelled_at > coalesce(o.started_at, o.paid_at)
         and greatest(b.cancelled_at, o.paid_at) > now() - interval '7 days'),
    'payouts_not_recorded', (select count(*) from public.payouts where started_at < now() - interval '1 day' and status <> 'paid'),
    'payouts_to_decide', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       where o.status = 'withheld' and o.note = 'booking cancelled' and o.started_at is null
         and b.total_kobo > coalesce((select sum(r.amount_kobo) from public.refunds r join public.payments y on y.id = r.payment_id
                                       where y.booking_id = b.id and r.reason = 'cancelled'), 0)))
    into counts from public.refunds;
  if exists (select 1 from jsonb_each_text(counts) c where c.value <> '0') then
    raise warning 'operator_needed %', counts;
  end if;
  return counts;
end $$;

-- ───────────── Import ─────────────
create or replace function import_listing(p jsonb, p_dry_run boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  cur public.listings; want public.listings; priv public.listing_private; have jsonb; v_id uuid; pin record;
  today date := (now() at time zone 'Africa/Lagos')::date;
begin
  if coalesce(p ->> 'external_ref', '') !~ '^[a-z0-9][a-z0-9-]{2,59}$' then raise exception 'bad_ref'; end if;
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
  -- Held until we finish, so the account can't be deleted meanwhile. Stay first, then person, as everywhere.
  perform 1 from public.profiles h where h.id = (p ->> 'host_id')::uuid and h.deleted_at is null
     and exists (select 1 from public.user_roles r where r.user_id = h.id and r.role = 'host') for share;
  if not found then raise exception 'host_missing'; end if;
  if cur.id is not null then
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
    -- The pin stays while it is still 200 to 400 metres off: several random ones would give the
    -- real place away. A metre either way is rounding.
    if sqrt(((cur.public_lat - (p ->> 'exact_lat')::double precision) * 111320) ^ 2
          + ((cur.public_lng - (p ->> 'exact_lng')::double precision) * 111320 * cos(radians((p ->> 'exact_lat')::double precision))) ^ 2)
       not between 199 and 401 then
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

create or replace function publish_listing(p_ref text) returns text
language plpgsql security definer set search_path = '' as $$
declare l public.listings;
begin
  select * into l from public.listings where external_ref = p_ref for update;
  if not found then raise exception 'listing_not_found'; end if;
  if l.is_sample then raise exception 'ref_is_a_sample'; end if;
  if not exists (select 1 from public.profiles h join public.user_roles r on r.user_id = h.id and r.role = 'host'
                  where h.id = l.host_id and h.deleted_at is null) then raise exception 'host_missing'; end if;
  if not exists (select 1 from public.listing_vetting where listing_id = l.id)
     or not exists (select 1 from public.listing_private where listing_id = l.id)
     or (select count(*) from public.listing_photos where listing_id = l.id) < 5 then raise exception 'not_ready'; end if;
  update public.listings set status = 'published' where id = l.id and status <> 'published';
  return l.title;
end $$;

revoke all on function payout_for_update(text), start_payout(text), reopen_payout(text, text), hold_payout(text, text),
  release_payout(text, bigint, text), refund_completed_stay(text, bigint), settle_refund_by_hand(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function start_payout(text), reopen_payout(text, text), hold_payout(text, text),
  release_payout(text, bigint, text), refund_completed_stay(text, bigint), settle_refund_by_hand(uuid, text) to service_role;
