-- Hosting (docs/07) and loading real stays (docs/12).
begin;
select no_plan();
create temp table t as
select tests.create_user('host-h@test.homely', 'Ngozi') as host, tests.create_user('host-i@test.homely', 'Tunde') as other,
       tests.create_user('guest-h@test.homely', 'Ada') as guest, tests.create_user('op-h@test.homely', 'Ope') as op;
alter table t add column listing uuid, add column theirs uuid, add column booking uuid;
select tests.add_role(host, 'host'), tests.add_role(other, 'host'), tests.add_role(op, 'operator') from t;
update t set listing = tests.create_listing(host), theirs = tests.create_listing(other);
update t set booking = tests.confirmed_booking(listing, guest, tests.today() + 5, tests.today() + 7);
select tests.confirmed_booking(theirs, guest, tests.today() + 5, tests.today() + 7) from t;
select create_booking(guest, listing, tests.today() + 20, tests.today() + 21, 1) from t;
grant select on t to anon, authenticated;

-- ───────────── Bookings ─────────────
select tests.as_user((select host from t));
select is((select string_agg(guest_first_name || ' ' || guests || ' ' || status || ' ' || payout_kobo || ' ' || payout_status, ',') from host_bookings()),
  'Ada 1 confirmed 11000000 due', 'a host sees their paid booking, the first name and what they are owed, not the unpaid hold');
select is((select count(*)::int from host_bookings() where listing_id = (select theirs from t)), 0, 'and nobody else''s');
select is((select due_kobo || ' ' || paid_kobo from host_money()), '11000000 0', 'and their own total to be paid');
select tests.as_user((select guest from t));
select is((select count(*)::int from host_bookings()), 0, 'a guest sees none this way');
select is((select due_kobo || ' ' || paid_kobo from host_money()), '0 0', 'and no money');
select tests.as_anon();
select throws_ok('select * from host_bookings()', '42501', null, 'nor does someone signed out');
select throws_ok('select * from host_money()', '42501', null, 'nor the money');

-- ───────────── Blocking ─────────────
select tests.as_user((select host from t));
create function pg_temp.blocks() returns text language sql as $$
  select string_agg((lower(blocked) - tests.today()) || '-' || (upper(blocked) - tests.today()) || coalesce(note, ''), ' ' order by lower(blocked))
    from public.listing_blocks $$;
select block_dates(listing, tests.today() + 30, tests.today() + 40, 'x') from t;
select block_dates(listing, tests.today() + 28, tests.today() + 42, 'y') from t;
select is(pg_temp.blocks(), '28-30y 30-40x 40-42y', 'blocking over blocked nights adds only the open ones');
select unblock_dates(listing, tests.today() + 33, tests.today() + 41) from t;
select is(pg_temp.blocks(), '28-30y 30-33x 41-42y', 'opening some nights leaves the rest');
select is(block_dates(listing, tests.today() + 28, tests.today() + 30), null, 'blocking the same nights again changes nothing') from t;
select throws_ok($$ select block_dates(listing, tests.today() + 6, tests.today() + 9) from t $$, 'dates_booked', 'booked nights cannot be blocked');
select throws_ok($$ select block_dates(listing, tests.today(), tests.today() + 2000) from t $$, 'invalid_dates', 'nor many years');
select throws_ok($$ select unblock_dates(theirs, tests.today(), tests.today() + 1) from t $$, 'listing_not_found', 'nor another host''s stay opened');
select tests.as_user((select guest from t));
select throws_ok($$ select unblock_dates(listing, tests.today(), tests.today() + 50) from t $$, 'listing_not_found', 'a guest opens nothing');

-- ───────────── Import ─────────────
select tests.as_admin();
create temp table f as select jsonb_build_object(
  'external_ref', 'lekki-test-1', 'host_id', host, 'title', 'Bright flat for import tests',
  'description', repeat('A calm place used only by import tests. ', 2), 'property_type', 'apartment', 'area_slug', 'test-area',
  'max_guests', 4, 'bedrooms', 2, 'beds', 2, 'bathrooms', 1, 'nightly_price_kobo', 5000000, 'cleaning_fee_kobo', 0,
  'min_nights', 1, 'max_nights', 28, 'tags', array['test_pool'], 'pets_allowed', false, 'events_allowed', false, 'smoking_allowed', false,
  'check_in_time', '14:00', 'check_out_time', '11:00', 'address', '1 Test Road', 'exact_lat', 6.45, 'exact_lng', 3.47,
  'access_instructions', '', 'contact_phone', '+2348000000001', 'proof_of_permission', 'Signed letter', 'consent_date', '2026-12-01', 'checked_by', 'Ope',
  'photos', (select jsonb_agg(jsonb_build_object('path', 'stays/lekki-test-1/' || n || '.jpg', 'alt', 'Room number ' || n)) from generate_series(1, 5) n)) as p from t;
select is(import_listing(p, true), 'created', 'a dry run says what would happen') from f;
select is((select count(*)::int from listings where external_ref = 'lekki-test-1'), 0, 'and writes nothing');
select is(import_listing(p), 'created', 'a new stay is added') from f;
create temp table was as select l.* from listings l where external_ref = 'lekki-test-1';
select is((select status || ' ' || is_sample from was), 'draft false', 'as a draft, and never a sample');
select ok((select 111320 * sqrt((public_lat - 6.45) ^ 2 + ((public_lng - 3.47) * cos(radians(6.45))) ^ 2) between 199 and 401 from was),
  'its public pin is 200 to 400 metres off');
select is(import_listing(p), 'unchanged', 'the same file again changes nothing') from f;
select is((select count(*)::int from listing_photos ph join was on was.id = ph.listing_id), 5, 'not even the photos');
select is(publish_listing('lekki-test-1'), 'Bright flat for import tests', 'an operator publishes it');
select is(import_listing(p || '{"nightly_price_kobo": 6000000}'), 'updated', 'a new price is an update') from f;
select is((select l.status || ' ' || l.nightly_price_kobo || ' ' || (l.public_lat = was.public_lat and l.public_lng = was.public_lng) from listings l join was using (id)),
  'published 6000000 true', 'which stays published, with the same public pin');
select throws_ok(format('select import_listing(p || %L) from f', bad), msg, 'refused: ' || msg)
  from (values ('{"photos": []}', 'photos_missing'), ('{"address": " "}', 'address_missing'), ('{"contact_phone": "0803"}', 'phone_missing'),
               ('{"consent_date": null}', 'consent_missing'), ('{"checked_by": ""}', 'consent_missing'), ('{"proof_of_permission": ""}', 'consent_missing'),
               ('{"consent_date": "2999-01-01"}', 'consent_missing'), ('{"exact_lat": null}', 'location_missing')) x(bad, msg);
select throws_ok(format('select import_listing(p || %L) from f', jsonb_build_object('host_id', guest)), 'host_missing', 'refused: not a host') from t;
select throws_ok(format('select import_listing(p || %L) from f', jsonb_build_object('host_id', other)), 'host_changed', 'refused: another host''s stay') from t;
select throws_ok($$ select import_listing(p || '{"check_out_time": "13:00"}') from f $$, '23514', null, 'refused: check-out after noon');

select tests.as_user((select host from t));
select throws_ok($$ select import_listing('{}') $$, '42501', null, 'a host cannot import');
select throws_ok($$ select publish_listing('lekki-test-1') $$, '42501', null, 'or publish');
select is((select count(*)::int from listing_vetting), 0, 'or read how their stay was checked');
select tests.as_user((select op from t));
select is((select checked_by from listing_vetting), 'Ope', 'an operator can');

-- ───────────── Payouts ─────────────
select tests.as_admin();
create temp table pay as select code from bookings where id = (select booking from t);
select throws_ok($$ select mark_payout_paid((select code from pay), 'TRF 1') $$, 'payout_not_due', 'not paid before check-in');
update bookings set check_in = tests.today(), check_out = tests.today() + 1 where code = (select code from pay);
select is(mark_payout_paid(lower(code), 'TRF 1'), 11000000::bigint, 'paid from check-in day') from pay;
select throws_ok($$ select mark_payout_paid((select code from pay), 'TRF 2') $$, 'payout_not_due', 'and only once');
select * from finish();
rollback;
