-- Phase 0 smoke test: the local database runs and pgTAP works.
-- Phase 1 adds the real tests from docs/11, "Database".
begin;
select plan(2);
select ok(version() like 'PostgreSQL 17%', 'local database is Postgres 17');
select has_schema('public', 'public schema exists');
select * from finish();
rollback;
