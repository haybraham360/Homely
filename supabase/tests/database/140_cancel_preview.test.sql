-- cancel_preview(): the refund shown before cancelling, worked out by the same SQL function that
-- cancel_booking() uses, so the two can't disagree (docs/05 cancel-booking, docs/08).
-- Each booking is 1 night: ₦66,000 (6,600,000 kobo).
begin;
select plan(24);

create temp table t as
select tests.create_user('host-cp@test.homely', 'Host') as host,
       tests.create_user('guest-cp@test.homely', 'Ada') as guest,
       tests.create_user('stranger-cp@test.homely', 'Bola') as stranger,
       tests.create_user('operator-cp@test.homely', 'Ope') as operator;
alter table t add column listing uuid, add column hold uuid;
update t set listing = tests.create_listing(host);
select tests.add_role((select operator from t), 'operator');
grant select on t to anon, authenticated;

create temp table b (days int primary key, id uuid);
insert into b select d, tests.confirmed_booking((select listing from t), (select guest from t),
                                                tests.today() + d, tests.today() + d + 1)
  from unnest(array[6, 4, 1, 0, 8]) d;
grant select on b to anon, authenticated;

-- ───────────── Who may call it ─────────────
select tests.as_user((select guest from t));
select throws_ok($$ select cancel_preview((select id from b where days = 6), (select guest from t)) $$, '42501', null,
  'a signed-in person cannot call cancel_preview directly (the cancel-booking function does)');
select tests.as_anon();
select throws_ok($$ select cancel_preview((select id from b where days = 6), (select guest from t)) $$, '42501', null,
  'signed out cannot call cancel_preview');
select tests.as_admin();
select ok(has_function_privilege('service_role', 'cancel_preview(uuid, uuid)', 'execute'),
  'the cancel-booking function (secret key) can call cancel_preview');
select ok(has_function_privilege('service_role', 'cancel_booking(uuid, uuid, bigint)', 'execute'),
  'the cancel-booking function can call cancel_booking');
select ok(not has_function_privilege('authenticated', 'cancel_booking(uuid, uuid, bigint)', 'execute'),
  'a signed-in person still cannot call cancel_booking directly');

select ok(not has_function_privilege(r, 'cancel_refund(bookings, uuid)', 'execute'), r || ' cannot call cancel_refund')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select is(cancel_preview((select id from b where days = 1), (select operator from t)), 6600000::bigint,
  'preview for an operator cancelling: everything back');

-- ───────────── The preview matches the cancel ─────────────
select is(cancel_preview((select id from b where days = 6), (select guest from t)), 6600000::bigint,
  'preview 6 days before: everything back');
select is(cancel_preview((select id from b where days = 4), (select guest from t)), 3300000::bigint,
  'preview 4 days before: half back');
select is(cancel_preview((select id from b where days = 1), (select guest from t)), 0::bigint,
  'preview 1 day before: nothing back');
select is(cancel_preview((select id from b where days = 8), (select host from t)), 6600000::bigint,
  'preview for the host cancelling: everything back');
select is((select count(*)::int from refunds), 0, 'a preview makes no refund');
select is((select count(*)::int from bookings where id in (select id from b) and status = 'confirmed'), 5,
  'a preview cancels nothing');
select is(cancel_booking((select id from b where days = 4), (select guest from t)),
          3300000::bigint, 'cancelling gives exactly what the preview said');

-- ───────────── Refusals ─────────────
select throws_ok($$ select cancel_preview((select id from b where days = 0), (select guest from t)) $$,
  'P0001', 'cannot_cancel', 'no preview on check-in day: the guest contacts support');
select throws_ok($$ select cancel_preview((select id from b where days = 4), (select guest from t)) $$,
  'P0001', 'cannot_cancel', 'no preview for a booking already cancelled');
select throws_ok($$ select cancel_preview((select id from b where days = 6), (select stranger from t)) $$,
  'P0001', 'booking_not_found', 'someone unrelated is not told the booking exists');
select throws_ok($$ select cancel_preview(gen_random_uuid(), (select guest from t)) $$,
  'P0001', 'booking_not_found', 'an unknown booking is not found');
select throws_ok($$ select cancel_preview((select id from b where days = 6), null) $$,
  'P0001', 'booking_not_found', 'a preview with no person attached is refused');

-- A hold that hasn't been paid: nothing to refund.
update t set hold = (select id from create_booking((select guest from t), (select listing from t),
                                                   tests.today() + 20, tests.today() + 21, 1));
select is(cancel_preview((select hold from t), (select guest from t)), 0::bigint,
  'an unpaid hold previews no refund');

-- ───────────── Deleted accounts ─────────────
update profiles set deleted_at = now() where id = (select guest from t);
select throws_ok($$ select cancel_booking((select id from b where days = 6), (select guest from t)) $$,
  'P0001', 'account_not_found', 'a deleted account cannot cancel');
select is((select count(*)::int from bookings where id = (select id from b where days = 6) and status = 'confirmed'), 1,
  'and the booking is left as it was');

select * from finish();
rollback;
