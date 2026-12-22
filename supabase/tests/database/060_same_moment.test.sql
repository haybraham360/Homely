-- Two people booking the same dates at the same moment: exactly one wins. docs/11.
-- Uses two real, separate database connections (dblink), so this tests actual concurrency,
-- not one connection taking turns. Those connections only see committed data, so the test
-- stay and people are committed through a third connection and deleted again at the end.
begin;
select plan(5);

create extension if not exists dblink with schema extensions;
select extensions.dblink_connect(name, format('dbname=postgres user=postgres password=postgres host=%s port=5432',
                                              host(inet_server_addr())))
  from unnest(array['setup', 'first', 'second']) name;

-- Remove anything a previous, interrupted run left behind.
select extensions.dblink_exec('setup', $q$
  delete from public.bookings where listing_id in (select l.id from public.listings l
    join auth.users u on u.id = l.host_id where u.email like 'race-%@test.homely');
  delete from public.listings where host_id in (select id from auth.users where email like 'race-%@test.homely');
  delete from auth.users where email like 'race-%@test.homely';
$q$);

-- Committed test data.
create temp table ids as
select * from extensions.dblink('setup', $q$
  with u as (select tests.create_user('race-host@test.homely', 'Host') as host,
                    tests.create_user('race-a@test.homely', 'Ada') as guest_a,
                    tests.create_user('race-b@test.homely', 'Bola') as guest_b)
  select host, guest_a, guest_b, tests.create_listing(host) from u
$q$) as t(host uuid, guest_a uuid, guest_b uuid, listing uuid);

-- Both start a transaction, then both ask for overlapping nights without waiting for each other.
-- A 10 second lock limit makes a mistake fail the test instead of hanging it.
select extensions.dblink_exec(name, 'set lock_timeout = ''10s''') from unnest(array['first', 'second']) name;
select extensions.dblink_exec(name, 'begin') from unnest(array['first', 'second']) name;
select extensions.dblink_send_query('first', format(
  'select (public.create_booking(%L, %L, tests.today() + 10, tests.today() + 13, 2)).id',
  (select guest_a from ids), (select listing from ids)));
select extensions.dblink_send_query('second', format(
  'select (public.create_booking(%L, %L, tests.today() + 11, tests.today() + 12, 2)).id',
  (select guest_b from ids), (select listing from ids)));

-- Whichever gets the stay's row lock first finishes first; the other waits for it.
-- Commit the one that finished, then collect the other's answer.
create temp table race (winner text, loser text);
do $$
begin
  for i in 1..200 loop
    if extensions.dblink_is_busy('first') = 0 then insert into race values ('first', 'second'); return; end if;
    if extensions.dblink_is_busy('second') = 0 then insert into race values ('second', 'first'); return; end if;
    perform pg_sleep(0.05);
  end loop;
  raise exception 'neither booking request finished within 10 seconds';
end $$;

create temp table first_result as
  select * from extensions.dblink_get_result((select winner from race), false) as t(id uuid);
create temp table first_error as select extensions.dblink_error_message((select winner from race)) as message;
-- dblink needs one more, empty, result before the connection can be used again.
select * from extensions.dblink_get_result((select winner from race), false) as t(id uuid);
select extensions.dblink_exec((select winner from race), 'commit');
create temp table second_result as
  select * from extensions.dblink_get_result((select loser from race), false) as t(id uuid);
create temp table second_error as select extensions.dblink_error_message((select loser from race)) as message;
select * from extensions.dblink_get_result((select loser from race), false) as t(id uuid);
select extensions.dblink_exec((select loser from race), 'rollback');

select is((select count(*)::int from first_result where id is not null), 1,
  'the request that got there first holds the dates: ' || (select message from first_error));
select is((select count(*)::int from second_result where id is not null), 0, 'the other request does not');
select ok((select message from second_error) like '%dates_unavailable%',
  'the other request is told the dates are unavailable, not a raw error');
select is((select count(*)::int from extensions.dblink('setup', format(
             'select 1 from public.bookings where listing_id = %L and status in (''held'', ''confirmed'')',
             (select listing from ids))) as t(x int)), 1,
  'exactly one booking exists for those dates');

-- Clean up the committed test data.
select extensions.dblink_exec('setup', format($q$
  delete from public.bookings where listing_id = %1$L;
  delete from public.listings where id = %1$L;
  delete from auth.users where id in (%2$L, %3$L, %4$L);
$q$, (select listing from ids), (select host from ids), (select guest_a from ids), (select guest_b from ids)));
select is((select count(*)::int from extensions.dblink('setup',
             $q$ select 1 from auth.users where email like 'race-%@test.homely' $q$) as t(x int)), 0,
  'the test data is cleaned up');

select extensions.dblink_disconnect(name) from unnest(array['setup', 'first', 'second']) name;
select * from finish();
rollback;
