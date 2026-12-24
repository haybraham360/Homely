-- my_booked_stays(): a guest keeps seeing the stay they booked after the host pauses it.
-- cancel_booking() with the refund the guest was shown (docs/07: "shows the exact refund first").
begin;
select plan(17);

create temp table t as
select tests.create_user('host-tr@test.homely', 'Ngozi') as host,
       tests.create_user('guest-tr@test.homely', 'Ada') as guest,
       tests.create_user('other-tr@test.homely', 'Bola') as other;
alter table t add column listing uuid, add column booking uuid;
update t set listing = tests.create_listing(host);
update t set booking = tests.confirmed_booking(listing, guest, tests.today() + 4, tests.today() + 5);
update listings set status = 'paused' where id = (select listing from t);
grant select on t to anon, authenticated;

select tests.as_user((select guest from t));
select is((select count(*)::int from listings where id = (select listing from t)), 0, 'a paused stay is hidden from the stay list');
select is((select title || ' / ' || area || ' / ' || host_first_name || ' / ' || check_in_time from my_booked_stays()),
  'Test stay for database tests / Test Area / Ngozi / 14:00:00', 'but the guest who booked it still sees its name, area, host and times');
select tests.as_admin();
select tests.as_user((select other from t));
select is((select count(*)::int from my_booked_stays()), 0, 'someone else sees nothing');
select tests.as_admin();
select tests.as_user((select host from t));
select is((select count(*)::int from my_booked_stays()), 0, 'nor does the host: it is only for stays you booked');
select tests.as_admin();
select tests.as_anon();
select throws_ok('select * from my_booked_stays()', '42501', null, 'signed out cannot call it');
select tests.as_admin();

select ok(not has_function_privilege('authenticated', 'cancel_booking(uuid, uuid, bigint)', 'execute')
      and not has_function_privilege('anon', 'cancel_booking(uuid, uuid, bigint)', 'execute'), 'the app cannot call cancel_booking');
select ok(has_function_privilege('service_role', 'cancel_booking(uuid, uuid, bigint)', 'execute'), 'the server can');
select throws_ok($$ select cancel_booking((select booking from t), (select guest from t), 6600000) $$, 'P0001', 'refund_changed',
  'if the refund is no longer what the guest was shown, nothing is cancelled');
select is((select status::text from bookings where id = (select booking from t)), 'confirmed', 'the booking stands');
select is((select count(*)::int from refunds r join payments p on p.id = r.payment_id where p.booking_id = (select booking from t)), 0,
  'and no refund is made');
select is(cancel_booking((select booking from t), (select guest from t), 3300000), 3300000::bigint, 'with the right amount it is cancelled');
select is((select status::text from bookings where id = (select booking from t)), 'cancelled', 'and recorded');

-- Still theirs after cancelling, because they paid.
select tests.as_user((select guest from t));
select is((select count(*)::int from my_booked_stays()), 1, 'a cancelled booking that was paid for still shows its stay');
select tests.as_admin();
-- A hold shows the stay only while it runs.
insert into bookings (listing_id, guest_id, host_id, check_in, check_out, guests, status, hold_expires_at, nightly_price_kobo,
                      subtotal_kobo, cleaning_fee_kobo, service_fee_kobo, tax_kobo, total_kobo)
select listing, other, host, tests.today() + 10, tests.today() + 11, 1, 'held', now() + interval '10 minutes', b.nightly_price_kobo,
       b.subtotal_kobo, b.cleaning_fee_kobo, b.service_fee_kobo, b.tax_kobo, b.total_kobo
  from t join bookings b on b.id = t.booking;
select tests.as_user((select other from t));
select is((select count(*)::int from my_booked_stays()), 1, 'a running hold shows its stay');
select tests.as_admin();
update bookings set hold_expires_at = now() - interval '1 minute' where guest_id = (select other from t);
select tests.as_user((select other from t));
select is((select count(*)::int from my_booked_stays()), 0, 'a hold past its time does not, even before the clean-up job marks it');
select tests.as_admin();
update bookings set status = 'expired' where guest_id = (select other from t);
select tests.as_user((select other from t));
select is((select count(*)::int from my_booked_stays()), 0, 'a hold that ended unpaid does not');
select tests.as_admin();
insert into payments (booking_id, reference, amount_kobo, status, paid_at)
select id, 'late-' || id, total_kobo, 'succeeded', now() from bookings where guest_id = (select other from t);
select tests.as_user((select other from t));
select is((select count(*)::int from my_booked_stays()), 1, 'paid too late to be booked: they still see which stay it was');
select tests.as_admin();

select * from finish();
rollback;
