-- The online demo's pretend payments (docs/13): sample stays only, and only for our own functions.
begin;
select plan(20);

create temp table t as
select tests.create_user('host-d@test.homely', 'Host') as host,
       tests.create_user('guest-d@test.homely', 'Ada') as guest;
alter table t add column listing uuid, add column hold uuid, add column total bigint;
update t set listing = tests.create_listing(host);
update app_settings set allow_sample_listings = true;
update t set hold = b.id, total = b.total_kobo
  from (select * from create_booking((select guest from t), (select listing from t), tests.today() + 10, tests.today() + 12, 2)) b;
select start_payment((select hold from t), (select guest from t), 'homely-d1');
grant select on t to anon, authenticated, service_role;

-- ───────────── Who may use it ─────────────
select tests.as_user((select guest from t));
select throws_ok($$ select * from demo_payments $$, '42501', null, 'a signed-in person cannot read pretend payments');
select throws_ok($$ select * from demo_refunds $$, '42501', null, 'nor pretend refunds');
select throws_ok($$ select start_demo_payment('homely-d1', 1, 'https://x.test') $$, '42501', null, 'nor start one');
select throws_ok($$ select answer_demo_payment('homely-d1', true) $$, '42501', null, 'nor say it was paid');
select throws_ok($$ select refund_demo_payment('homely-d1', 1, 'x') $$, '42501', null, 'nor refund it');
select tests.as_anon();
select throws_ok($$ select * from demo_payments $$, '42501', null, 'signed out cannot read them');
select throws_ok($$ select answer_demo_payment('homely-d1', true) $$, '42501', null, 'nor say one was paid');
select tests.as_admin();
select ok(not has_table_privilege('service_role', 'demo_payments', 'insert, update, delete'),
  'our functions change them only through the three functions');

-- ───────────── Sample stays only ─────────────
select throws_ok($$ select start_demo_payment('homely-d1', (select total from t), 'https://x.test') $$,
  'P0001', 'demo_refused', 'a real stay is never paid for with pretend money');
update listings set is_sample = true where id = (select listing from t);
update app_settings set allow_sample_listings = false;
select throws_ok($$ select start_demo_payment('homely-d1', (select total from t), 'https://x.test') $$,
  'P0001', 'demo_refused', 'nor a sample stay where sample stays are off, as in production');
update app_settings set allow_sample_listings = true;
select throws_ok($$ select start_demo_payment('homely-none', (select total from t), 'https://x.test') $$,
  'P0001', 'demo_refused', 'nor a payment we never recorded');

-- ───────────── Paying ─────────────
set local role service_role;
select lives_ok($$ select start_demo_payment('homely-d1', (select total from t), 'https://x.test') $$, 'a sample stay can');
select is(answer_demo_payment('homely-d1', false), 'failed', 'the card can be refused');
select is(answer_demo_payment('homely-d1', true), 'success', 'and tried again');
select is(answer_demo_payment('homely-d1', false), 'success', 'once paid it stays paid');
select is(answer_demo_payment('homely-none', true), null, 'an unknown payment answers nothing');
reset role;
select is((select status::text from bookings where id = (select hold from t)), 'held',
  'pretending to pay confirms nothing: only confirm_payment() does');

-- ───────────── Refunds ─────────────
select ok(refund_demo_payment('homely-d1', (select total from t) - 1, 'a') > 0, 'part of it can go back');
select throws_ok($$ select refund_demo_payment('homely-d1', 2, 'b') $$, 'P0001', 'demo_refused',
  'never more than was paid');
select throws_ok($$ select refund_demo_payment('homely-none', 1, 'c') $$, 'P0001', 'demo_refused',
  'nor for a payment that was never made');

select * from finish();
rollback;
