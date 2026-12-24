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

-- The guest's phone: only their host, only once paid, and only until the stay ends.
select tests.as_admin();
update profiles set phone = '+2348000000077' where id = (select guest from t);
create function pg_temp.phones(p_who uuid) returns text language plpgsql as $$
declare r text;
begin
  perform tests.as_user(p_who);
  select string_agg(coalesce(guest_phone, 'none'), ',') into r from public.host_bookings();
  perform tests.as_admin();
  return r;
end $$;
select is(pg_temp.phones(host), '+2348000000077', 'a host sees the phone of a guest who paid, and nothing for the unpaid hold') from t;
select is(pg_temp.phones(guest), null, 'a guest sees no phones this way') from t;
select is(pg_temp.phones(op), null, 'nor does someone with no stays') from t;
select tests.as_user((select host from t));
select is((select count(*)::int from profiles where phone is not null and id = (select guest from t)), 0, 'nor can the host read it from the profile');
select tests.as_admin();
insert into user_blocks (blocker_id, blocked_id) select guest, host from t;
select is(pg_temp.phones(host), 'none', 'gone when the guest blocks the host') from t;
select is(pg_temp.phones(other), '+2348000000077', 'but not for a host they did not block') from t;
delete from user_blocks;
insert into user_blocks (blocker_id, blocked_id) select host, guest from t;
select is(pg_temp.phones(host), '+2348000000077', 'a host who blocks a guest can still call about the stay') from t;
delete from user_blocks;
select is(pg_temp.phones(host), '+2348000000077', 'and back once unblocked') from t;
create temp table dates as select id, check_in, check_out from bookings where id = (select booking from t);
update bookings set check_in = tests.today() - 1, check_out = tests.today() where id = (select id from dates);
select is(pg_temp.phones(host), '+2348000000077', 'still there on the morning they leave') from t;
update bookings set check_in = tests.today() - 2, check_out = tests.today() - 1 where id = (select id from dates);
select is(pg_temp.phones(host), 'none', 'gone after check-out, even if the stay was not marked completed') from t;
update bookings b set check_in = d.check_in, check_out = d.check_out, status = 'completed' from dates d where b.id = d.id;
select is(pg_temp.phones(host), 'none', 'gone once completed') from t;
update bookings set status = 'cancelled' where id = (select id from dates);
select is(pg_temp.phones(host), 'none', 'and gone once cancelled') from t;
update bookings set status = 'confirmed' where id = (select id from dates);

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

-- ───────────── The public pin ─────────────
select tests.as_admin();
create temp table pin as select public_lat, public_lng from listings where external_ref = 'lekki-test-1';
select is(import_listing(p || '{"exact_lat": 6.45001}'), 'updated', 'a small correction to the place') from f;
select ok((select (l.public_lat, l.public_lng) = (pin.public_lat, pin.public_lng) from listings l, pin where external_ref = 'lekki-test-1'), 'keeps the same pin');
select import_listing(p || '{"exact_lat": 6.47}') from f;
select ok((select (l.public_lat, l.public_lng) <> (pin.public_lat, pin.public_lng) from listings l, pin where external_ref = 'lekki-test-1'), 'a real move gets a new one');
select import_listing(p || '{"external_ref": "lekki-test-2", "exact_lat": 6.4703}') from f;
select import_listing(p || '{"external_ref": "lekki-test-3", "exact_lat": 6.48}') from f;
select is((select count(distinct (public_lat, public_lng))::int from listings where external_ref in ('lekki-test-1', 'lekki-test-2')), 1,
  'stays in one building share a pin, so several cannot give it away');
select is((select count(distinct (public_lat, public_lng))::int from listings where external_ref in ('lekki-test-1', 'lekki-test-3')), 2, 'one further off has its own');
select ok((select (n.lat, n.lng) <> (l.public_lat, l.public_lng) from listings l join listing_private p on p.listing_id = l.id,
  lateral public.blurred_point(gen_random_uuid(), p.exact_lat, p.exact_lng) n where l.external_ref = 'lekki-test-1'),
  'another host''s stay in the same building never gets the same pin');
delete from user_roles where user_id = (select host from t) and role = 'host';
select throws_ok($$ select publish_listing('lekki-test-1') $$, 'host_missing', 'not published for someone who is no longer a host');
select tests.add_role(host, 'host') from t;

-- ───────────── Payouts ─────────────
create temp table pay as select code from bookings where id = (select booking from t);
select throws_ok($$ select start_payout((select code from pay)) $$, 'payout_not_due', 'not paid before check-in');
update bookings set check_in = tests.today(), check_out = tests.today() + 1 where code = (select code from pay);
select throws_ok($$ select mark_payout_paid((select code from pay), 'TRF 1') $$, 'payout_not_started', 'nor recorded before it is started');
select is((select naira || ' ' || host_email from start_payout((select lower(code) from pay))), '110000.00 host-h@test.homely', 'starting says how much and to whom');
select throws_ok($$ select start_payout((select code from pay)) $$, 'payout_already_started', 'a second person is stopped');
select is(mark_payout_paid(code, 'TRF 1'), 11000000::bigint, 'recorded once the money went') from pay;
select throws_ok($$ select mark_payout_paid((select code from pay), 'TRF 2') $$, 'payout_already_paid', 'and only once');
select throws_ok($$ select start_payout((select code from pay)) $$, 'payout_not_due', 'nor started again');
select tests.as_user((select host from t));
select throws_ok('select note from payouts', '42501', null, 'a host cannot read our note');
select is((select status::text from payouts), 'paid', 'only that they were paid');
select tests.as_admin();
select is(reopen_payout(code, 'transfer failed'), 'due', 'a transfer that failed can be sent again') from pay;

-- Sent, then cancelled before it was written down: recorded all the same, and warned about.
select start_payout(code) from pay;
update payouts set started_at = now() - interval '1 hour' where booking_id = (select booking from t);
select cancel_booking((select booking from t), (select op from t));
select is(mark_payout_paid(code, 'TRF 3'), 11000000::bigint, 'money that went is recorded though cancelled since') from pay;
select is(warn_operator() ->> 'paid_out_then_cancelled', '1', 'and an operator is warned');

-- A late cancel: the share is decided, then paid once.
create temp table late as select tests.confirmed_booking(listing, guest, tests.today() + 1, tests.today() + 2) as id from t;
alter table late add column code text;
update late set code = (select b.code from bookings b where b.id = late.id);
select is(cancel_booking(id, (select guest from t)), 0::bigint, 'cancelled a day before: nothing back') from late;
select is(warn_operator() ->> 'payouts_to_decide', '1', 'someone must decide the host''s share');
select throws_ok($$ select start_payout((select code from late)) $$, 'payout_not_due', 'nothing is paid before that');
select throws_ok($$ select release_payout((select code from late), 999999999, 'x') $$, 'invalid_amount', 'never more than the guest paid');
select release_payout(code, 2000000, 'agreed share') from late;
select is((select naira from start_payout((select code from late))), 20000.00, 'the share is paid');
select mark_payout_paid(code, 'TRF 4') from late;
select is(warn_operator() - 'paid_out_then_cancelled' ->> 'payouts_to_decide', '0', 'and nothing is left to decide');
select is(warn_operator() ->> 'paid_out_then_cancelled', '1', 'an agreed share is no mistake');
select is(reopen_payout(code, 'transfer came back'), 'due', 'an agreed share whose transfer failed can be sent again') from late;
select is((select naira from start_payout((select code from late))), 20000.00, 'the same share');

-- Held for a dispute first, then cancelled late: still someone's to decide.
create temp table held as select tests.confirmed_booking(listing, guest, tests.today() + 1, tests.today() + 2) as id from t;
alter table held add column code text;
update held set code = (select b.code from bookings b where b.id = held.id);
select hold_payout(code, 'dispute') from held;
select is(warn_operator() ->> 'payouts_to_decide', '1', 'a dispute is not forgotten');
select throws_ok($$ select close_payout((select code from held), '') $$, 'note_missing', 'closing it needs a reason');
select close_payout(code, 'agreed') from held;
select is(warn_operator() ->> 'payouts_to_decide', '0', 'until it is decided');
select cancel_booking(id, (select guest from t)) from held;
select is(warn_operator() ->> 'payouts_to_decide', '1', 'and a cancellation opens it again');
select close_payout(code, 'no share') from held;
select is(warn_operator() ->> 'payouts_to_decide', '0', 'the host gets nothing: decided');

-- After the stay.
create temp table done as select tests.confirmed_booking(listing, guest, tests.today() + 3, tests.today() + 4) as id from t;
alter table done add column code text;
update done set code = (select b.code from bookings b where b.id = done.id);
select throws_ok($$ select refund_completed_stay((select code from done), 100) $$, 'not_completed', 'before the stay ends it is cancelled instead');
update bookings set status = 'completed' where id = (select id from done);
select throws_ok($$ select refund_completed_stay((select code from done), 100) $$, 'hold_payout_first', 'the host''s money is held first');
select hold_payout(code, 'dispute') from done;
create temp table back as select refund_completed_stay(code, 5000000) as id from done;
select throws_ok($$ select refund_completed_stay((select code from done), 100) $$, 'payment_not_found', 'one refund only');
select throws_ok($$ select settle_refund_by_hand((select id from back), 'TRF 5') $$, 'refund_not_failed', 'a refund on its way is not settled by hand');
update refunds set status = 'failed' where id = (select id from back);
select settle_refund_by_hand(id, 'TRF 5') from back;
select is((select status::text from refunds where id = (select id from back)), 'processed', 'a failed one is, so nobody sends it again');
select is(warn_operator() ->> 'refunds_failed', '0', 'and the warning stops');

-- An agreed amount was paid, then an operator cancelled and the guest got everything back.
create temp table undone as select tests.confirmed_booking(listing, guest, tests.today() + 40, tests.today() + 41) as id from t;
update payouts set status = 'paid', started_at = now() - interval '1 hour', paid_at = now(), decided_at = now() - interval '2 hours'
 where booking_id = (select id from undone);
select cancel_booking(undone.id, t.op) from undone, t;
select is(reopen_payout((select code from bookings where id = (select id from undone)), 'transfer failed'), 'withheld',
  'a decision made before a cancellation no longer counts, even for a paid one');

-- The host was paid, the guest got everything back, and the host returned the money.
create temp table twice as select tests.confirmed_booking(listing, guest, tests.today() + 6, tests.today() + 7) as id from t;
alter table twice add column code text;
update twice set code = (select b.code from bookings b where b.id = twice.id);
update bookings set status = 'completed', check_in = tests.today() - 3, check_out = tests.today() - 2 where id = (select id from twice);
select start_payout(code) from twice;
select mark_payout_paid(code, 'TRF 6') from twice;
select refund_completed_stay(code, (select total_kobo from bookings where id = twice.id)) from twice;
select is(reopen_payout(code, 'host gave it back'), 'withheld', 'after a refund a payout is not simply due again') from twice;
select throws_ok($$ select start_payout((select code from twice)) $$, 'payout_not_due', 'so the host is not paid twice');
select throws_ok($$ select release_payout((select code from twice), 1, 'x') $$, 'invalid_amount', 'and nothing is left to release');
update payouts set status = 'due' where booking_id = (select id from twice);
select throws_ok($$ select start_payout((select code from twice)) $$, 'guest_was_refunded', 'nor if it were due');
select throws_ok($$ update payouts set status = 'paid' where booking_id = (select id from twice) $$, '23514', null, 'paid always has a start');
select tests.as_user((select host from t));
select throws_ok($$ select start_payout('A') $$, '42501', null, 'a host can do none of this');
select throws_ok($$ select release_payout('A', 1, 'x') $$, '42501', null, 'nor release money');
select * from finish();
rollback;
