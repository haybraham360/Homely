-- start_payment(): the create-booking function records a payment only for a live hold of the
-- person in the session, whose account isn't deleted (Phase 6 payments review, docs/05).
begin;
select plan(14);

create temp table t as
select tests.create_user('host-p@test.homely', 'Host') as host,
       tests.create_user('guest-p@test.homely', 'Ada') as guest,
       tests.create_user('other-p@test.homely', 'Bola') as other;
alter table t add column listing uuid, add column hold uuid, add column total bigint;
update t set listing = tests.create_listing(host);
update t set hold = b.id, total = b.total_kobo
  from (select * from create_booking((select guest from t), (select listing from t), tests.today() + 10, tests.today() + 12, 2)) b;
grant select on t to anon, authenticated;

-- ───────────── Who may call it ─────────────
select tests.as_user((select guest from t));
select throws_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-x1') $$, '42501', null,
  'a signed-in person cannot call start_payment directly');
select tests.as_anon();
select throws_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-x2') $$, '42501', null,
  'signed out cannot call start_payment');
select tests.as_admin();
select ok(has_function_privilege('service_role', 'start_payment(uuid, uuid, text)', 'execute'),
  'the create-booking function (secret key) can call it');

-- ───────────── A live hold ─────────────
select is(start_payment((select hold from t), (select guest from t), 'homely-ok1'), (select total from t),
  'returns the amount to charge, the booking total');
select is((select amount_kobo || ' ' || status::text from payments where reference = 'homely-ok1'),
  (select total from t) || ' initialized', 'the payment is recorded for the full total, not yet paid');
select lives_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-ok2') $$,
  'paying again during the hold makes a second payment (docs/08)');

-- ───────────── Refusals ─────────────
select throws_ok($$ select start_payment((select hold from t), (select other from t), 'homely-bad1') $$,
  'P0001', 'booking_not_found', 'someone else''s hold is refused');
select throws_ok($$ select start_payment(gen_random_uuid(), (select guest from t), 'homely-bad2') $$,
  'P0001', 'booking_not_found', 'an unknown booking is refused');
update bookings set hold_expires_at = now() - interval '1 second' where id = (select hold from t);
select throws_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-bad3') $$,
  'P0001', 'hold_ended', 'a hold that has run out is refused');
update bookings set hold_expires_at = now() + interval '10 minutes' where id = (select hold from t);
update bookings set status = 'cancelled' where id = (select hold from t);
select throws_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-bad4') $$,
  'P0001', 'hold_ended', 'a cancelled hold is refused, so nobody pays for a booking let go');
update bookings set status = 'expired' where id = (select hold from t);
select throws_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-bad6') $$,
  'P0001', 'hold_ended', 'an expired hold is refused even before its time is up');
update bookings set status = 'held' where id = (select hold from t);
select is(confirm_payment('homely-ok1', (select total from t), 'NGN', 'tx_p1', 'card'), 'confirmed',
  'the guest pays and the booking is confirmed');
select throws_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-bad7') $$,
  'P0001', 'hold_ended', 'a confirmed booking cannot be charged again');
update profiles set deleted_at = now() where id = (select guest from t);
select throws_ok($$ select start_payment((select hold from t), (select guest from t), 'homely-bad5') $$,
  'P0001', 'account_not_found', 'a deleted account cannot start a payment');

select * from finish();
rollback;
