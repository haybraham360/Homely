-- cancel_booking(): who may cancel, and how much comes back. docs/08 and docs/11.
-- Each booking is 1 night: ₦50,000 + ₦10,000 cleaning + ₦6,000 fee = ₦66,000 (6,600,000 kobo).
begin;
select plan(19);

create temp table t as
select tests.create_user('host@test.homely', 'Host') as host,
       tests.create_user('guest@test.homely', 'Ada') as guest,
       tests.create_user('stranger@test.homely', 'Bola') as stranger,
       tests.create_user('operator@test.homely', 'Ope') as operator;
alter table t add column listing uuid;
update t set listing = tests.create_listing(host);
select tests.add_role((select operator from t), 'operator');

-- One confirmed booking per number of days before check-in.
create temp table b (days int primary key, id uuid);
insert into b select d, tests.confirmed_booking((select listing from t), (select guest from t),
                                                tests.today() + d, tests.today() + d + 1)
  from unnest(array[6, 5, 4, 2, 1, 0, 8, 9]) d;

select is(cancel_booking((select id from b where days = 6), (select guest from t)), 6600000::bigint,
  'guest cancelling 6 days before gets everything back');
select is(cancel_booking((select id from b where days = 5), (select guest from t)), 6600000::bigint,
  'guest cancelling 5 days before gets everything back');
select is(cancel_booking((select id from b where days = 4), (select guest from t)), 3300000::bigint,
  'guest cancelling 4 days before gets half back');
select is(cancel_booking((select id from b where days = 2), (select guest from t)), 3300000::bigint,
  'guest cancelling 2 days before gets half back');
select is(cancel_booking((select id from b where days = 1), (select guest from t)), 0::bigint,
  'guest cancelling 1 day before gets nothing back');
select throws_ok(format('select cancel_booking(%L, %L)', (select id from b where days = 0), (select guest from t)),
  'cannot_cancel', 'guest cannot cancel in the app on check-in day');

select is((select count(*)::int from refunds where reason = 'cancelled'), 4,
  'a refund is created only when money comes back');
select is((select status::text from payouts where booking_id = (select id from b where days = 1)), 'withheld',
  'a late cancellation holds back the host payout for an operator to decide');
select is((select status::text from bookings where id = (select id from b where days = 1)), 'cancelled',
  'the booking is cancelled');

-- Tapping cancel twice.
select throws_ok(format('select cancel_booking(%L, %L)', (select id from b where days = 6), (select guest from t)),
  'cannot_cancel', 'cancelling again is refused');
select is((select count(*)::int from refunds r join payments p on p.id = r.payment_id
            where p.booking_id = (select id from b where days = 6)), 1,
  'cancelling twice still makes one refund');

-- Who may cancel.
select throws_ok(format('select cancel_booking(%L, null)', (select id from b where days = 9)),
  'booking_not_found', 'a cancel with no person attached is refused');
select throws_ok(format('select cancel_booking(%L, %L)', (select id from b where days = 8), (select stranger from t)),
  'booking_not_found', 'someone unrelated cannot cancel, and is not told the booking exists');
select is(cancel_booking((select id from b where days = 8), (select host from t)), 6600000::bigint,
  'when the host cancels, the guest gets everything back');
select is(cancel_booking((select id from b where days = 9), (select operator from t)), 6600000::bigint,
  'when an operator cancels, the guest gets everything back');
select is(cancel_booking((select id from b where days = 0), (select host from t)), 6600000::bigint,
  'the host can still cancel on check-in day, with everything back to the guest (docs/08)');

-- A confirmed booking whose payment was already refunded by hand: a named error, not a raw one.
create temp table c as select tests.confirmed_booking((select listing from t), (select guest from t),
                                                     tests.today() + 30, tests.today() + 31) as id;
insert into refunds (payment_id, amount_kobo, reason)
select p.id, p.amount_kobo, 'refunded by an operator' from payments p where p.booking_id = (select id from c);
select throws_ok(format('select cancel_booking(%L, %L)', (select id from c), (select guest from t)),
  'payment_not_found', 'a cancel with no refundable payment says so, for an operator to handle');

-- A hold that was never paid.
select is(cancel_booking((create_booking((select guest from t), (select listing from t),
                                          tests.today() + 20, tests.today() + 21, 1)).id, (select guest from t)),
  0::bigint, 'cancelling an unpaid hold refunds nothing');
select ok(is_available((select listing from t), tests.today() + 20, tests.today() + 21),
  'and frees its dates');

select * from finish();
rollback;
