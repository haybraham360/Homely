-- Things happening at the same moment. docs/11.
-- Uses real, separate database connections (dblink), so this tests actual concurrency,
-- not one connection taking turns. Those connections only see committed data, so the test
-- stay and people are committed through a "setup" connection and deleted again at the end.
begin;
select plan(9);

create extension if not exists dblink with schema extensions;
select extensions.dblink_connect(name, format('dbname=postgres user=postgres password=postgres host=%s port=5432',
                                              host(inet_server_addr())))
  from unnest(array['setup', 'first', 'second']) name;

-- Removes everything this file commits, including what an interrupted earlier run left behind.
create function pg_temp.clean_up() returns void language sql as $f$
  select extensions.dblink_exec('setup', $q$
    delete from public.refunds where payment_id in (select p.id from public.payments p
      join public.bookings b on b.id = p.booking_id join auth.users u on u.id = b.host_id
      where u.email like 'race-%@test.homely');
    delete from public.payouts where host_id in (select id from auth.users where email like 'race-%@test.homely');
    delete from public.payments where booking_id in (select b.id from public.bookings b
      join auth.users u on u.id = b.host_id where u.email like 'race-%@test.homely');
    delete from public.bookings where host_id in (select id from auth.users where email like 'race-%@test.homely');
    delete from public.listings where host_id in (select id from auth.users where email like 'race-%@test.homely');
    delete from auth.users where email like 'race-%@test.homely';
    delete from public.tags where slug = 'test_pool';
    delete from public.places where slug = 'test-area';
    delete from public.places where slug = 'test-state';
  $q$);
$f$;

-- Sends two commands at once, waits for whichever finishes first, commits it, then collects
-- the other and commits it too. Results land in pg_temp.outcome as (who, ok, message).
create temp table outcome (who text, ok boolean, message text);
create function pg_temp.race(first_sql text, second_sql text) returns void language plpgsql as $f$
declare winner text; loser text; res text; err text;
begin
  delete from outcome;
  perform extensions.dblink_exec(c, 'set lock_timeout = ''10s''') from unnest(array['first', 'second']) c;
  perform extensions.dblink_exec(c, 'begin') from unnest(array['first', 'second']) c;
  perform extensions.dblink_send_query('first', first_sql);
  perform extensions.dblink_send_query('second', second_sql);
  for i in 1..200 loop
    if extensions.dblink_is_busy('first') = 0 then winner := 'first'; loser := 'second'; exit; end if;
    if extensions.dblink_is_busy('second') = 0 then winner := 'second'; loser := 'first'; exit; end if;
    perform pg_sleep(0.05);
  end loop;
  if winner is null then raise exception 'neither command finished within 10 seconds'; end if;
  foreach res in array array[winner, loser] loop
    select r into err from extensions.dblink_get_result(res, false) as t(r text);
    insert into outcome values (res, extensions.dblink_error_message(res) = 'OK', coalesce(err, extensions.dblink_error_message(res)));
    perform * from extensions.dblink_get_result(res, false) as t(r text);  -- dblink needs one more, empty, result
    perform extensions.dblink_exec(res, case when extensions.dblink_error_message(res) = 'OK' then 'commit' else 'rollback' end);
  end loop;
end $f$;

select pg_temp.clean_up();
create temp table ids as
select * from extensions.dblink('setup', $q$
  with u as (select tests.create_user('race-host@test.homely', 'Host') as host,
                    tests.create_user('race-a@test.homely', 'Ada') as guest_a,
                    tests.create_user('race-b@test.homely', 'Bola') as guest_b)
  select host, guest_a, guest_b, tests.create_listing(host) from u
$q$) as t(host uuid, guest_a uuid, guest_b uuid, listing uuid);

-- ───────────── 1. Two guests ask for overlapping nights at once ─────────────
select pg_temp.race(
  format('select (public.create_booking(%L, %L, tests.today() + 10, tests.today() + 13, 2)).id::text',
         (select guest_a from ids), (select listing from ids)),
  format('select (public.create_booking(%L, %L, tests.today() + 11, tests.today() + 12, 2)).id::text',
         (select guest_b from ids), (select listing from ids)));
select is((select count(*)::int from outcome where ok), 1, 'exactly one of two same-moment bookings succeeds');
select ok((select message from outcome where not ok) like '%dates_unavailable%',
  'the other is told the dates are unavailable, not a raw error');
select is((select count(*)::int from extensions.dblink('setup', format(
             'select 1 from public.bookings where listing_id = %L and status in (''held'', ''confirmed'')',
             (select listing from ids))) as t(x int)), 1,
  'exactly one booking exists for those dates');

-- ───────────── 2. A host blocks dates just as a late payment for them arrives ─────────────
-- Guest A's hold on nights 30-32 has expired, and their payment is only now being confirmed.
select extensions.dblink_exec('setup', format($q$
  with b as (select (public.create_booking(%1$L, %2$L, tests.today() + 30, tests.today() + 32, 1)).*)
  insert into public.payments (booking_id, reference, amount_kobo) select id, 'race_late', total_kobo from b;
  update public.bookings set hold_expires_at = now() - interval '1 minute'
   where listing_id = %2$L and check_in = tests.today() + 30;
$q$, (select guest_a from ids), (select listing from ids)));
-- The host's connection acts as the host; block_dates checks auth.uid().
select extensions.dblink_exec('first', format('set request.jwt.claims = %L',
                                               json_build_object('sub', (select host from ids))::text));
select pg_temp.race(
  format('select public.block_dates(%L, tests.today() + 31, tests.today() + 33)::text', (select listing from ids)),
  format('select public.confirm_payment(''race_late'', (select amount_kobo from public.payments where reference = ''race_late''), ''NGN'', ''tx_race'', ''card'')'));

create temp table after_race as
select * from extensions.dblink('setup', format($q$
  select exists (select 1 from public.bookings where listing_id = %1$L and check_in = tests.today() + 30 and status = 'confirmed'),
         exists (select 1 from public.listing_blocks where listing_id = %1$L and blocked && daterange(tests.today() + 30, tests.today() + 32))
$q$, (select listing from ids))) as t(confirmed boolean, blocked boolean);
select ok(not ((select confirmed from after_race) and (select blocked from after_race)),
  'a confirmed booking never ends up on dates the host blocked');
select ok((select confirmed from after_race) or (select blocked from after_race),
  'one of them wins');
select ok((select count(*) from outcome where who = 'first' and not ok and message like '%dates_booked%') = 1
          or (select confirmed from after_race) = false,
  'if the payment wins, the host is told the dates are booked');
select ok((select confirmed from after_race)
          or exists (select 1 from extensions.dblink('setup', $q$
               select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.reference = 'race_late'
             $q$) as t(x int)),
  'if the block wins, the guest''s payment is refunded');

-- ───────────── Clean up ─────────────
select pg_temp.clean_up();
select is((select count(*)::int from extensions.dblink('setup',
             $q$ select 1 from auth.users where email like 'race-%@test.homely' $q$) as t(x int)), 0,
  'the test people and stay are removed');
select is((select count(*)::int from extensions.dblink('setup',
             $q$ select 1 from public.places where slug like 'test-%' union all
                 select 1 from public.tags where slug = 'test_pool' $q$) as t(x int)), 0,
  'the test places and tag are removed');

select extensions.dblink_disconnect(name) from unnest(array['setup', 'first', 'second']) name;
select * from finish();
rollback;
