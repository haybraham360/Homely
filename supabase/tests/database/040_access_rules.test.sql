-- Who can't see or do what. docs/04, "Who can do what", and docs/11:
-- signed out, guest, other guest, host, other host and operator, refused where they must be.
begin;
select no_plan();

-- ───────────── People and data ─────────────
create temp table t as
select tests.create_user('guest-a@test.homely', 'Ada')  as guest_a,
       tests.create_user('guest-b@test.homely', 'Bola') as guest_b,
       tests.create_user('host-a@test.homely', 'Chidi') as host_a,
       tests.create_user('host-b@test.homely', 'Dayo')  as host_b,
       tests.create_user('operator@test.homely', 'Ope') as operator;
alter table t add column listing_a uuid, add column listing_b uuid, add column draft_a uuid,
              add column booking_a uuid, add column held_b uuid, add column conversation uuid, add column message uuid;
select tests.add_role(host_a, 'host'), tests.add_role(host_b, 'host'), tests.add_role(operator, 'operator') from t;
update t set listing_a = tests.create_listing(host_a), listing_b = tests.create_listing(host_b),
             draft_a = tests.create_listing(host_a, 'draft');
update profiles set phone = '+2348011111111' where id = (select guest_a from t);

-- Guest A has a confirmed, paid booking on host A's stay. Guest B only holds other dates there.
update t set booking_a = tests.confirmed_booking(listing_a, guest_a, tests.today() + 10, tests.today() + 12);
update t set held_b = (create_booking(guest_b, listing_a, tests.today() + 20, tests.today() + 22, 1)).id;
insert into refunds (payment_id, amount_kobo, reason)
select id, 100, 'test' from payments where booking_id = (select booking_a from t);
insert into listing_blocks (listing_id, blocked) select listing_a, daterange(tests.today() + 40, tests.today() + 41) from t;
insert into listing_photos (listing_id, path, alt)
select id, 'test/photo.jpg', 'Test photo' from listings where id in ((select listing_a from t), (select draft_a from t));

-- Guest A and host A talk. Guest A saved the stay, has a phone token, and blocked host B.
insert into conversations (listing_id, guest_id, host_id) select listing_a, guest_a, host_a from t;
update t set conversation = (select id from conversations where guest_id = t.guest_a);
insert into messages (conversation_id, sender_id, body) select conversation, guest_a, 'Is there parking?' from t;
update t set message = (select id from messages where conversation_id = t.conversation);
insert into saved_listings (user_id, listing_id) select guest_a, listing_a from t;
insert into push_tokens (token, user_id) select 'ExponentPushToken[test]', guest_a from t;
insert into user_blocks (blocker_id, blocked_id) select guest_a, host_b from t;
insert into reports (reporter_id, listing_id, reason) select guest_a, listing_b, 'Test report' from t;
insert into search_logs (query) values ('test search');
insert into payment_events (body_sha256, event, payload) values ('test', 'charge.success', '{}');
select hit_rate_limit('test', 60, 10);

grant select on t to anon, authenticated;

-- ───────────── Functions: who may call what ─────────────
-- Booking and money functions are for Edge Functions (service role) only.
select ok(not has_function_privilege(r, f, 'execute'), format('%s cannot run %s', r, f))
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.create_booking(uuid,uuid,date,date,integer)',
                    'public.confirm_payment(text,bigint,text,text,text)',
                    'public.cancel_booking(uuid,uuid,bigint)',
                    'public.expire_holds()', 'public.complete_stays()',
                    'public.hit_rate_limit(text,integer,integer)',
                    'public.tax_rate_bps(text)', 'public.place_and_children(text[])',
                    'public.handle_new_user()', 'public.check_listing_tags()', 'public.on_new_message()']) f;
select ok(not has_function_privilege('anon', f, 'execute'), format('signed out cannot run %s', f))
  from unnest(array['public.start_conversation(uuid)', 'public.mark_read(uuid,uuid)',
                    'public.block_dates(uuid,date,date,text)']) f;
select ok(has_function_privilege('service_role', 'public.create_booking(uuid,uuid,date,date,integer)', 'execute'),
  'the service role (Edge Functions) can create bookings');

-- ───────────── Signed out ─────────────
select tests.as_anon();
select throws_ok(format('select * from public.%I', tbl), '42501', null, format('signed out cannot read %s', tbl))
  from unnest(array['app_settings', 'tax_rules', 'profiles', 'user_roles', 'push_tokens', 'user_blocks',
                    'search_logs', 'rate_limits', 'listing_private', 'listing_blocks', 'saved_listings',
                    'bookings', 'payments', 'payment_events', 'refunds', 'payouts', 'conversations',
                    'messages', 'reports']) tbl;
select is((select count(*)::int from listings where id in ((select listing_a from t), (select listing_b from t),
                                                           (select draft_a from t))), 2,
  'signed out sees published stays, not drafts');
select is((select count(*)::int from listing_photos where listing_id = (select listing_a from t)), 1,
  'signed out can see photos of published stays');
select is((select count(*)::int from listing_photos where listing_id = (select draft_a from t)), 0,
  'signed out cannot see photos of drafts');
select throws_ok($$ update listings set title = 'Changed by anon' $$, '42501', null, 'signed out cannot edit stays');
select throws_ok($$ insert into saved_listings (user_id, listing_id) select guest_a, listing_a from t $$,
  '42501', null, 'signed out cannot save stays');
select is((select first_name from public_profiles where id = (select host_a from t)), 'Chidi',
  'signed out can see a host''s first name');
select tests.as_admin();
select hasnt_column('public', 'public_profiles', 'phone', 'public profiles never include a phone number');
select hasnt_column('public', 'listings', 'address', 'stays never include the exact address');

-- ───────────── Other guest (guest B) ─────────────
select tests.as_user((select guest_b from t));
select is((select count(*)::int from bookings where id = (select booking_a from t)), 0, 'another guest cannot see my booking');
select is((select count(*)::int from listing_private), 0,
  'a guest with only a hold cannot see the exact address');
select is((select count(*)::int from payments), 0, 'another guest cannot see my payments');
select is((select count(*)::int from refunds), 0, 'another guest cannot see my refunds');
select is((select count(*)::int from payouts), 0, 'a guest cannot see payouts');
select is((select count(*)::int from conversations), 0, 'another guest cannot see my conversations');
select is((select count(*)::int from messages), 0, 'another guest cannot read my messages');
select is((select count(*)::int from saved_listings), 0, 'another guest cannot see my saved stays');
select is((select count(*)::int from push_tokens), 0, 'another guest cannot see my phone tokens');
select is((select count(*)::int from user_blocks), 0, 'another guest cannot see who I blocked');
select is((select count(*)::int from profiles), 1, 'a guest sees only their own profile');
select is((select count(*)::int from user_roles), 0, 'a guest cannot see other people''s roles');
select is((select count(*)::int from listing_blocks), 0, 'a guest cannot see a host''s blocked dates');
select throws_ok(format('select * from public.%I', tbl), '42501', null, format('a guest cannot read %s', tbl))
  from unnest(array['app_settings', 'tax_rules', 'search_logs', 'rate_limits', 'payment_events', 'reports']) tbl;
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select conversation, guest_b, 'hi' from t $$,
  '42501', null, 'another guest cannot write into my conversation');
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select conversation, guest_a, 'hi' from t $$,
  '42501', null, 'another guest cannot send a message as me');
select throws_ok($$ insert into saved_listings (user_id, listing_id) select guest_a, listing_b from t $$,
  '42501', null, 'another guest cannot save stays to my list');
select throws_ok($$ insert into user_roles (user_id, role) select guest_b, 'operator' from t $$,
  '42501', null, 'nobody can make themselves an operator');
select throws_ok($$ update profiles set deleted_at = now() where id = (select guest_b from t) $$,
  '42501', null, 'a guest cannot change fields outside their editable profile');
select throws_ok($$ update listings set nightly_price_kobo = 1 $$, '42501', null, 'a guest cannot change prices');
select throws_ok($$ select block_dates((select listing_a from t), tests.today() + 50, tests.today() + 51) $$,
  'listing_not_found', 'a guest cannot block a host''s dates');
update profiles set first_name = 'Hacked' where id = (select guest_a from t);
delete from listing_blocks;
select tests.as_admin();
select is((select first_name from profiles where id = (select guest_a from t)), 'Ada',
  'another guest cannot edit my profile');
select is((select count(*)::int from listing_blocks), 1, 'a guest cannot remove a host''s blocked dates');

-- ───────────── Guest A, on their own things ─────────────
select tests.as_user((select guest_a from t));
select is((select count(*)::int from bookings), 1, 'a guest sees their own booking');
select is((select count(*)::int from listing_private where listing_id = (select listing_a from t)), 1,
  'a guest with a confirmed booking can see the exact address');
select is((select count(*)::int from listing_private where listing_id = (select listing_b from t)), 0,
  'but not the address of other stays');
select is((select count(*)::int from payments), 1, 'a guest sees their own payment');
select is((select count(*)::int from refunds), 1, 'a guest sees their own refund');
select is((select count(*)::int from messages), 1, 'a guest reads their own conversation');
select is((select count(*)::int from payouts), 0, 'a guest never sees host payouts');
update profiles set first_name = 'Adaeze' where id = (select guest_a from t);
select is((select first_name from profiles where id = (select guest_a from t)), 'Adaeze', 'a guest can edit their own name');

-- ───────────── Host A ─────────────
select tests.as_user((select host_a from t));
select is((select count(*)::int from listing_private where listing_id in ((select listing_a from t), (select draft_a from t))),
  2, 'a host sees the address of their own stays, drafts included');
select is((select count(*)::int from listing_private where listing_id = (select listing_b from t)), 0,
  'a host cannot see the address of another host''s stay');
select is((select count(*)::int from bookings), 1, 'a host sees confirmed bookings on their stays');
select is((select count(*)::int from bookings where id = (select held_b from t)), 0,
  'a host does not see unpaid holds');
select is((select count(*)::int from listings where id = (select draft_a from t)), 1, 'a host sees their own draft');
select is((select count(*)::int from payments), 0, 'a host cannot see guests'' payments');
select is((select count(*)::int from refunds), 0, 'a host cannot see guests'' refunds');
select is((select count(*)::int from payouts), 1, 'a host sees their own payout');
select is((select count(*)::int from listing_blocks), 1, 'a host sees their own blocked dates');
select is((select count(*)::int from messages), 1, 'a host reads conversations about their stays');
select throws_ok($$ select block_dates((select listing_b from t), tests.today() + 50, tests.today() + 51) $$,
  'listing_not_found', 'a host cannot block another host''s dates');
select throws_ok($$ select block_dates((select listing_a from t), tests.today() + 10, tests.today() + 11) $$,
  'dates_booked', 'a host cannot block dates that are already booked');
select lives_ok($$ select block_dates((select listing_a from t), tests.today() + 60, tests.today() + 62) $$,
  'a host can block free dates on their own stay');
select throws_ok($$ update listings set title = 'Changed by host' $$, '42501', null,
  'a host cannot edit stays in version one');

-- ───────────── Host B, about host A's things ─────────────
select tests.as_user((select host_b from t));
select is((select count(*)::int from listing_private where listing_id = (select listing_a from t)), 0,
  'another host cannot see my stay''s address');
select is((select count(*)::int from bookings), 0, 'another host cannot see my bookings');
select is((select count(*)::int from payouts), 0, 'another host cannot see my payouts');
select is((select count(*)::int from conversations), 0, 'another host cannot see my conversations');
select is((select count(*)::int from listings where id = (select draft_a from t)), 0,
  'another host cannot see my draft');

-- ───────────── Operator ─────────────
select tests.as_user((select operator from t));
select is((select count(*)::int from bookings), 2, 'an operator sees every booking');
select is((select count(*)::int from payments where booking_id = (select booking_a from t)), 1, 'an operator sees payments');
select is((select count(*)::int from refunds), 1, 'an operator sees refunds');
select is((select count(*)::int from payouts), 1, 'an operator sees payouts');
select is((select count(*)::int from listing_private where listing_id in ((select listing_a from t), (select listing_b from t))),
  2, 'an operator sees exact addresses');
select is((select count(*)::int from listings where id = (select draft_a from t)), 1, 'an operator sees drafts');
select is((select count(*)::int from messages), 0, 'an operator cannot read private messages');
select throws_ok(format('select * from public.%I', tbl), '42501', null,
  format('an operator uses the dashboard, not the app, for %s', tbl))
  from unnest(array['app_settings', 'search_logs', 'payment_events']) tbl;
select throws_ok($$ insert into user_roles (user_id, role) select guest_b, 'operator' from t $$,
  '42501', null, 'an operator cannot hand out roles from the app');

select tests.as_admin();

-- ───────────── More refusals (Phase 1 database review) ─────────────
select tests.as_user((select guest_b from t));
select throws_ok($$ insert into reports (reporter_id, conversation_id, reason) select guest_b, conversation, 'Not my chat' from t $$,
  '42501', null, 'a guest cannot report a conversation they are not in');
select throws_ok($$ insert into reports (reporter_id, listing_id, reason) select guest_b, draft_a, 'Hidden stay' from t $$,
  '42501', null, 'a guest cannot report a stay they cannot see');
select throws_ok($$ insert into reports (reporter_id, listing_id, reason) select guest_a, listing_a, 'As someone else' from t $$,
  '42501', null, 'a guest cannot file a report as someone else');
select lives_ok($$ insert into reports (reporter_id, listing_id, reason) select guest_b, listing_a, 'Photos look wrong' from t $$,
  'a guest can report a stay they can see');
select throws_ok($$ insert into push_tokens (token, user_id) select 'ExponentPushToken[other]', guest_a from t $$,
  '42501', null, 'a guest cannot register a phone token for someone else');
select throws_ok($$ insert into user_blocks (blocker_id, blocked_id) select guest_a, guest_b from t $$,
  '42501', null, 'a guest cannot block people on someone else''s behalf');
select is(can_message((select conversation from t)), false, 'a guest cannot message in a conversation they are not in');
select throws_ok(format('insert into %I (place_slug, name, rate_bps) values (''test-area'', ''x'', 1)', 'tax_rules'),
  '42501', null, 'a signed-in person cannot add tax rules');
select throws_ok(format('insert into %I (slug, name, kind, lat, lng) values (''x'', ''x'', ''area'', 0, 0)', 'places'),
  '42501', null, 'a signed-in person cannot add places');
select throws_ok(format('insert into %I (slug, label, kind) values (''x'', ''x'', ''amenity'')', 'tags'),
  '42501', null, 'a signed-in person cannot add tags');
select throws_ok(format('insert into %I (slug, year, name, starts_on, ends_on) values (''x'', 2030, ''x'', ''2030-01-01'', ''2030-01-02'')', 'calendar_events'),
  '42501', null, 'a signed-in person cannot add holidays');
select mark_read((select conversation from t), (select message from t));
select tests.as_admin();
select is((select guest_read_at = (select created_at from messages where conversation_id = t.conversation)
             from conversations c, t where c.id = t.conversation), true,
  'a guest cannot mark someone else''s conversation as read');

select tests.as_user((select host_b from t));
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select conversation, host_b, 'hi' from t $$,
  '42501', null, 'another host cannot write into my conversation');
select is((select count(*)::int from listing_blocks), 0, 'another host cannot see my blocked dates');
select is((select count(*)::int from messages), 0, 'another host cannot read my messages');
delete from listing_blocks;
select tests.as_admin();
select ok((select count(*) from listing_blocks where listing_id = (select listing_a from t)) > 0,
  'another host cannot remove my blocked dates');

select tests.as_user((select host_a from t));
select is((select count(*)::int from profiles where id = (select guest_a from t)), 0,
  'a host cannot read a guest''s profile or phone number');
select throws_ok($$ select block_dates((select listing_a from t), tests.today() + 80, tests.today() + 79) $$,
  'invalid_dates', 'blocking with the end before the start gives a clear error');
select throws_ok($$ select block_dates((select listing_a from t), tests.today() + 80, tests.today() + 81, repeat('x', 501)) $$,
  'invalid_note', 'a block note longer than 500 characters is refused');

select tests.as_user((select operator from t));
select is((select count(*)::int from conversations), 0, 'an operator cannot list private conversations');
select tests.as_admin();

-- Blocking stops messages.
insert into user_blocks (blocker_id, blocked_id) select host_a, guest_a from t;
select tests.as_user((select guest_a from t));
select throws_ok($$ insert into messages (conversation_id, sender_id, body) select conversation, guest_a, 'hello?' from t $$,
  '42501', null, 'someone who is blocked cannot send a message');
select tests.as_admin();
delete from user_blocks where blocker_id = (select host_a from t);

-- Hosts only see bookings that were paid, even after they are cancelled.
select cancel_booking((select held_b from t), (select guest_b from t));
select tests.as_user((select host_a from t));
select is((select count(*)::int from bookings where id = (select held_b from t)), 0,
  'a host does not see an unpaid hold that was cancelled');
select tests.as_admin();

-- Cancelling a booking takes the exact address away again.
delete from refunds where reason = 'test';
select cancel_booking((select booking_a from t), (select guest_a from t));
select tests.as_user((select guest_a from t));
select is((select count(*)::int from listing_private), 0, 'after cancelling, the guest no longer sees the address');
select tests.as_user((select host_a from t));
select is((select count(*)::int from bookings where id = (select booking_a from t)), 1,
  'the host still sees a paid booking after it is cancelled');

-- ───────────── Public names (decided 22 Dec 2026: hosts, plus people you talk to) ─────────────
select tests.as_admin();
update profiles set deleted_at = now() where id = (select host_b from t);
select tests.as_anon();
select is((select count(*)::int from public_profiles where id = (select host_a from t)), 1, 'signed out can see a host''s first name');
select is((select count(*)::int from public_profiles where id = (select guest_a from t)), 0, 'signed out cannot list guests');
select is((select count(*)::int from public_profiles where id = (select host_b from t)), 0, 'deleted people are not listed');
select tests.as_user((select host_a from t));
select is((select count(*)::int from public_profiles where id = (select guest_a from t)), 1,
  'a host can see the name of a guest they are talking to');
select tests.as_user((select guest_b from t));
select is((select count(*)::int from public_profiles where id = (select guest_a from t)), 0,
  'a guest cannot see another guest''s name');
select is((select count(*)::int from public_profiles where id = (select guest_b from t)), 1, 'a person can see their own name');
select tests.as_admin();

-- ───────────── Whole-database checks, so a future table or function can't slip through ─────────────
select is((select array_agg(c.relname::text order by c.relname) from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity),
  null, 'every table has row level security');

select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')),
  array['can_message', 'is_available', 'is_operator', 'quote_booking', 'refund_rules', 'release_push_token', 'report_crash', 'sample_ok',
        'search_listings', 'unavailable_nights'],
  'signed out can run exactly the expected functions');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')),
  array['block_dates', 'can_message', 'chat_started', 'host_bookings', 'host_money', 'is_available', 'is_live_user', 'is_operator', 'mark_read', 'my_booked_stays', 'my_conversations', 'quote_booking', 'refund_rules', 'register_push_token', 'release_push_token', 'report_crash', 'sample_ok',
        'search_listings', 'start_conversation', 'unavailable_nights', 'unblock_dates'],
  'signed in can run exactly the expected functions');

select is((select array_agg(table_name || ':' || privilege_type order by table_name, privilege_type)
             from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'),
  array['calendar_events:SELECT', 'listing_photos:SELECT', 'listings:SELECT', 'places:SELECT',
        'public_profiles:SELECT', 'tags:SELECT']::text[],
  'signed out has exactly the expected table rights');
select is((select array_agg(table_name || ':' || privilege_type order by table_name, privilege_type)
             from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public'),
  array['bookings:SELECT', 'calendar_events:SELECT', 'listing_blocks:DELETE',
        'listing_blocks:SELECT', 'listing_photos:SELECT', 'listing_private:SELECT', 'listing_vetting:SELECT', 'listings:SELECT',
        'messages:SELECT', 'payments:SELECT', 'places:SELECT', 'profiles:SELECT',
        'public_profiles:SELECT', 'push_tokens:DELETE', 'push_tokens:SELECT',
        'refunds:SELECT', 'saved_listings:DELETE', 'saved_listings:INSERT',
        'saved_listings:SELECT', 'tags:SELECT', 'user_blocks:DELETE', 'user_blocks:INSERT',
        'user_blocks:SELECT', 'user_roles:SELECT']::text[],
  'signed in has exactly the expected table rights');
select is((select count(*)::int from pg_default_acl d
            where d.defaclnamespace = 'public'::regnamespace and d.defaclrole = 'postgres'::regrole
              and exists (select 1 from aclexplode(d.defaclacl) a
                           where a.grantee in ('anon'::regrole, 'authenticated'::regrole))),
  0, 'tables, sequences and functions our migrations create start with no rights for app users');

select * from finish();
rollback;
