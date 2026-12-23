-- Deleting an account at the same moment as a payment arrives (Phase 6 payments review).
-- Two real connections (dblink), as in 060: one holds its transaction open while the other runs,
-- so these test the locks themselves, not one connection taking turns.
begin;
select plan(11);

create extension if not exists dblink with schema extensions;
select extensions.dblink_connect(name, format('dbname=postgres user=postgres password=postgres host=%s port=5432',
                                              host(inet_server_addr())))
  from unnest(array['setup', 'first', 'second']) name;

create function pg_temp.clean_up() returns void language sql as $f$
  select extensions.dblink_exec('setup', $q$
    delete from public.refunds where payment_id in (select p.id from public.payments p
      join public.bookings b on b.id = p.booking_id join auth.users u on u.id = b.host_id
      where u.email like 'gone-%@test.homely');
    delete from public.payouts where host_id in (select id from auth.users where email like 'gone-%@test.homely');
    delete from public.payments where booking_id in (select b.id from public.bookings b
      join auth.users u on u.id = b.host_id where u.email like 'gone-%@test.homely');
    delete from public.bookings where host_id in (select id from auth.users where email like 'gone-%@test.homely');
    delete from public.listings where host_id in (select id from auth.users where email like 'gone-%@test.homely');
    delete from auth.users where email like 'gone-%@test.homely';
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
-- Ada has a hold that ran out, with a payment still on its way. Bola has a live hold and a payment.
create temp table ids as
select * from extensions.dblink('setup', $q$
  with u as (select tests.create_user('gone-host@test.homely', 'Host') as host,
                    tests.create_user('gone-a@test.homely', 'Ada') as ada,
                    tests.create_user('gone-b@test.homely', 'Bola') as bola,
                    tests.create_user('gone-c@test.homely', 'Chi') as chi,
                    tests.create_user('gone-d@test.homely', 'Dayo') as dayo),
       l as (select u.*, tests.create_listing(host) as listing from u)
  select ada, bola, (public.create_booking(ada, listing, tests.today() + 10, tests.today() + 11, 1)).id,
         (public.create_booking(bola, listing, tests.today() + 20, tests.today() + 21, 1)).id,
         chi, dayo,
         (public.create_booking(chi, listing, tests.today() + 30, tests.today() + 31, 1)).id,
         (public.create_booking(dayo, listing, tests.today() + 40, tests.today() + 41, 1)).id
    from l
$q$) as t(ada uuid, bola uuid, ada_hold uuid, bola_hold uuid, chi uuid, dayo uuid, chi_hold uuid, dayo_hold uuid);
select extensions.dblink_exec('setup', format($q$
  update public.bookings set status = 'expired' where id = %1$L;
  insert into public.payments (booking_id, reference, amount_kobo)
  select id, case when id = %1$L then 'gone_ada' else 'gone_bola' end, total_kobo
    from public.bookings where id in (%1$L, %2$L);
$q$, (select ada_hold from ids), (select bola_hold from ids)));

-- ───────────── 1. Deletion first, payment lands while it is open ─────────────
select pg_temp.while_held(
  format('select public.delete_account_data(%L)', (select ada from ids)),
  format('select public.confirm_payment(%L, (select total_kobo from public.bookings where id = %L), %L, %L, %L)',
         'gone_ada', (select ada_hold from ids), 'NGN', 'tx_gone_ada', 'card'));
select is((select message from outcome), 'needs_refund', 'a payment that waits on a deletion is refunded');
select is((select status from extensions.dblink('setup',
            format('select status::text from public.bookings where id = %L', (select ada_hold from ids))) as t(status text)),
          'expired', 'and the stay is not booked for the deleted account');
select is((select deleted from extensions.dblink('setup',
            format('select deleted_at is not null from public.profiles where id = %L', (select ada from ids))) as t(deleted boolean)),
          true, 'and the deletion went through');

-- ───────────── 2. Payment first, deletion asked for while it is open ─────────────
select pg_temp.while_held(
  format('select public.confirm_payment(%L, (select total_kobo from public.bookings where id = %L), %L, %L, %L)',
         'gone_bola', (select bola_hold from ids), 'NGN', 'tx_gone_bola', 'card'),
  format('select public.delete_account_data(%L)', (select bola from ids)));
select matches((select message from outcome), 'has_upcoming_booking', 'a deletion that waits on a payment is refused');
select is((select status from extensions.dblink('setup',
            format('select status::text from public.bookings where id = %L', (select bola_hold from ids))) as t(status text)),
          'confirmed', 'and the paid stay stays booked');
select is((select deleted from extensions.dblink('setup',
            format('select deleted_at is not null from public.profiles where id = %L', (select bola from ids))) as t(deleted boolean)),
          false, 'and the account is kept');

-- ───────────── 3. Deletion first, a payment is started while it is open (Phase 7) ─────────────
select pg_temp.while_held(
  format('select public.delete_account_data(%L)', (select chi from ids)),
  format('select public.start_payment(%L, %L, %L)', (select chi_hold from ids), (select chi from ids), 'gone-chi'));
select matches((select message from outcome), 'account_not_found', 'a payment started while the account is deleted is refused');
select is((select n from extensions.dblink('setup',
            'select count(*)::int from public.payments where reference = ''gone-chi''') as t(n int)),
          0, 'and nothing is recorded to charge');

-- ───────────── 4. Payment started first, deletion asked for while it is open ─────────────
select pg_temp.while_held(
  format('select public.start_payment(%L, %L, %L)', (select dayo_hold from ids), (select dayo from ids), 'gone-dayo'),
  format('select public.delete_account_data(%L)', (select dayo from ids)));
select is((select ok from outcome), true, 'a deletion that waits on a payment being started goes through');
select is((select status from extensions.dblink('setup',
            format('select status::text from public.bookings where id = %L', (select dayo_hold from ids))) as t(status text)),
          'cancelled', 'and the hold is let go, so a late payment is refunded, not booked');
select is((select n from extensions.dblink('setup',
            'select count(*)::int from public.payments where reference = ''gone-dayo''') as t(n int)),
          1, 'the started payment stays on record for the refund');

select pg_temp.clean_up();
select extensions.dblink_disconnect(name) from unnest(array['setup', 'first', 'second']) name;
select * from finish();
rollback;
