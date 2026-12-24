-- Chat rules (docs/09): limits, blocking both ways, unread counts, paused and sample stays.
begin;
select plan(46);

create temp table t as
select tests.create_user('host-m@test.homely', 'Ngozi') as host,
       tests.create_user('guest-m@test.homely', 'Ada') as guest,
       tests.create_user('other-m@test.homely', 'Bola') as other;
alter table t add column listing uuid, add column second uuid, add column chat uuid;
update t set listing = tests.create_listing(host), second = tests.create_listing(host);
grant select on t to anon, authenticated;

select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages'),
  'messages are sent live');
select is((select array_agg(tablename::text) from pg_publication_tables where pubname = 'supabase_realtime'),
  array['messages'], 'and nothing else is');

-- Starting.
select tests.as_user((select host from t));
select throws_ok($$ select start_conversation((select listing from t)) $$, 'own_listing', 'a host cannot message themselves');
select tests.as_admin();
select tests.as_user((select guest from t));
create temp table chat as select start_conversation((select listing from t)) as id;
grant select on chat to authenticated;
select is(start_conversation((select listing from t)), (select id from chat), 'starting again opens the same chat');
select is((select count(*)::int from my_conversations()), 0, 'a chat with no messages is not in the list');
select is((select other_first_name || ' / ' || listing_title || ' / ' || can_send from my_conversations((select id from chat))),
  'Ngozi / Test stay for database tests / true', 'but opens for the guest who started it');
select tests.as_admin();
select tests.as_user((select host from t));
select is((select count(*)::int from my_conversations((select id from chat))), 0, 'the host does not see an empty chat');
select is((select count(*)::int from conversations), 0, 'nor find it directly');
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select id, host, 'pay me' from chat, t $$, '42501', null, 'nor write in it first');
select tests.as_admin();

-- Sending and unread counts. Times are set by hand: everything here is one transaction.
select tests.as_user((select guest from t));
select lives_ok($$ insert into messages (id, conversation_id, sender_id, body)
  select '11111111-1111-4111-8111-111111111111', id, guest, 'Is there parking?' from chat, t $$, 'a guest can write');
select throws_ok($$ insert into messages (id, conversation_id, sender_id, body)
  select '11111111-1111-4111-8111-111111111111', id, guest, 'Is there parking?' from chat, t $$, '23505', null,
  'a retry with the same id is not a second message');
select throws_ok($$ insert into messages (conversation_id, sender_id, body, created_at)
  select id, guest, 'x', now() + interval '1 day' from chat, t $$, '42501', null, 'nobody chooses when a message was sent');
select throws_ok($$ update messages set body = 'changed' $$, '42501', null, 'nor changes one');
select throws_ok($$ delete from messages $$, '42501', null, 'nor deletes one');
select is((select unread || ' / ' || last_is_mine || ' / ' || i_am_host from my_conversations()), '0 / true / false',
  'your own message is not unread');
select tests.as_admin();
update conversations set host_read_at = now() - interval '1 hour' where id = (select id from chat);
select tests.as_user((select host from t));
select is((select unread || ' / ' || last_body || ' / ' || other_first_name || ' / ' || i_am_host from my_conversations()),
  '1 / Is there parking? / Ada / true', 'the host sees one unread message, who sent it and what it says');
select mark_read((select id from chat), '11111111-1111-4111-8111-111111111111');
select is((select unread from my_conversations()), 0, 'opening the chat marks it read');
select tests.as_admin();

-- A third person.
select tests.as_user((select other from t));
select is((select count(*)::int from my_conversations()), 0, 'a third person has no such chat');
select is((select count(*)::int from my_conversations((select id from chat))), 0, 'even with its id');
select is((select count(*)::int from messages), 0, 'and reads no messages');
select tests.as_admin();
select tests.as_anon();
select throws_ok('select * from my_conversations()', '42501', null, 'signed out cannot list chats');
select tests.as_admin();

-- Only up to what was shown.
insert into messages (id, conversation_id, sender_id, body, created_at)
  select '22222222-2222-4222-8222-222222222222', id, guest, 'newer', now() + interval '1 second' from chat, t;
select tests.as_user((select other from t));
select mark_read((select id from chat), '22222222-2222-4222-8222-222222222222');
select tests.as_admin();
select tests.as_user((select host from t));
select is((select unread from my_conversations()), 1, 'a stranger cannot mark a chat read');
select mark_read((select id from chat), '11111111-1111-4111-8111-111111111111');
select is((select unread from my_conversations()), 1, 'a message not shown yet stays unread');
select mark_read((select id from chat), '22222222-2222-4222-8222-222222222222');
select is((select unread from my_conversations()), 0, 'until it is');
select throws_ok('select guest_read_at from conversations', '42501', null, 'nobody sees when the other person read');
select tests.as_admin();
delete from messages where id = '22222222-2222-4222-8222-222222222222';
update conversations set last_message_at = now();

-- Size.
select tests.as_user((select guest from t));
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select id, guest, 'a' || repeat(' ', 2000) from chat, t $$,
  '23514', null, 'spaces count towards the limit');
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select id, guest, E'\n\n' from chat, t $$, '23514', null, 'a message of blank lines is refused');
select tests.as_admin();

-- An older message that finishes late does not move the chat back.
insert into messages (conversation_id, sender_id, body, created_at) select id, guest, 'late', now() - interval '1 day' from chat, t;
select is((select last_message_at from conversations where id = (select id from chat)), now(), 'a late, older message does not move the chat back');

-- Paused stays.
update listings set status = 'paused' where id in ((select listing from t), (select second from t));
select tests.as_user((select guest from t));
select is(start_conversation((select listing from t)), (select id from chat), 'a chat about a paused stay still opens');
select is((select can_send from my_conversations()), true, 'and can go on');
select throws_ok($$ select start_conversation((select second from t)) $$, 'listing_unavailable', 'a new chat about a paused stay cannot start');
select tests.as_admin();
update listings set status = 'published' where id in ((select listing from t), (select second from t));
create temp table booked as select tests.confirmed_booking((select second from t), (select guest from t), tests.today() + 5, tests.today() + 6) as id;
update listings set status = 'paused' where id = (select second from t);
select tests.as_user((select guest from t));
select lives_ok($$ select start_conversation((select second from t)) $$, 'unless they have booked it');
select tests.as_admin();

select tests.as_user((select guest from t));
select is((select booked from my_conversations(start_conversation((select second from t)))), true, 'a chat about a booked stay says so');
select is((select booked from my_conversations((select id from chat))), false, 'and one about a stay not booked does not');
select tests.as_admin();

-- Sample stays.
update listings set is_sample = true where id = (select listing from t);
update app_settings set allow_sample_listings = false;
select tests.as_user((select guest from t));
select is(can_message((select id from chat)), false, 'with samples off, an old chat about a sample stay is closed');
select tests.as_admin();
update listings set is_sample = false where id = (select listing from t);

-- Blocking, both ways.
select tests.as_user((select host from t));
insert into user_blocks (blocker_id, blocked_id) select host, guest from t;
select is((select i_blocked || ' / ' || can_send from my_conversations((select id from chat))), 'true / false', 'after blocking, the host cannot write');
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select id, host, 'x' from chat, t $$, '42501', null, 'their message is refused');
select tests.as_admin();
select tests.as_user((select guest from t));
select is((select i_blocked || ' / ' || can_send from my_conversations((select id from chat))), 'false / false', 'nor can the guest, who is not told they blocked anyone');
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select id, guest, 'x' from chat, t $$, '42501', null, 'and theirs is refused');
select tests.as_admin();
select is((select status::text from bookings where id = (select id from booked)), 'confirmed', 'a block does not cancel a booking');
delete from user_blocks;

-- Limits.
delete from rate_limits where bucket like 'message:%';
select tests.as_user((select guest from t));
insert into messages (conversation_id, sender_id, body) select id, guest, 'n' || n from chat, t, generate_series(1, 30) n;
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select id, guest, 'n31' from chat, t $$,
  'too_many_messages', 'the 31st message in a minute is refused');
select throws_ok($$ insert into messages (id, conversation_id, sender_id, body) select '11111111-1111-4111-8111-111111111111', id, guest, 'x' from chat, t $$,
  '23505', null, 'at the limit, a retry of a delivered message still says it was delivered');
select tests.as_admin();
select tests.as_user((select other from t));
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select id, guest, 'x' from chat, t $$,
  '42501', null, 'a stranger cannot tell that someone is at their limit');
select tests.as_admin();
select tests.as_user((select guest from t));
insert into reports (reporter_id, conversation_id, reason) select guest, id, 'Asked me to pay outside' from chat, t, generate_series(1, 20);
select throws_ok($$ insert into reports (reporter_id, conversation_id, reason) select guest, id, 'Again' from chat, t $$,
  'too_many_reports', 'the 21st report in a day is refused');
select tests.as_admin();

-- A deleted account.
update profiles set deleted_at = now(), first_name = '' where id = (select host from t);
select tests.as_user((select guest from t));
select is((select coalesce(other_first_name, 'nobody') || ' / ' || can_send from my_conversations((select id from chat))),
  'nobody / false', 'a deleted person has no name and cannot be written to');
select tests.as_admin();
update profiles set deleted_at = now() where id = (select guest from t);
select tests.as_user((select guest from t));
select throws_ok($$ select start_conversation((select second from t)) $$, 'sign_in_required', 'a deleted account cannot start a chat');
select tests.as_admin();

select * from finish();
rollback;
