-- Cancelling at the same moment as a payment, a second cancel or an account deletion
-- (Phase 8 database review). Two real connections, as in 110.
begin;
select plan(12);

create extension if not exists dblink with schema extensions;
select extensions.dblink_connect(name, format('dbname=postgres user=postgres password=postgres host=%s port=5432',
                                              host(inet_server_addr())))
  from unnest(array['setup', 'first', 'second']) name;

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
    delete from public.places where slug in ('test-area', 'test-state')
       and not exists (select 1 from public.listings where area_slug = 'test-area');
  $q$);
$f$;

-- "first" runs its command and keeps the transaction open. "second" starts its command, which
-- must wait for first's locks. Then first commits and second's answer is collected and committed.
create temp table outcome (ok boolean, message text);
create function pg_temp.while_held(first_sql text, second_sql text) returns void language plpgsql as $f$
declare res text;
begin
  delete from outcome;
  perform extensions.dblink_exec(c, 'set lock_timeout = ''10s''') from unnest(array['first', 'second']) c;
  perform extensions.dblink_exec('first', 'begin');
  perform * from extensions.dblink('first', first_sql) as t(r text);
  perform extensions.dblink_exec('second', 'begin');
  perform extensions.dblink_send_query('second', second_sql);
  perform pg_sleep(0.3);
  if extensions.dblink_is_busy('second') = 0 then raise exception 'second did not wait for first'; end if;
  perform extensions.dblink_exec('first', 'commit');
  select r into res from extensions.dblink_get_result('second', false) as t(r text);
  insert into outcome values (extensions.dblink_error_message('second') = 'OK',
                              coalesce(res, extensions.dblink_error_message('second')));
  perform * from extensions.dblink_get_result('second', false) as t(r text);
  perform extensions.dblink_exec('second', case when extensions.dblink_error_message('second') = 'OK'
                                                then 'commit' else 'rollback' end);
end $f$;

select pg_temp.clean_up();
-- Six bookings, one guest each: 1 and 2 are holds with a payment on its way, 3, 4 and 6 confirmed, 5 a hold.
create temp table ids as
select n, guest, null::uuid as booking from extensions.dblink('setup', $q$
  select n, tests.create_user('race-' || n || '@test.homely', 'Ada') from generate_series(1, 6) n
$q$) as t(n int, guest uuid);
create temp table l as select listing from extensions.dblink('setup',
  $q$ select tests.create_listing(tests.create_user('race-host@test.homely', 'Host')) $q$) as t(listing uuid);
update ids set booking = (select id from extensions.dblink('setup', format(
  case when n in (3, 4, 6) then 'select tests.confirmed_booking(%L, %L, tests.today() + %s, tests.today() + %s)'
       else 'select id from public.create_booking(%L, %L, tests.today() + %s, tests.today() + %s, 1)' end,
  case when n in (3, 4, 6) then (select listing from l) else guest end,
  case when n in (3, 4, 6) then guest else (select listing from l) end, 10 * n, 10 * n + 1)) as t(id uuid));
select extensions.dblink_exec('setup', format($q$
  insert into public.payments (booking_id, reference, amount_kobo)
  select id, case when id = %1$L then 'race_1' else 'race_2' end, total_kobo from public.bookings where id in (%1$L, %2$L);
$q$, (select booking from ids where n = 1), (select booking from ids where n = 2)));

create function pg_temp.cancel(p_n int) returns text language sql as $f$
  select format('select public.cancel_booking(%L, %L)::text', booking, guest) from ids where n = p_n;
$f$;
create function pg_temp.refunds(p_n int) returns text language sql as $f$
  select r from extensions.dblink('setup', format($q$
    select b.status || ' ' || count(r.id) || ' ' || coalesce(sum(r.amount_kobo), 0)
      from public.bookings b left join public.payments p on p.booking_id = b.id left join public.refunds r on r.payment_id = p.id
     where b.id = %L group by b.status $q$, (select booking from ids where n = p_n))) as t(r text);
$f$;

-- 1. The payment lands first, the cancel waits for it.
select pg_temp.while_held($$ select public.confirm_payment('race_1', 6600000, 'NGN', 'tx_race_1', 'card') $$, pg_temp.cancel(1));
select is((select message from outcome), '6600000', 'a cancel that waits on a payment gives that payment back');
select is(pg_temp.refunds(1), 'cancelled 1 6600000', 'with one refund');

-- 2. The cancel first, the payment lands while it is open.
select pg_temp.while_held(pg_temp.cancel(2), $$ select public.confirm_payment('race_2', 6600000, 'NGN', 'tx_race_2', 'card') $$);
select is((select message from outcome), 'needs_refund', 'a payment that waits on a cancel is refunded, not booked');
select is(pg_temp.refunds(2), 'cancelled 1 6600000', 'with one refund');

-- 3. Cancel tapped twice at the same moment.
select pg_temp.while_held(pg_temp.cancel(3), pg_temp.cancel(3));
select matches((select message from outcome), 'cannot_cancel', 'the second of two cancels at once is refused');
select is(pg_temp.refunds(3), 'cancelled 1 6600000', 'and there is one refund');

-- 4. Cancel first, then the account is deleted while it is open.
select pg_temp.while_held(pg_temp.cancel(4), format('select public.delete_account_data(%L)', (select guest from ids where n = 4)));
select is((select ok from outcome), true, 'an account can be deleted once its booking is cancelled');
select is(pg_temp.refunds(4), 'cancelled 1 6600000', 'and the refund is still owed');

-- 5. The account is deleted first, the cancel waits.
select pg_temp.while_held(format('select public.delete_account_data(%L)', (select guest from ids where n = 5)), pg_temp.cancel(5));
select matches((select message from outcome), 'account_not_found', 'a cancel that waits on a deletion is refused');
select is(pg_temp.refunds(5), 'cancelled 0 0', 'the hold was already let go by the deletion');

-- 6. Two operators start the same payout at the same moment.
select extensions.dblink_exec('setup', format('update public.bookings set check_in = tests.today(), check_out = tests.today() + 1 where id = %L', (select booking from ids where n = 6)));
create function pg_temp.start() returns text language sql as $f$
  select format('select naira::text from public.start_payout((select code from public.bookings where id = %L))', booking) from ids where n = 6;
$f$;
select pg_temp.while_held(pg_temp.start(), pg_temp.start());
select is((select ok from outcome), false, 'only one of two people can start a payout');
select matches((select message from outcome), 'payout_already_started', 'the other is told so');

select pg_temp.clean_up();
select extensions.dblink_disconnect(name) from unnest(array['setup', 'first', 'second']) name;
select * from finish();
rollback;
