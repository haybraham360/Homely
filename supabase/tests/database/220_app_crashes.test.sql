-- Crash reports (docs/10): anyone may send one, only our team can read them, and only our own code's words fit.
begin;
select no_plan();
select tests.as_anon();
select lives_ok($$ select report_crash('TypeError', '/stay/[id]', '1.0.0', 'ios', E'openStay main.jsbundle:1:2345\n? main.jsbundle:1:99') $$, 'signed out, a crash is taken');
select report_crash('TypeError', '/(tabs)/(explore)', '1.0.0', 'ios', E'openStay main.jsbundle:1:2345\n? main.jsbundle:1:99');
select throws_ok(format('select report_crash(%L, %L, %L, %L, %L)', k, s, v, p, t), 'invalid_report', 'refused: ' || why)
  from (values ('Type Error 1', '/', '1.0.0', 'ios', '', 'a message as the kind'), ('E', '/stay/8d1f', '1.0.0', 'ios', '', 'a real id in the screen'),
               ('E', '/', 'x', 'ios', '', 'a version that isn''t one'), ('E', '/', '1.0.0', 'fridge', '', 'an unknown phone'),
               ('E', '/', '1.0.0', 'ios', 'call me on 08031234567', 'words in the stack'), ('E', '/', '1.0.0', 'ios', '08031234567 a:1:1', 'a phone number as a name'), ('E', '/', '1.0.0', 'ios', repeat('a b.js:1:1' || chr(10), 13), 'a long stack')) x(k, s, v, p, t, why);
select throws_ok('select * from app_crashes', '42501', null, 'signed out cannot read them');
select tests.as_admin();
select is((select times from app_crashes where kind = 'TypeError' and app_version = '1.0.0' and stack like 'openStay main.jsbundle:1:2345%'), 2, 'the same crash is one row, counted');
create temp table u as select tests.create_user('crash@test.homely', 'Ada') as id;
grant select on u to authenticated;
select tests.as_user((select id from u));
select throws_ok('select * from app_crashes', '42501', null, 'nor can someone signed in');
select tests.as_admin();
select ok(warn_crashes() >= 1, 'our team is told');
select ok(not warn_operator() ? 'app_crashes', 'apart from warnings about money');
update app_crashes set last_seen = now() - interval '91 days';
select clean_up();
select is((select count(*)::int from app_crashes), 0, 'gone after 90 days');
select report_crash('Known', '/', '1.0.0', 'ios', '');
update rate_limits set hits = 20 where bucket = 'crashes-new';
select report_crash('Later', '/', '1.0.0', 'ios', '');
select report_crash('Known', '/', '1.0.0', 'ios', '');
select is((select string_agg(kind || times, ' ') from app_crashes), 'Known2', 'a flood of new ones is dropped, and known ones still counted');
delete from rate_limits;
insert into app_crashes (fingerprint, kind, screen, app_version, platform, stack, times, first_seen) select n::text, 'X', '/', '1', 'ios', '', 2, now() - interval '2 days' from generate_series(1, 499) n;
select report_crash('Later', '/', '1.0.0', 'ios', '');
select is((select count(*)::int from app_crashes), 500, 'and the table stays small');
select ok(exists (select 1 from app_crashes where kind = 'Later') and exists (select 1 from app_crashes where kind = 'Known'), 'new crashes still get in, in place of an older one, however often that was sent');
select * from finish();
rollback;
