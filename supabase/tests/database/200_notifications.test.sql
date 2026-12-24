-- Notifications (docs/09): who is told what, once, and never at a booking's expense.
begin;
select plan(28);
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
select * from finish();
rollback;
