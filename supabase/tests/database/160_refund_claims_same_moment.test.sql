-- Two send-refunds jobs at the same moment never claim the same refund (docs/05: every job must be
-- safe to run twice at once). Two real connections (dblink), as in 060 and 110: the first claims
-- and keeps its transaction open; the second must skip what the first holds, without waiting.
begin;
select plan(4);

create extension if not exists dblink with schema extensions;
select extensions.dblink_connect(name, format('dbname=postgres user=postgres password=postgres host=%s port=5432',
                                              host(inet_server_addr())))
  from unnest(array['setup', 'first', 'second']) name;

create function pg_temp.clean_up() returns void language sql as $f$
  select extensions.dblink_exec('setup', $q$
    delete from public.refunds where payment_id in (select p.id from public.payments p
      join public.bookings b on b.id = p.booking_id join auth.users u on u.id = b.host_id
      where u.email like 'claim-%@test.homely');
    delete from public.payouts where host_id in (select id from auth.users where email like 'claim-%@test.homely');
    delete from public.payments where booking_id in (select b.id from public.bookings b
      join auth.users u on u.id = b.host_id where u.email like 'claim-%@test.homely');
    delete from public.bookings where host_id in (select id from auth.users where email like 'claim-%@test.homely');
    delete from public.listings where host_id in (select id from auth.users where email like 'claim-%@test.homely');
    delete from auth.users where email like 'claim-%@test.homely';
    delete from public.tags where slug = 'test_pool';
    delete from public.places where slug in ('test-area', 'test-state')
       and not exists (select 1 from public.listings where area_slug = 'test-area');
  $q$);
$f$;

select pg_temp.clean_up();
-- Four cancelled bookings with refunds waiting, committed so both connections see them.
select * from extensions.dblink('setup', $q$
  with u as (select tests.create_user('claim-host@test.homely', 'Host') as host,
                    tests.create_user('claim-guest@test.homely', 'Ada') as guest),
       l as (select u.*, tests.create_listing(u.host) as listing from u),
       b as (select l.guest, tests.confirmed_booking(l.listing, l.guest, tests.today() + 10 + d * 2,
                                                     tests.today() + 11 + d * 2) as id
               from l, generate_series(1, 4) d)
  select count(public.cancel_booking(b.id, b.guest))::text from b
$q$) as x(n text);

create temp table got (who text, refund uuid);
select extensions.dblink_exec('first', 'begin');
insert into got select 'first', r from extensions.dblink('first',
  'select refund_id from public.claim_refunds(3)') as x(r uuid);
select extensions.dblink_exec('second', 'set lock_timeout = ''2s''');
select extensions.dblink_exec('second', 'begin');
insert into got select 'second', r from extensions.dblink('second',
  'select refund_id from public.claim_refunds(10)') as x(r uuid);
select extensions.dblink_exec('second', 'commit');
select extensions.dblink_exec('first', 'commit');

select is((select count(*)::int from got where who = 'first'), 3, 'the first job claims three');
select is((select count(*)::int from got where who = 'second'), 1,
  'the second job, at the same moment, gets only the one left, without waiting');
select is((select count(distinct refund)::int from got), 4, 'no refund is claimed by both');
select is((select count(*)::int from extensions.dblink('setup', $q$
    select 1 from public.refunds r join public.payments p on p.id = r.payment_id
      join public.bookings b on b.id = p.booking_id join auth.users u on u.id = b.host_id
     where u.email = 'claim-host@test.homely' and r.status = 'processing' $q$) as x(one int)), 4,
  'all four are marked processing');

select pg_temp.clean_up();
select * from finish();
rollback;
