-- A deleted account's sign-in stays valid to the database until it runs out (up to an hour).
-- In that time it must not be able to write anything back (Phase 6 security review, docs/10).
begin;
select plan(12);

create temp table t as
select tests.create_user('host-g@test.homely', 'Host') as host,
       tests.create_user('gone-g@test.homely', 'Gone') as gone,
       tests.create_user('live-g@test.homely', 'Live') as live;
alter table t add column listing uuid;
update t set listing = tests.create_listing(host);
grant select on t to anon, authenticated;

select delete_account_data((select gone from t));

-- ───────────── is_live_user() ─────────────
select tests.as_user((select live from t));
select is(is_live_user(), true, 'a live account is live');
select tests.as_user((select gone from t));
select is(is_live_user(), false, 'a deleted account is not');
select tests.as_anon();
select throws_ok($$ select is_live_user() $$, '42501', null, 'signed out cannot call is_live_user');

-- ───────────── A deleted account writes nothing ─────────────
select tests.as_user((select gone from t));
update profiles set first_name = 'Back', phone = '+2348012345678' where id = (select gone from t);
select tests.as_admin();
select is((select first_name = '' and phone is null from profiles where id = (select gone from t)), true,
  'a deleted account cannot put its name or phone back');
select tests.as_user((select gone from t));
select throws_ok($$ insert into saved_listings (user_id, listing_id) values ((select gone from t), (select listing from t)) $$,
  '42501', null, 'a deleted account cannot save a stay');
select throws_ok($$ insert into push_tokens (token, user_id) values ('token-g', (select gone from t)) $$,
  '42501', null, 'a deleted account cannot add a push token');
select throws_ok($$ insert into user_blocks (blocker_id, blocked_id) values ((select gone from t), (select live from t)) $$,
  '42501', null, 'a deleted account cannot block anyone');
select throws_ok($$ insert into reports (reporter_id, listing_id, reason) values ((select gone from t), (select listing from t), 'A report') $$,
  '42501', null, 'a deleted account cannot send a report');

-- ───────────── A live account still can ─────────────
select tests.as_user((select live from t));
update profiles set last_name = 'Okafor' where id = (select live from t);
select is((select last_name from profiles where id = (select live from t)), 'Okafor', 'a live account edits its name');
select lives_ok($$ insert into saved_listings (user_id, listing_id) values ((select live from t), (select listing from t)) $$,
  'a live account saves a stay');
select lives_ok($$ insert into push_tokens (token, user_id) values ('token-l', (select live from t)) $$,
  'a live account adds a push token');
select lives_ok($$ insert into reports (reporter_id, listing_id, reason) values ((select live from t), (select listing from t), 'A report') $$,
  'a live account sends a report');

select tests.as_admin();
select * from finish();
rollback;
