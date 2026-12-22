-- Bookings: dates, holds, blocks, prices. docs/08 and docs/11, "Database".
begin;
select plan(22);

create temp table t as
select tests.create_user('host@test.homely', 'Host') as host,
       tests.create_user('guest-a@test.homely', 'Ada') as guest_a,
       tests.create_user('guest-b@test.homely', 'Bola') as guest_b;
alter table t add column listing uuid;
update t set listing = tests.create_listing(host);
grant select on t to anon, authenticated;

-- Price: 3 nights × ₦50,000 + ₦10,000 cleaning = ₦160,000. 10% service fee = ₦16,000. No tax.
select results_eq(
  $$ select nights, subtotal_kobo, cleaning_fee_kobo, service_fee_kobo, tax_kobo, total_kobo
       from quote_booking((select listing from t), tests.today() + 10, tests.today() + 13, 2) $$,
  $$ values (3, 15000000::bigint, 1000000::bigint, 1600000::bigint, 0::bigint, 17600000::bigint) $$,
  'quote adds nights, cleaning, a 10% service fee and no tax'
);

insert into tax_rules (place_slug, name, rate_bps, is_active) values ('test-state', 'Test tax', 500, true);
select is(
  (select tax_kobo from quote_booking((select listing from t), tests.today() + 10, tests.today() + 13, 2)),
  800000::bigint,
  'an active tax rule on the parent state adds 5% of nights and cleaning'
);
delete from tax_rules where place_slug = 'test-state';

-- Holding dates.
select lives_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 10, tests.today() + 13, 2) $$,
  'a guest can hold free dates'
);
select is(
  (select total_kobo from bookings where guest_id = (select guest_a from t)),
  17600000::bigint,
  'the held booking copies the quoted total'
);
select throws_ok(
  $$ select create_booking((select guest_b from t), (select listing from t), tests.today() + 12, tests.today() + 14, 2) $$,
  'dates_unavailable',
  'overlapping dates are refused'
);
select lives_ok(
  $$ select create_booking((select guest_b from t), (select listing from t), tests.today() + 13, tests.today() + 15, 2) $$,
  'back-to-back dates are allowed: check-in on the day the last guest leaves'
);
select is(
  (select id from create_booking((select guest_a from t), (select listing from t), tests.today() + 10, tests.today() + 13, 2)),
  (select id from bookings where guest_id = (select guest_a from t) and status = 'held'),
  'the same guest asking again for the same dates gets the same hold'
);

-- The exclusion constraint itself, without going through create_booking.
select throws_ok(
  $$ insert into bookings (listing_id, guest_id, host_id, check_in, check_out, guests, hold_expires_at,
                           nightly_price_kobo, subtotal_kobo, cleaning_fee_kobo, service_fee_kobo, total_kobo)
     select listing, guest_b, host, tests.today() + 11, tests.today() + 12, 1, now() + interval '15 minutes',
            1, 1, 0, 0, 1 from t $$,
  '23P01',
  null,
  'the database refuses an overlapping booking even when inserted directly'
);

-- Expired holds don't block dates.
update bookings set hold_expires_at = now() - interval '1 minute' where guest_id = (select guest_a from t);
select ok(
  is_available((select listing from t), tests.today() + 10, tests.today() + 13),
  'dates under an expired hold are free'
);
select lives_ok(
  $$ select create_booking((select guest_b from t), (select listing from t), tests.today() + 10, tests.today() + 13, 2) $$,
  'another guest can book dates whose hold has expired'
);
select is(
  (select status::text from bookings where guest_id = (select guest_a from t) and check_in = tests.today() + 10),
  'expired',
  'the old hold is marked expired'
);

-- Blocked dates.
insert into listing_blocks (listing_id, blocked) select listing, daterange(tests.today() + 20, tests.today() + 25) from t;
select ok(not is_available((select listing from t), tests.today() + 22, tests.today() + 23), 'blocked dates show as unavailable');
select throws_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 24, tests.today() + 26, 1) $$,
  'dates_unavailable',
  'blocked dates cannot be booked'
);

-- Every refusal create_booking can give.
select throws_ok(
  $$ select create_booking((select host from t), (select listing from t), tests.today() + 30, tests.today() + 31, 1) $$,
  'own_listing', 'a host cannot book their own stay');
select throws_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() - 1, tests.today() + 1, 1) $$,
  'invalid_dates', 'check-in in the past is refused');
select throws_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 31, tests.today() + 30, 1) $$,
  'invalid_dates', 'check-out before check-in is refused');
select throws_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 30, tests.today() + 60, 1) $$,
  'invalid_nights', 'more nights than the stay allows is refused');
select throws_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 30, tests.today() + 31, 5) $$,
  'too_many_guests', 'more guests than the stay allows is refused');
select throws_ok(
  $$ select create_booking((select guest_a from t), tests.create_listing((select host from t), 'draft'),
                           tests.today() + 30, tests.today() + 31, 1) $$,
  'listing_unavailable', 'a draft stay cannot be booked');

-- A guest asking again for a hold on a stay that has since been paused gets no hold back.
select lives_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 70, tests.today() + 71, 1) $$,
  'a guest holds dates on a published stay');
update listings set status = 'paused' where id = (select listing from t);
select throws_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 70, tests.today() + 71, 1) $$,
  'listing_unavailable', 'asking again after the stay was paused does not hand back the old hold');
update listings set status = 'published' where id = (select listing from t);

update app_settings set bookings_enabled = false;
select throws_ok(
  $$ select create_booking((select guest_a from t), (select listing from t), tests.today() + 30, tests.today() + 31, 1) $$,
  'bookings_paused', 'the emergency stop pauses all bookings');

select * from finish();
rollback;
