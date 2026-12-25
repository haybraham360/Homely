-- The online demo looks after itself (docs/13): a cap on stays, and guests removed after two days.
begin;
select plan(14);

create temp table t as
select tests.create_user('host-g@test.homely', 'Host') as host,
       tests.create_user('member@test.homely', 'Ada') as member,
       tests.create_user(null, 'Guest') as old_guest,
       tests.create_user(null, 'Guest') as new_guest,
       tests.create_user(null, 'Guest') as real_payer,
       null::uuid as sample, null::uuid as real_stay;
update auth.users set email = null, is_anonymous = true
 where id in (select unnest(array[old_guest, new_guest, real_payer]) from t);
update auth.users set created_at = now() - interval '3 days'
 where id in (select unnest(array[old_guest, member, real_payer]) from t);
update t set sample = tests.create_listing(host);
update t set real_stay = tests.create_listing(host);
update listings set is_sample = true where id = (select sample from t);
update app_settings set allow_sample_listings = true;

create function pg_temp.book(p_guest uuid, p_stay uuid, p_from int, p_ref text) returns uuid language plpgsql as $$
declare hold uuid;
begin
  select id into hold from create_booking(p_guest, p_stay, tests.today() + p_from, tests.today() + p_from + 2, 2);
  perform start_payment(hold, p_guest, p_ref);
  return hold;
end $$;
create function pg_temp.pay(p_ref text) returns text language sql as $$
  select confirm_payment(p_ref, amount_kobo, 'NGN', 'tx-' || p_ref, 'card') from payments where reference = p_ref;
$$;

-- ───────────── At most 3 stays each ─────────────
select pg_temp.book((select old_guest from t), (select sample from t), 10 * n, 'homely-g' || n) from generate_series(1, 4) n;
select lives_ok(format($$ select start_demo_payment('homely-g%s', 1, 'https://x.test'), pg_temp.pay('homely-g%s') $$, n, n),
  'a guest can book stay ' || n) from generate_series(1, 3) n;
select throws_ok($$ select start_demo_payment('homely-g4', 1, 'https://x.test') $$, 'P0001', 'demo_refused',
  'but not a fourth, so nobody books out the demo');

-- ───────────── An old payment page ─────────────
select pg_temp.book((select new_guest from t), (select sample from t), 50, 'homely-n1');
select start_demo_payment('homely-n1', 1, 'https://x.test');
update demo_payments set created_at = now() - interval '25 hours' where reference = 'homely-n1';
select is(answer_demo_payment('homely-n1', true), null, 'a page left open since yesterday can no longer pay');

-- ───────────── Leaving ─────────────
select pg_temp.book((select real_payer from t), (select real_stay from t), 10, 'homely-r1');
select pg_temp.pay('homely-r1');
select tests.as_user((select member from t));
select throws_ok($$ select tidy_demo_guests() $$, '42501', null, 'a signed-in person cannot run it');
select tests.as_anon();
select throws_ok($$ select tidy_demo_guests() $$, '42501', null, 'nor someone signed out');
select tests.as_admin();

update app_settings set allow_sample_listings = false;
select is(tidy_demo_guests(), 0, 'in production, where sample stays are off, it removes nobody');
update app_settings set allow_sample_listings = true;
select ok(tidy_demo_guests() >= 1, 'in the demo it removes old guests');
select is((select count(*) from profiles where id = (select old_guest from t)), 0::bigint, 'with their name and phone');
select is((select count(*) from bookings where guest_id = (select old_guest from t)), 0::bigint,
  'and their bookings, so the dates are free again');
select is((select count(*) from auth.users where id = (select new_guest from t)), 1::bigint, 'a new guest stays');
select is((select count(*) from auth.users where id = (select member from t)), 1::bigint, 'anyone with an email stays');
select is((select count(*) from bookings where guest_id = (select real_payer from t)), 1::bigint,
  'a real stay that was really paid for is never removed');

select * from finish();
rollback;
