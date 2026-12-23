-- refund_rules(): the three refund numbers the stay page shows (docs/08). Phase 5.
-- It hands out only those numbers, never the rest of app_settings.
begin;
select plan(7);

select tests.as_anon();
select is((select row(full_refund_days, partial_refund_days, partial_refund_bps)::text from refund_rules()),
  '(5,2,5000)', 'signed out can read the refund rules');
select throws_ok('select * from app_settings', '42501', null, 'signed out still cannot read app_settings');
select tests.as_admin();

select tests.as_user(tests.create_user('reader-r@test.homely', 'Ada'));
select is((select full_refund_days from refund_rules()), 5, 'signed in can read the refund rules');
select throws_ok('select * from app_settings', '42501', null, 'signed in still cannot read app_settings');
select tests.as_admin();

update app_settings set full_refund_days = 7, partial_refund_days = 3, partial_refund_bps = 2500;
select tests.as_anon();
select is((select row(full_refund_days, partial_refund_days, partial_refund_bps)::text from refund_rules()),
  '(7,3,2500)', 'the rules are read from app_settings, the same row cancel_booking() uses');
select tests.as_admin();

select is((select count(*)::int from refund_rules()), 1, 'exactly one row');
select is((select array_agg(parameter_name::text order by ordinal_position) from information_schema.parameters
            where specific_schema = 'public' and specific_name like 'refund_rules_%' and parameter_mode = 'OUT'),
  array['full_refund_days', 'partial_refund_days', 'partial_refund_bps'], 'only the three refund columns come back');

select * from finish();
rollback;
