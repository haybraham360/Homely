-- unavailable_nights(): the taken nights for a stay's calendar (docs/07, Stay). Phase 5.
-- It says only which nights are taken, never by whom or why, and only for stays the caller may see.
begin;
select plan(9);

create temp table t as
select tests.create_user('host-n@test.homely', 'Host') as host,
       tests.create_user('guest-n@test.homely', 'Ada') as guest,
       tests.create_user('other-n@test.homely', 'Bola') as other;
alter table t add column listing uuid, add column draft uuid;
update t set listing = tests.create_listing(host), draft = tests.create_listing(host, 'draft');
grant select on t to anon, authenticated;

-- A confirmed stay on nights +10, +11 and a host block on +20.
do $$ begin
  perform tests.confirmed_booking((select listing from t), (select guest from t), tests.today() + 10, tests.today() + 12);
  perform tests.as_user((select host from t));
  perform block_dates((select listing from t), tests.today() + 20, tests.today() + 21, 'Family visiting');
  perform tests.as_admin();
end $$;

do $$ begin perform tests.as_anon(); end $$;
select results_eq(
  $$ select night from unavailable_nights((select listing from t), tests.today(), tests.today() + 30) order by 1 $$,
  $$ values (tests.today() + 10), (tests.today() + 11), (tests.today() + 20) $$,
  'a signed-out guest sees the booked and blocked nights'
);
select is(
  (select count(*)::int from unavailable_nights((select listing from t), tests.today() + 12, tests.today() + 20)),
  0,
  'check-out day and the nights between are free'
);

-- Holds count while they last.
do $$ begin
  perform tests.as_admin();
  perform create_booking((select other from t), (select listing from t), tests.today() + 15, tests.today() + 16, 1);
  perform tests.as_anon();
end $$;
select ok(
  exists (select 1 from unavailable_nights((select listing from t), tests.today(), tests.today() + 30) n
           where n.night = tests.today() + 15),
  'a live hold takes the night'
);
do $$ begin
  perform tests.as_admin();
  update bookings set hold_expires_at = now() - interval '1 minute' where guest_id = (select other from t);
  perform tests.as_anon();
end $$;
select ok(
  not exists (select 1 from unavailable_nights((select listing from t), tests.today(), tests.today() + 30) n
               where n.night = tests.today() + 15),
  'an expired hold frees the night'
);

-- Who can't use it.
select is(
  (select count(*)::int from unavailable_nights((select draft from t), tests.today(), tests.today() + 30)),
  0,
  'a draft stay shows nothing to a signed-out guest'
);
select throws_ok(
  $$ select * from unavailable_nights((select listing from t), tests.today(), tests.today() + 500) $$,
  'invalid_dates',
  'more than 400 days at once is refused'
);
select throws_ok(
  $$ select * from unavailable_nights((select listing from t), tests.today() + 5, tests.today() + 5) $$,
  'invalid_dates',
  'an empty range is refused'
);
do $$ begin perform tests.as_user((select other from t)); end $$;
select is(
  (select count(*)::int from unavailable_nights((select draft from t), tests.today(), tests.today() + 30)),
  0,
  'a draft stay shows nothing to another signed-in person'
);
do $$ begin perform tests.as_anon(); end $$;
select throws_ok(
  $$ select note from listing_blocks $$,
  '42501',
  null,
  'signed-out guests still can''t read block notes'
);

select * from finish();
rollback;
