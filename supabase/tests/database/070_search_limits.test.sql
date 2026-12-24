-- search_listings() is called by our server and is_available() by anyone, so they refuse
-- requests that could run for a long time, and never reveal stays people can't see.
begin;
select plan(14);

create temp table t as
select tests.create_user('host@test.homely', 'Host') as host;
alter table t add column draft uuid, add column listing uuid;
update t set draft = tests.create_listing(host, 'draft'), listing = tests.create_listing(host);
grant select on t to anon, authenticated;

select tests.as_anon();
select throws_ok($$ select * from search_listings('{}'::jsonb, 20, 0) $$, '42501', null, 'the app searches only through our server');
select tests.as_admin();
select lives_ok($$ select * from search_listings(jsonb_build_object(
  'window_from', tests.today() + 1, 'window_to', tests.today() + 367, 'nights', 2), 20, 0) $$,
  'a flexible window of up to 366 days is fine');
select throws_ok($$ select * from search_listings(jsonb_build_object(
  'window_from', tests.today() + 1, 'window_to', tests.today() + 368, 'nights', 2), 20, 0) $$,
  'invalid_search', 'a flexible window longer than 366 days is refused');
select throws_ok($$ select * from search_listings(jsonb_build_object(
  'window_from', tests.today() + 10, 'window_to', tests.today() + 5, 'nights', 2), 20, 0) $$,
  'invalid_search', 'a window that ends before it starts is refused');
select throws_ok($$ select * from search_listings(jsonb_build_object('nights', 91), 20, 0) $$,
  'invalid_search', 'more than 90 nights is refused');
select throws_ok($$ select * from search_listings(jsonb_build_object('nights', 0), 20, 0) $$,
  'invalid_search', 'zero nights is refused');
select throws_ok($$ select * from search_listings(jsonb_build_object(
  'check_in', tests.today() + 1, 'check_out', tests.today() + 92), 20, 0) $$,
  'invalid_search', 'a stay longer than 90 nights is refused');
select throws_ok($$ select * from search_listings(jsonb_build_object(
  'check_in', tests.today() + 5, 'check_out', tests.today() + 5), 20, 0) $$,
  'invalid_search', 'check-out on the check-in day is refused');
select throws_ok($$ select * from search_listings(jsonb_build_object(
  'check_in', tests.today() - 1, 'check_out', tests.today() + 1), 20, 0) $$,
  'invalid_search', 'check-in in the past is refused');
select lives_ok($$ select * from search_listings(jsonb_build_object(
  'check_in', tests.today(), 'check_out', tests.today() + 2), 20, 0) $$,
  'check-in today is fine');

select is(is_available((select draft from t), tests.today() + 1, tests.today() + 2), false,
  'is_available says nothing about a draft to someone who cannot see it');
select is(is_available((select listing from t), tests.today() + 1, tests.today() + 2), true,
  'is_available works for a published stay');
select throws_ok($$ select is_available((select listing from t), tests.today() + 5, tests.today() + 4) $$,
  'invalid_dates', 'is_available with check-out before check-in gives a clear error');
select tests.as_user((select host from t));
select is(is_available((select draft from t), tests.today() + 1, tests.today() + 2), true,
  'a host can check dates on their own draft');
select tests.as_admin();

select * from finish();
rollback;
