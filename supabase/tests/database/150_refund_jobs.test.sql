-- The job functions (docs/05 jobs, docs/08 Refunds): claiming refunds to send, recording what
-- Paystack says, finding payments to check again, cleaning up, and the schedule itself.
begin;
select plan(44);

create temp table t as
select tests.create_user('host-rj@test.homely', 'Host') as host,
       tests.create_user('guest-rj@test.homely', 'Ada') as guest;
alter table t add column listing uuid;
update t set listing = tests.create_listing(host);
grant select on t to anon, authenticated;

-- Three cancelled bookings, each with a full refund waiting to be sent.
create temp table b (n int primary key, id uuid, refund uuid, ref text);
insert into b (n, id) select d, tests.confirmed_booking((select listing from t), (select guest from t),
                                                tests.today() + 10 + d * 2, tests.today() + 11 + d * 2)
  from generate_series(1, 3) d;
select cancel_booking(id, (select guest from t)) from b;
update b set refund = r.id, ref = p.reference
  from refunds r join payments p on p.id = r.payment_id where p.booking_id = b.id;
grant select on b to anon, authenticated;

-- ───────────── Who may call them ─────────────
select tests.as_user((select guest from t));
select throws_ok($$ select * from claim_refunds(10) $$, '42501', null, 'a signed-in person cannot claim refunds');
select throws_ok($$ select set_refund_status((select refund from b where n = 1), 'processed') $$, '42501', null,
  'a signed-in person cannot change a refund');
select throws_ok($$ select * from payments_to_reconcile(10) $$, '42501', null,
  'a signed-in person cannot list payments to check');
select throws_ok($$ select clean_up() $$, '42501', null, 'a signed-in person cannot run the clean-up');
select tests.as_anon();
select throws_ok($$ select * from claim_refunds(10) $$, '42501', null, 'signed out cannot claim refunds');
select throws_ok($$ select find_refund('1', 'x') $$, '42501', null, 'signed out cannot look up refunds');
select tests.as_admin();
select ok(has_function_privilege('service_role', 'claim_refunds(integer)', 'execute')
      and has_function_privilege('service_role', 'refund_sent(uuid, text)', 'execute')
      and has_function_privilege('service_role', 'set_refund_status(uuid, refund_status, text)', 'execute')
      and has_function_privilege('service_role', 'find_refund(text, text)', 'execute')
      and has_function_privilege('service_role', 'payments_to_reconcile(integer)', 'execute')
      and has_function_privilege('service_role', 'clean_up()', 'execute'),
  'the jobs function (secret key) can call every job function');
select ok(not has_function_privilege('authenticated', 'refund_sent(uuid, text)', 'execute')
      and not has_function_privilege('authenticated', 'find_refund(text, text)', 'execute')
      and not has_function_privilege('anon', 'set_refund_status(uuid, refund_status, text)', 'execute'),
  'nobody in the app can call the others either');

-- ───────────── Claiming ─────────────
create temp table c1 as select * from claim_refunds(2);
select is((select count(*)::int from c1), 2, 'claims no more than asked for');
select is((select string_agg(distinct mode, ',') from c1), 'send', 'new refunds are claimed to be sent');
select is((select count(*)::int from refunds where status = 'processing'), 2, 'claimed refunds are marked processing');
select is((select amount_kobo from c1 limit 1), 6600000::bigint, 'the claim carries the amount to refund');
select is((select count(*)::int from c1 join payments p on p.reference = c1.transaction_reference), 2,
  'and the payment reference Paystack knows the transaction by');
create temp table c2 as select * from claim_refunds(10);
select is((select count(*)::int from c2), 1, 'claiming again gets only the one left, never one already claimed');
select is((select count(*)::int from claim_refunds(10)), 0, 'nothing left to claim');

-- A send whose answer never came: after 15 minutes it is claimed again, to be looked up first.
update refunds set claimed_at = now() - interval '16 minutes' where id = (select refund from b where n = 1);
create temp table c3 as select * from claim_refunds(10);
select is((select mode from c3), 'find', 'a send with no answer is claimed again to look it up, not resend it');
select is((select refund_id from c3), (select refund from b where n = 1), 'it is the right refund');
select is((select attempts from refunds where id = (select refund from b where n = 1)), 2, 'attempts are counted');

-- Sent: Paystack's refund id is kept, and it waits for Paystack's message.
select refund_sent((select refund from b where n = 1), '9001');
select is((select provider_id from refunds where id = (select refund from b where n = 1)), '9001',
  'Paystack''s refund id is saved');
update refunds set claimed_at = now() - interval '1 hour' where id = (select refund from b where n = 1);
select is((select count(*)::int from claim_refunds(10)), 0, 'a sent refund is not sent again');
update refunds set claimed_at = now() - interval '7 hours' where id = (select refund from b where n = 1);
create temp table c4 as select * from claim_refunds(10);
select is((select mode from c4), 'check', 'after 6 hours with no news, a sent refund is checked with Paystack');
select is((select provider_id from c4), '9001', 'the check uses Paystack''s refund id');

-- ───────────── Recording what Paystack says ─────────────
select is(set_refund_status((select refund from b where n = 1), 'processed'), 'updated', 'processed is recorded');
select is((select status::text from refunds where id = (select refund from b where n = 1)), 'processed', 'and saved');
select is(set_refund_status((select refund from b where n = 1), 'failed'), 'unchanged',
  'a processed refund never goes back, even if messages arrive out of order');
select is(set_refund_status((select refund from b where n = 1), 'processing'), 'unchanged',
  'nor back to processing');
select is((select count(*)::int from claim_refunds(10)), 0, 'a processed refund is never claimed again');
select is(set_refund_status((select refund from b where n = 2), 'needs_attention', '9002'), 'updated',
  'needs attention is recorded, with Paystack''s id');
select is((select provider_id from refunds where id = (select refund from b where n = 2)), '9002', 'the id is kept');
select is(set_refund_status((select refund from b where n = 2), 'processed'), 'updated',
  'a refund that needed attention can still finish');
select is(set_refund_status((select refund from b where n = 3), 'failed'), 'updated', 'failed is recorded');
select is(set_refund_status(gen_random_uuid(), 'processed'), 'unknown', 'an unknown refund is reported as unknown');

-- ───────────── Finding a refund from Paystack's message ─────────────
select is(find_refund('9002', null), (select refund from b where n = 2), 'found by Paystack''s refund id');
update refunds set status = 'processing', provider_id = null where id = (select refund from b where n = 3);
select is(find_refund(null, (select ref from b where n = 3)), (select refund from b where n = 3),
  'found by the payment reference when it is the only refund still open for that payment');
select is(find_refund('777', 'homely-nothing'), null, 'nothing found for a refund we never made');
select is(find_refund(null, (select ref from b where n = 1)), null,
  'a finished refund is not matched by payment reference again');

-- ───────────── Payments to check again ─────────────
create temp table p as select (select id from create_booking((select guest from t), (select listing from t),
                                                             tests.today() + 40, tests.today() + 41, 1)) as hold;
insert into payments (booking_id, reference, amount_kobo, status, created_at) values
  ((select hold from p), 'homely-rc-old-enough', 1, 'initialized', now() - interval '11 minutes'),
  ((select hold from p), 'homely-rc-too-new', 1, 'initialized', now() - interval '5 minutes'),
  ((select hold from p), 'homely-rc-too-old', 1, 'initialized', now() - interval '4 days'),
  ((select hold from p), 'homely-rc-failed', 1, 'failed', now() - interval '1 hour');
select is(array(select r from payments_to_reconcile(50) r where r like 'homely-rc-%'),
  array['homely-rc-old-enough'], 'only unpaid payments between 10 minutes and 3 days old are checked again');

-- ───────────── Clean-up ─────────────
insert into search_logs (query, created_at) values ('old', now() - interval '91 days'), ('recent', now() - interval '89 days');
insert into rate_limits (bucket, window_start) values ('test:old', now() - interval '2 days'), ('test:new', now());
insert into push_tokens (token, user_id, updated_at) values
  ('test-old', (select guest from t), now() - interval '91 days'), ('test-new', (select guest from t), now());
select ok((clean_up() ->> 'search_logs')::int >= 1, 'clean-up reports what it deleted');
select is((select array_agg(query order by query) from search_logs where query in ('old', 'recent')), array['recent'],
  'search logs over 90 days are deleted');
select is((select array_agg(bucket) from rate_limits where bucket like 'test:%'), array['test:new'],
  'rate limit counts over a day old are deleted');
select is((select array_agg(token) from push_tokens where token like 'test-%'), array['test-new'],
  'push tokens not refreshed for 90 days are deleted');

-- ───────────── The schedule ─────────────
select is((select schedule from cron.job where jobname = 'expire-holds'), '* * * * *',
  'expired holds are freed every minute');
select is((select schedule from cron.job where jobname = 'complete-stays'), '0 11 * * *',
  'stays are completed daily at 12:00 Lagos time (11:00 UTC)');
select is((select array_agg(jobname order by jobname) from cron.job
            where jobname in ('reconcile-payments', 'send-refunds', 'clean-up') and schedule like '%'),
  array['clean-up', 'reconcile-payments', 'send-refunds'], 'the other jobs are scheduled too');

select * from finish();
rollback;
