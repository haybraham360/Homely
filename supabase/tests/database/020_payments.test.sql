-- confirm_payment(): the only way a booking becomes confirmed. docs/08 and docs/11.
-- It is called only after the amount and currency were read back from Paystack.
begin;
select plan(27);

create temp table t as
select tests.create_user('host@test.homely', 'Host') as host,
       tests.create_user('guest-a@test.homely', 'Ada') as guest_a,
       tests.create_user('guest-b@test.homely', 'Bola') as guest_b;
alter table t add column listing uuid, add column booking uuid;
update t set listing = tests.create_listing(host);
update t set booking = (create_booking(guest_a, listing, tests.today() + 10, tests.today() + 12, 2)).id;
-- 2 nights × ₦50,000 + ₦10,000 = ₦110,000, + ₦11,000 fee = ₦121,000.
insert into payments (booking_id, reference, amount_kobo) select booking, 'ref_one', 12100000 from t;

select is(confirm_payment('ref_unknown', 12100000, 'NGN', 'tx_0', 'card'), 'unknown_reference',
  'an unknown reference changes nothing');

-- Wrong amount or currency never confirms.
select is(confirm_payment('ref_one', 12000000, 'NGN', 'tx_1', 'card'), 'amount_mismatch',
  'a smaller amount than the booking total does not confirm');
select is(confirm_payment('ref_one', 12100000, 'USD', 'tx_1', 'card'), 'amount_mismatch',
  'the right number in another currency does not confirm');
select is(confirm_payment('ref_one', 12200000, 'NGN', 'tx_1', 'card'), 'amount_mismatch',
  'a larger amount than the booking total does not confirm');
select is(confirm_payment('ref_one', null, 'NGN', 'tx_1', 'card'), 'amount_mismatch',
  'a missing amount never confirms');
select is(confirm_payment('ref_one', 12100000, null, 'tx_1', 'card'), 'amount_mismatch',
  'a missing currency never confirms');
select is((select status::text from bookings where id = (select booking from t)), 'held',
  'after a mismatch the booking is still only held');
select is((select status::text from payments where reference = 'ref_one'), 'initialized',
  'after a mismatch the payment is untouched');

-- The real payment.
select is(confirm_payment('ref_one', 12100000, 'NGN', 'tx_1', 'card'), 'confirmed', 'the right amount confirms');
select is((select status::text from bookings where id = (select booking from t)), 'confirmed', 'the booking is confirmed');
select is((select amount_kobo from payouts where booking_id = (select booking from t)), 11000000::bigint,
  'the host is due nights plus cleaning, without our fee');

-- The same payment reported twice (webhook and reconcile job) confirms once.
select is(confirm_payment('ref_one', 12100000, 'NGN', 'tx_1', 'card'), 'already_confirmed',
  'the same payment again is already confirmed');
select is((select count(*)::int from payouts where booking_id = (select booking from t)), 1, 'still one payout');
select is((select count(*)::int from refunds), 0, 'and no refund');

-- A second payment for a booking that is already confirmed (guest tapped pay twice).
insert into payments (booking_id, reference, amount_kobo) select booking, 'ref_two', 12100000 from t;
select is(confirm_payment('ref_two', 12100000, 'NGN', 'tx_2', 'card'), 'needs_refund',
  'a second payment for a confirmed booking needs a refund');
select is((select r.amount_kobo from refunds r join payments p on p.id = r.payment_id where p.reference = 'ref_two'),
  12100000::bigint, 'the whole second payment is refunded');
select is(confirm_payment('ref_two', 12100000, 'NGN', 'tx_2', 'card'), 'needs_refund',
  'reporting the second payment again still says refund');
select is((select count(*)::int from refunds), 1, 'and still makes only one refund');

-- Late payment, dates still free: confirmed.
update t set booking = (create_booking(guest_b, listing, tests.today() + 20, tests.today() + 22, 2)).id;
insert into payments (booking_id, reference, amount_kobo) select booking, 'ref_late_free', 12100000 from t;
update bookings set hold_expires_at = now() - interval '5 minutes' where id = (select booking from t);
select expire_holds();
select is((select status::text from bookings where id = (select booking from t)), 'expired', 'the hold has expired');
select is(confirm_payment('ref_late_free', 12100000, 'NGN', 'tx_3', 'card'), 'confirmed',
  'a late payment confirms when the dates are still free');

-- Late payment, dates taken by someone else meanwhile: full refund.
update t set booking = (create_booking(guest_b, listing, tests.today() + 30, tests.today() + 32, 2)).id;
insert into payments (booking_id, reference, amount_kobo) select booking, 'ref_late_taken', 12100000 from t;
update bookings set hold_expires_at = now() - interval '5 minutes' where id = (select booking from t);
select tests.confirmed_booking((select listing from t), (select guest_a from t), tests.today() + 31, tests.today() + 33);
select is(confirm_payment('ref_late_taken', 12100000, 'NGN', 'tx_4', 'card'), 'needs_refund',
  'a late payment for dates someone else has booked needs a refund');
select is((select status::text from bookings where id = (select booking from t)), 'expired',
  'that booking stays expired');
select is((select r.amount_kobo from refunds r join payments p on p.id = r.payment_id where p.reference = 'ref_late_taken'),
  12100000::bigint, 'the refund is the whole payment');

-- Late payment for dates the host blocked meanwhile: full refund.
update t set booking = (create_booking(guest_b, listing, tests.today() + 40, tests.today() + 42, 2)).id;
insert into payments (booking_id, reference, amount_kobo) select booking, 'ref_late_blocked', 12100000 from t;
update bookings set status = 'expired', hold_expires_at = now() - interval '5 minutes' where id = (select booking from t);
insert into listing_blocks (listing_id, blocked) select listing, daterange(tests.today() + 40, tests.today() + 41) from t;
select is(confirm_payment('ref_late_blocked', 12100000, 'NGN', 'tx_5', 'card'), 'needs_refund',
  'a late payment for dates the host has blocked needs a refund');

-- Paid, but we heard only after the first night: refunded, never a booking for days already gone.
create temp table gone as select tests.create_listing(tests.create_user('gone-host@test.homely', 'Host')) as listing,
  tests.create_user('gone-guest@test.homely', 'Ada') as guest, null::uuid as booking, null::uuid as today;
update gone set booking = (select id from create_booking(guest, listing, tests.today() + 1, tests.today() + 2, 1));
insert into payments (booking_id, reference, amount_kobo) select b.id, 'gone-1', b.total_kobo from bookings b, gone where b.id = gone.booking;
update bookings set check_in = tests.today() - 2, check_out = tests.today() - 1, status = 'expired' where id = (select booking from gone);
select is(confirm_payment('gone-1', amount_kobo, 'NGN', 'tx-gone-1', 'card'), 'needs_refund', 'a stay already over is refunded') from payments where reference = 'gone-1';
select is((select status::text from bookings where id = (select booking from gone)), 'expired', 'not booked');
update gone set today = (select id from create_booking(guest, listing, tests.today(), tests.today() + 1, 1));
insert into payments (booking_id, reference, amount_kobo) select b.id, 'gone-2', b.total_kobo from bookings b, gone where b.id = gone.today;
update bookings set status = 'expired' where id = (select today from gone);
select is(confirm_payment('gone-2', amount_kobo, 'NGN', 'tx-gone-2', 'card'), 'confirmed', 'later on check-in day it is still booked') from payments where reference = 'gone-2';

select * from finish();
rollback;
