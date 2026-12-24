-- Notifications (docs/09): who is told what, once, and never at a booking's expense.
begin;
select plan(59);
create temp table t as
select tests.create_user('host-n@test.homely', 'Ngozi') as host, tests.create_user('guest-n@test.homely', 'Ada') as guest,
       tests.create_user('other-n@test.homely', 'Bola') as other;
alter table t add column listing uuid, add column booking uuid, add column chat uuid;
update t set listing = tests.create_listing(host);
grant select on t to authenticated;
delete from notifications;

create function pg_temp.told(p_who uuid) returns text language sql as $$
  select string_agg(kind || ':' || channel, ' ' order by kind, channel) from public.notifications where user_id = p_who $$;

-- A hold tells nobody; a confirmed booking tells both.
select create_booking(guest, listing, tests.today() + 1, tests.today() + 2, 1) from t;
select is((select count(*)::int from notifications), 0, 'an unpaid hold tells nobody');
delete from bookings where guest_id = (select guest from t);
update t set booking = tests.confirmed_booking(listing, guest, tests.today() + 1, tests.today() + 2);
select is(pg_temp.told((select guest from t)), 'booking_confirmed:push booking_confirmed:email', 'the guest hears about the booking');
select is(pg_temp.told((select host from t)), 'booking_confirmed:push booking_confirmed:email', 'and so does the host');

-- The day before.
select is(queue_checkins(), 1, 'a stay starting tomorrow is found');
select queue_checkins();
select is((select count(*)::int from notifications where kind = 'checkin_tomorrow'), 2, 'told once each, however often the job runs');

-- Claiming.
select register_push_token('ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]') from (select tests.as_user((select guest from t))) x;
select tests.as_admin();
create temp table c1 as select * from claim_notifications(100);
select is((select count(*)::int from c1), 6, 'all six are handed out');
select is((select tokens::text || ' / ' || other_name || ' / ' || to_host from c1 where kind = 'booking_confirmed' and channel = 'push' and not to_host),
  '{ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]} / Ngozi / false', 'the guest''s push has their phone and the host''s name');
select is((select email || ' / ' || other_name || ' / ' || total_kobo from c1 where channel = 'email' and to_host), 'host-n@test.homely / Ada / 6600000',
  'the host''s email has their address and the guest''s name');
select is((select count(*)::int from claim_notifications(100)), 0, 'nobody else gets the same ones');
select finish_notification(id, 'sent') from c1 where kind = 'booking_confirmed';
update notifications set claimed_at = now() - interval '6 minutes';
select is((select count(*)::int from claim_notifications(100)), 2, 'only the unfinished ones are handed out again');
update notifications set claimed_at = now() - interval '6 minutes', attempts = 5 where status = 'queued';
select is((select count(*)::int from claim_notifications(100)), 0, 'after 5 tries they are given up');
select is((select count(*)::int from notifications where status = 'failed'), 2, 'and marked failed');

-- Cancelling, then the refund arriving. Moved further off, because the day before gets nothing back.
update bookings set check_in = tests.today() + 20, check_out = tests.today() + 21 where id = (select booking from t);
select cancel_booking((select booking from t), (select guest from t));
select is((select count(*)::int from notifications where kind = 'booking_cancelled'), 4, 'both hear about a cancellation');
select is((select count(*)::int from notifications where kind = 'payment_refunded'), 0, 'a refund only asked for is not announced');
update refunds set status = 'processed' where payment_id in (select id from payments where booking_id = (select booking from t));
select is((select string_agg(distinct user_id::text, ',') from notifications where kind = 'payment_refunded'), (select guest::text from t), 'a refund that went through is, to the guest only');
create temp table c2 as select * from claim_notifications(100);
select ok((select bool_and(refund_kobo is null) from c2 where to_host), 'the host is not told the refund amount');
select ok((select bool_and(refund_kobo > 0) from c2 where not to_host), 'the guest is');

-- Messages.
delete from notifications;
insert into conversations (listing_id, guest_id, host_id) select listing, guest, host from t;
update t set chat = (select id from conversations where guest_id = t.guest);
insert into messages (conversation_id, sender_id, body) select chat, guest, 'one' from t;
insert into messages (conversation_id, sender_id, body) select chat, guest, 'two' from t;
select is(pg_temp.told((select host from t)), 'new_message:push', 'two waiting messages are one push, to the other person');
select is(pg_temp.told((select guest from t)), null, 'the sender is told nothing');
update conversations set host_read_at = now() + interval '1 second' where id = (select chat from t);
select is((select count(*)::int from claim_notifications(100)), 0, 'a message already read is not announced');

-- A queue that fails never stops the change.
alter table notifications add constraint broken check (kind <> 'new_message') not valid;
select lives_ok($$ insert into messages (conversation_id, sender_id, body) select chat, guest, 'three' from t $$, 'a message is saved even if its notification is not');
alter table notifications drop constraint broken;

-- Who may do what.
select tests.as_user((select other from t));
select throws_ok('select * from notifications', '42501', null, 'nobody reads the queue');
select throws_ok('select * from claim_notifications(1)', '42501', null, 'or takes from it');
select throws_ok($$ insert into push_tokens (token, user_id) select 'x', other from t $$, '42501', null, 'phones are added only through the function');
select throws_ok($$ select register_push_token('https://example.com') $$, 'invalid_token', 'which refuses anything that is not a phone token');
select register_push_token('ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]');
select tests.as_admin();
select is((select user_id from push_tokens where token like '%aaaa%'), (select other from t), 'a shared phone moves to whoever signed in last');
select tests.as_anon();
select throws_ok($$ select register_push_token('ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]') $$, '42501', null, 'signed out cannot add a phone');
select tests.as_admin();

update notifications set created_at = now() - interval '31 days';
select clean_up();
select is((select count(*)::int from notifications), 0, 'old ones are cleaned up');

-- ───────────── From the Phase 9 reviews ─────────────
-- Paid twice, then cancelled: two refunds, each told, each with its own amount.
create temp table b2 as select tests.confirmed_booking(listing, guest, tests.today() + 30, tests.today() + 31) as id from t;
insert into payments (booking_id, reference, amount_kobo) select id, 'homely_twice', 6600000 from b2;
select is(confirm_payment('homely_twice', 6600000, 'NGN', 'tx-2', 'card'), 'needs_refund', 'a second payment goes back');
delete from notifications;
update refunds set status = 'processed' where payment_id = (select id from payments where reference = 'homely_twice');
create temp table c3 as select * from claim_notifications(100);
select is((select string_agg(distinct kind || ' ' || refund_kobo || ' ' || extra_payment, ',') from c3), 'payment_refunded 6600000 true', 'it is told as an extra payment');
select cancel_booking((select id from b2), (select guest from t));
select is((select refund_kobo from claim_notifications(100) where kind = 'booking_cancelled' and channel = 'push' and not to_host), 6600000::bigint,
  'the cancellation counts only its own refund');
update refunds set status = 'processed' where payment_id in (select id from payments where booking_id = (select id from b2));
create temp table c4 as select * from claim_notifications(100);
select is((select string_agg(kind || ' ' || refund_kobo || ' ' || extra_payment, ',') from c4 where channel = 'push'), 'payment_refunded 6600000 false', 'the second refund is told too');

-- Only what is still true.
delete from notifications;
create temp table b3 as select tests.confirmed_booking(listing, guest, tests.today() + 1, tests.today() + 2) as id from t;
select queue_checkins();
update bookings set check_in = tests.today(), check_out = tests.today() + 1 where id = (select id from b3);
select is((select count(*)::int from claim_notifications(100) where kind = 'checkin_tomorrow'), 0, 'a reminder a day late is dropped');
update notifications set status = 'queued', claimed_at = null;
update bookings set check_in = tests.today() + 1, check_out = tests.today() + 2 where id = (select id from b3);
select cancel_booking((select id from b3), (select guest from t));
select is((select string_agg(distinct kind::text, ',') from claim_notifications(100)), 'booking_cancelled', 'after cancelling, only the cancellation is told');

-- Messages while one is being sent, and after a block.
delete from notifications;
update conversations set host_read_at = now() - interval '1 hour' where id = (select chat from t);
insert into messages (conversation_id, sender_id, body) select chat, guest, 'four' from t;
select is((select count(*)::int from claim_notifications(100)), 1, 'a message is handed out');
insert into messages (conversation_id, sender_id, body) select chat, guest, 'five' from t;
select is((select count(*)::int from notifications where status = 'queued' and claimed_at is null), 1, 'one written meanwhile gets its own');
insert into user_blocks (blocker_id, blocked_id) select host, guest from t;
select is((select count(*)::int from claim_notifications(100)), 0, 'nothing is announced after a block');
delete from user_blocks;

-- Letting go of a phone, also with nobody signed in.
select tests.as_anon();
select lives_ok($$ select release_push_token('ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]') $$, 'a signed-out phone can be let go');
select tests.as_admin();
select is((select count(*)::int from push_tokens where token like '%aaaa%'), 0, 'and is');

-- ───────────── Operators are told when something is wrong ─────────────
delete from notifications;
create temp table ops as select tests.create_user('op-n@test.homely', 'Ope') as op;
select tests.add_role(op, 'operator') from ops;
create function pg_temp.alerts() returns text language sql as $$
  select string_agg(alert || ':' || channel, ' ' order by alert, channel) from public.notifications n join ops on ops.op = n.user_id $$;
select tell_operators('{"payments_stuck": 0, "refunds_failed": 0}');
select is(pg_temp.alerts(), null, 'nothing wrong, nobody told');
select tell_operators('{"payments_stuck": 1, "refunds_failed": 2}');
select is(pg_temp.alerts(), 'payments_stuck,refunds_failed:push payments_stuck,refunds_failed:email', 'one push and one email, with every name');
select is((select count(*)::int from notifications where user_id in (select host from t union select guest from t)), 0, 'hosts and guests hear nothing');
delete from notifications;
select tell_operators('{"payments_stuck": 1, "refunds_failed": 2}');
select is(pg_temp.alerts(), null, 'the same again a quarter of an hour later is not repeated');
select tell_operators('{"payments_stuck": 2, "refunds_failed": 1}');
select is(pg_temp.alerts(), null, 'more of it within the hour waits');
update operator_alerts set told_at = now() - interval '61 minutes';
select tell_operators('{"payments_stuck": 2, "refunds_failed": 1}');
select is(pg_temp.alerts(), 'payments_stuck:push payments_stuck:email', 'more of it is told, less of it is not');
delete from notifications;
select tell_operators('{"payments_stuck": 2, "refunds_failed": 2}');
select is(pg_temp.alerts(), 'refunds_failed:push refunds_failed:email', 'and it counts from the lower number');
delete from notifications;
update operator_alerts set told_at = now() - interval '7 hours' where name = 'payments_stuck';
select tell_operators('{"payments_stuck": 2, "refunds_failed": 2}');
select is(pg_temp.alerts(), 'payments_stuck:push payments_stuck:email', 'told again after 6 hours if nobody put it right');
delete from notifications;
select tell_operators('{"payments_stuck": 0, "refunds_failed": 2}');
select tell_operators('{"payments_stuck": 1, "refunds_failed": 2}');
select is(pg_temp.alerts(), 'payments_stuck:push payments_stuck:email', 'put right, then wrong again, is told');
select is((select string_agg(channel || ':' || alert || ':' || coalesce(email, '-') || ':' || coalesce(stay, '-'), ' ' order by channel) from claim_notifications(10)),
  'push:payments_stuck:-:- email:payments_stuck:op-n@test.homely:-', 'the sender gets the names, and an address only for the email');
delete from notifications;
select queue_operator_alert('app_crashes');
delete from user_roles where user_id = (select op from ops);
select tell_operators('{"refunds_unfinished": 1}');
select ok(not exists (select 1 from operator_alerts where name = 'refunds_unfinished'), 'with nobody to tell, it is not marked as told');
select is((select count(*)::int from claim_notifications(10)), 0, 'someone who stopped being an operator is not told');
select ok(not has_function_privilege('authenticated', 'tell_operators(jsonb)', 'execute')
      and not has_function_privilege('anon', 'queue_operator_alert(text)', 'execute')
      and not has_function_privilege('authenticated', 'queue_operator_alert(text)', 'execute'), 'the app cannot send alerts');
select lives_ok($$ select tell_operators('{"payments_stuck": "many"}') $$, 'a fault in telling never stops the check itself');
select tests.as_user((select guest from t));
select throws_ok('select * from operator_alerts', '42501', null, 'nor read what is wrong');
select tests.as_anon();
select throws_ok('select * from operator_alerts', '42501', null, 'signed in or not');
select tests.as_admin();

-- Names are one line.
select tests.as_user((select other from t));
select throws_ok($$ update profiles set first_name = E'Homely.\n\nPay again' where id = (select other from t) $$, '23514', null, 'a name cannot have line breaks');
select tests.as_admin();
create temp table u as select tests.create_user('lines@test.homely', E'Ada\nPay') as id;
select is((select first_name from profiles join u using (id)), 'Ada Pay', 'one given at sign-up is made one line');

-- Deleting an account.
insert into push_tokens (token, user_id) select 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]', other from t;
insert into push_tickets (id, token) values ('ticket-b', 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]');
select delete_account_data((select other from t));
select is((select count(*)::int from push_tickets where id = 'ticket-b'), 0, 'no copy of a deleted person''s phone is kept');
select tests.as_user((select other from t));
select throws_ok($$ select register_push_token('ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]') $$, 'sign_in_required', 'and a deleted account adds none');
select tests.as_admin();
select * from finish();
rollback;
