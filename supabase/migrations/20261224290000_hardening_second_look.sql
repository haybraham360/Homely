-- Fixes from the second look at the Phase 11 fixes: money given back by hand can never also become
-- a booking, a check that fails is no longer counted as a check, made-up crash reports can't keep
-- real ones out, and only one host's stays share a pin.

-- ───────────── A payment an operator settles by hand is final ─────────────
alter table payments add column settled_by_hand_at timestamptz;
-- When Paystack last answered about it. checked_at says only when we last asked.
alter table payments add column answered_at timestamptz;

-- Run before the refund in Paystack's dashboard. From then on we neither confirm nor refund it.
-- A Paystack message with no reference is named by its body_sha256.
create or replace function settle_payment_by_hand(p_reference text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; known boolean;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'note_missing'; end if;
  select * into pay from public.payments where reference = trim(p_reference) for update;
  known := found;
  -- It became a booking or a refund of ours: nothing to do by hand.
  if pay.status = 'succeeded' then raise exception 'payment_already_recorded'; end if;
  if known then update public.payments set settled_by_hand_at = coalesce(settled_by_hand_at, now()) where id = pay.id; end if;
  update public.payment_events set handled_note = trim(p_note)
   where event = 'charge.success' and coalesce(payload #>> '{data,reference}', body_sha256) = trim(p_reference);
  if not found and not known then raise exception 'payment_not_found'; end if;
end $$;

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
  -- An operator is giving this money back by hand: never also a booking, nor a second refund.
  if pay.settled_by_hand_at is not null then return 'settled_by_hand'; end if;
  if p_currency is distinct from 'NGN' or p_amount_kobo is distinct from pay.amount_kobo
     or pay.amount_kobo <> b.total_kobo then
    return 'amount_mismatch';   -- leave untouched, alert an operator
  end if;
  update public.payments set status = 'succeeded', provider_transaction_id = p_provider_id,
         channel = p_channel, paid_at = now() where id = pay.id;
  -- Once the hold has run out, a stay whose check-in day has passed is refunded, not booked.
  if b.status in ('held', 'expired') and v_guest_live
     and (b.check_in >= (now() at time zone 'Africa/Lagos')::date or (b.status = 'held' and b.hold_expires_at > now())) then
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
  -- Paid, but the stay can't be given (taken, blocked, over, cancelled, account deleted, or already paid).
  insert into public.refunds (payment_id, amount_kobo, reason)
  values (pay.id, pay.amount_kobo, 'booking_not_available') on conflict do nothing;
  return 'needs_refund';
end $$;

create or replace function payments_to_reconcile(p_limit integer) returns setof text
language sql volatile security definer set search_path = '' as $$
  with picked as (
    select id from public.payments
     where status = 'initialized' and settled_by_hand_at is null
       and created_at <= now() - interval '10 minutes' and created_at > now() - interval '3 days'
       and (checked_at is null or checked_at < now()
              - case when created_at > now() - interval '1 hour' then interval '4 minutes'
                     when created_at > now() - interval '1 day' then interval '14 minutes' else interval '1 hour' end)
     order by checked_at nulls first, created_at
     limit greatest(p_limit, 0)
       for update skip locked)
  update public.payments p set checked_at = now() from picked where p.id = picked.id returning p.reference;
$$;

create or replace function warn_operator() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare counts jsonb;
begin
  select jsonb_build_object(
    'refunds_not_sent', count(*) filter (where status = 'requested' and created_at < now() - interval '30 minutes'),
    'refunds_needing_attention', count(*) filter (where status = 'needs_attention'),
    'refunds_unfinished', count(*) filter (where status = 'processing' and created_at < now() - interval '14 days'),
    'refunds_failed', count(*) filter (where status = 'failed'),
    -- Paystack says paid, and we have no paid record: a failing webhook, a wrong amount or an unknown reference.
    'payments_stuck', (select count(distinct coalesce(e.payload #>> '{data,reference}', e.body_sha256)) from public.payment_events e
       where e.event = 'charge.success' and e.handled_note is null and e.created_at < now() - interval '30 minutes'
         and not exists (select 1 from public.payments p where p.reference = e.payload #>> '{data,reference}' and (p.status = 'succeeded' or p.settled_by_hand_at is not null))),
    'payments_not_checked', (select count(*) from public.payments
       where status = 'initialized' and settled_by_hand_at is null and created_at between now() - interval '3 days' and now() - interval '40 minutes'
         and coalesce(answered_at, created_at) < now() - case when created_at > now() - interval '1 day' then interval '40 minutes' else interval '2 hours' end),
    -- Without both, no job that needs our server ever runs.
    'jobs_not_set_up', case when exists (select 1 from public.bookings)
       then 2 - (select count(*) from vault.decrypted_secrets where name in ('jobs_url', 'jobs_secret') and decrypted_secret <> '') else 0 end,
    'paid_out_then_cancelled', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       -- Not an agreed share: that is started only after the booking was cancelled.
       where o.status = 'paid' and b.status = 'cancelled' and b.cancelled_at > o.started_at
         and greatest(b.cancelled_at, o.paid_at) > now() - interval '7 days'),
    'payouts_not_recorded', (select count(*) from public.payouts where started_at < now() - interval '1 day' and status <> 'paid'),
    'payouts_to_decide', (select count(*) from public.payouts o
       where o.status = 'withheld' and o.decided_at is null and o.started_at is null and public.payout_limit(o.booking_id) > 0))
    into counts from public.refunds;
  if exists (select 1 from jsonb_each_text(counts) c where c.value <> '0') then
    raise warning 'operator_needed %', counts;
  end if;
  return counts;
end $$;

-- ───────────── Payouts: a cancellation undoes an earlier decision, also on a paid one ─────────────
create or replace function cancel_booking(p_booking uuid, p_actor uuid, p_expected_refund_kobo bigint default null) returns bigint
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
  -- Decided before the cancellation, so no longer decided, even when already paid.
  update public.payouts set decided_at = null where booking_id = b.id;
  update public.payouts set status = 'withheld',
         note = case when status = 'due' then 'booking cancelled' else note end
   where booking_id = b.id and status in ('due', 'withheld');
  if amount > 0 then
    insert into public.refunds (payment_id, amount_kobo, reason) values (pay.id, amount, 'cancelled');
  end if;
  return amount;
end $$;

-- ───────────── Crash reports ─────────────
create or replace function report_crash(p_kind text, p_screen text, p_app_version text, p_platform text, p_stack text) returns void
language plpgsql security definer set search_path = '' as $$
declare print text;
begin
  if p_kind is null or p_kind !~ '^[A-Za-z]{1,40}$' or p_platform is null or p_platform not in ('ios', 'android', 'web')
     or p_app_version is null or p_app_version !~ '^[0-9.]{1,20}$'
     or p_screen is null or p_screen !~ '^/[]a-z()[/_-]{0,80}$'
     or p_stack is null or p_stack !~ '^([A-Za-z_$.<?][A-Za-z0-9_$.<>?]{0,79} [A-Za-z0-9_.-]{1,60}:[0-9]{1,7}:[0-9]{1,8}(\n|$)){0,12}$' then
    raise exception 'invalid_report';
  end if;
  print := md5(concat_ws('|', p_kind, p_app_version, p_platform, p_stack));
  -- Repeats of a known crash are always cheap. New ones: 20 an hour from everybody, 500 in all.
  if public.hit_rate_limit('crashes', 3600, 5000) then
    update public.app_crashes set times = times + 1, last_seen = now(), screen = p_screen where fingerprint = print;
    if found then return; end if;
    if not public.hit_rate_limit('crashes-new', 3600, 20) then return; end if;
    -- Full: the oldest one seen only once makes room, so made-up crashes can't keep real ones out.
    if (select count(*) from public.app_crashes) >= 500 then
      delete from public.app_crashes where fingerprint = (select fingerprint from public.app_crashes order by times > 1, last_seen limit 1);
    end if;
    insert into public.app_crashes as c (fingerprint, kind, screen, app_version, platform, stack)
    values (print, p_kind, p_screen, p_app_version, p_platform, p_stack)
    on conflict (fingerprint) do update set times = c.times + 1, last_seen = now();
  end if;
end $$;

create or replace function warn_crashes() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  select count(*) into n from public.app_crashes where first_seen > now() - interval '1 day';
  if n > 0 then raise warning 'app_crashes %', n; end if;
  if exists (select 1 from public.rate_limits where window_start > now() - interval '1 day'
              and ((bucket = 'crashes-new' and hits > 20) or (bucket = 'crashes' and hits > 5000))) then
    raise warning 'app_crashes_dropped'; end if;
  return n;
end $$;

-- ───────────── One pin for one host's stays in one building ─────────────
-- Not for another host's: the same pin would tell someone who knows one address where the other is.
create or replace function blurred_point(p_host uuid, p_lat double precision, p_lng double precision, out lat double precision, out lng double precision)
language plpgsql security definer set search_path = '' as $$
declare metres double precision := 200 + 200 * random(); way double precision := 2 * pi() * random();
  east double precision := 111320 * cos(radians(p_lat));
begin
  select l.public_lat, l.public_lng into lat, lng
    from public.listing_private p join public.listings l on l.id = p.listing_id
   where not l.is_sample and l.host_id = p_host
     and sqrt(((p.exact_lat - p_lat) * 111320) ^ 2 + ((p.exact_lng - p_lng) * east) ^ 2) <= 50
     and sqrt(((l.public_lat - p_lat) * 111320) ^ 2 + ((l.public_lng - p_lng) * east) ^ 2) between 149 and 451
   order by l.created_at, l.id limit 1;
  if found then return; end if;
  lat := p_lat + metres * cos(way) / 111320;
  lng := p_lng + metres * sin(way) / east;
end $$;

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
    select * into pin from public.blurred_point((p ->> 'host_id')::uuid, (p ->> 'exact_lat')::double precision, (p ->> 'exact_lng')::double precision);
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
      select * into pin from public.blurred_point((p ->> 'host_id')::uuid, (p ->> 'exact_lat')::double precision, (p ->> 'exact_lng')::double precision);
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

drop function blurred_point(double precision, double precision);
revoke all on function blurred_point(uuid, double precision, double precision) from public, anon, authenticated, service_role;
