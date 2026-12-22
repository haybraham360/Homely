-- Runs last. Removes the test helpers and pgTAP so they never linger in the database,
-- where `supabase db diff` could copy them into a migration.
begin;
select plan(1);
select pass('removing test helpers');
select * from finish();
commit;

drop schema if exists tests cascade;
drop extension if exists pgtap;
