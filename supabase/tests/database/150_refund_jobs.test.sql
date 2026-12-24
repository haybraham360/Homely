-- The job functions (docs/05 jobs, docs/08 Refunds): claiming refunds to send, recording what
-- Paystack says, finding payments to check again, cleaning up, and the schedule itself.
begin;
select plan(88);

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
select throws_ok($$ select * from open_refund('1', 'x') $$, '42501', null, 'signed out cannot look up refunds');
select tests.as_admin();
select ok(has_function_privilege('service_role', 'claim_refunds(integer)', 'execute')
      and has_function_privilege('service_role', 'refund_sent(uuid, text)', 'execute')
      and has_function_privilege('service_role', 'set_refund_status(uuid, refund_status, text)', 'execute')
      and has_function_privilege('service_role', 'open_refund(text, text)', 'execute')
      and has_function_privilege('service_role', 'payments_to_reconcile(integer)', 'execute')
      and has_function_privilege('service_role', 'clean_up()', 'execute'),
  'the jobs function (secret key) can call every job function');
select ok(not has_function_privilege('authenticated', 'refund_sent(uuid, text)', 'execute')
      and not has_function_privilege('authenticated', 'open_refund(text, text)', 'execute')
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
update refunds set status = 'needs_attention' where id = (select refund from b where n = 2);
select is((select refund_id from open_refund('9002', null)), (select refund from b where n = 2), 'found by Paystack''s refund id');
select is((select provider_id from open_refund(null, (select ref from b where n = 2))), '9002',
  'found by the payment reference alone, with the id to read it back by');
update refunds set status = 'processing', provider_id = null, attempts = 1 where id = (select refund from b where n = 3);
select is((select refund_id || ' ' || coalesce(provider_id, 'no id yet') from open_refund(null, (select ref from b where n = 3))),
  (select refund from b where n = 3) || ' no id yet', 'one whose sending is still unknown is found, with no id yet');
select is((select count(*)::int from open_refund('777', 'homely-nothing')), 0, 'nothing found for a refund we never made');
select is((select count(*)::int from open_refund(null, (select ref from b where n = 1))), 0, 'a finished refund is not found');
update refunds set status = 'requested', attempts = 0 where id = (select refund from b where n = 3);
select is((select count(*)::int from open_refund(null, (select ref from b where n = 3))), 0,
  'nor one not yet sent: a refund made by hand cannot touch it');
update refunds set status = 'processing', provider_id = '9003' where id = (select refund from b where n = 3);
select is(set_refund_status((select refund from b where n = 3), 'failed', '9555'), 'mismatch',
  'a message about a different Paystack refund is reported');
select is((select status || ' ' || provider_id from refunds where id = (select refund from b where n = 3)), 'processing 9003',
  'and changes nothing');

-- A refund whose answer keeps getting lost goes to an operator, not round forever.
update refunds set provider_id = null, attempts = 8, claimed_at = null, created_at = now() - interval '3 hours'
 where id = (select refund from b where n = 3);
create temp table c5 as select * from claim_refunds(10);
select is((select mode from c5), 'stuck', 'after 8 lost answers the refund is handed to an operator');
select is((select created_at from c5), now() - interval '3 hours', 'the claim says when the refund was made, to look back that far');
select is((select status::text from refunds where id = (select refund from b where n = 3)), 'needs_attention', 'it needs attention');
select is((select count(*)::int from claim_refunds(10)), 0, 'and is not claimed again');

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

select is((select count(*)::int from payments_to_reconcile(50) r where r like 'homely-rc-%'), 0,
  'a payment just checked is not checked again straight away');
update payments set created_at = now() - interval '5 hours', checked_at = now() - interval '10 minutes'
 where reference = 'homely-rc-old-enough';
select is((select count(*)::int from payments_to_reconcile(50) r where r like 'homely-rc-%'), 0,
  'after the first hour an unpaid payment is checked every 15 minutes, not every 5');
update payments set checked_at = now() - interval '15 minutes' where reference = 'homely-rc-old-enough';
select is((select count(*)::int from payments_to_reconcile(50) r where r like 'homely-rc-%'), 1, 'and it is, all through the first day');
update payments set created_at = now() - interval '30 hours', checked_at = now() - interval '15 minutes'
 where reference = 'homely-rc-old-enough';
select is((select count(*)::int from payments_to_reconcile(50) r where r like 'homely-rc-%'), 0, 'after that it is checked hourly');
update payments set checked_at = now() - interval '61 minutes' where reference = 'homely-rc-old-enough';
insert into payments (booking_id, reference, amount_kobo, created_at)
  values ((select hold from p), 'homely-rc-never', 1, now() - interval '2 days');
select is(array(select r from payments_to_reconcile(1) r), array['homely-rc-never'],
  'one never checked goes first, so newer payments cannot hide it');

-- ───────────── Clean-up ─────────────
insert into cron.job_run_details (jobid, runid, start_time) values
  (0, -1, now() - interval '8 days'), (0, -2, now() - interval '6 days');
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

select is((select array_agg(runid) from cron.job_run_details where runid < 0), array[-2]::bigint[],
  'the scheduler''s own history over 7 days old is deleted');

-- ───────────── Calling the jobs function ─────────────
select ok(not has_function_privilege(r, 'call_jobs_function(text)', 'execute'), r || ' cannot call call_jobs_function')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not has_function_privilege('anon', f, 'execute'), 'signed out cannot call ' || f)
  from unnest(array['refund_sent(uuid, text)', 'payments_to_reconcile(integer)', 'clean_up()']) f;
delete from vault.secrets where name in ('jobs_url', 'jobs_secret');
create temp table queued as select count(*) as n from net.http_request_queue;
select call_jobs_function('send-refunds');
select is((select count(*) from net.http_request_queue), (select n from queued), 'with no address and key stored, nothing is called');
select vault.create_secret('http://jobs.invalid/jobs', 'jobs_url');
select vault.create_secret('test-key', 'jobs_secret');
select call_jobs_function('send-refunds');
select is((select count(*) from net.http_request_queue where url = 'http://jobs.invalid/jobs'
             and headers ->> 'x-jobs-key' = 'test-key' and convert_from(body, 'utf8')::jsonb = '{"job": "send-refunds"}'), 1::bigint,
  'with both stored, the job is called once with its key');

-- ───────────── Warnings for an operator ─────────────
update refunds set status = 'requested', attempts = 0, provider_id = null, created_at = now() - interval '31 minutes'
 where id = (select refund from b where n = 1);
update refunds set status = 'needs_attention', provider_id = '9002', claimed_at = now() - interval '2 hours'
 where id = (select refund from b where n = 2);
select ok((warn_operator() ->> 'refunds_not_sent')::int >= 1 and (warn_operator() ->> 'refunds_needing_attention')::int >= 1,
  'refunds not sent for 30 minutes, or needing attention, are warned about');
select ok(not has_function_privilege('authenticated', 'warn_operator()', 'execute')
      and not has_function_privilege('anon', 'warn_operator()', 'execute'), 'the app cannot call it');
select is((select schedule from cron.job where jobname = 'warn-operator'), '*/15 * * * *', 'it runs every 15 minutes, inside the database');
insert into payment_events (body_sha256, event, payload, created_at) values
  ('stuck-1', 'charge.success', '{"data": {"reference": "nobody-knows"}}', now() - interval '31 minutes'),
  ('stuck-2', 'charge.success', '{"data": {"reference": "nobody-knows"}}', now() - interval '31 minutes'),
  ('fresh-1', 'charge.success', '{"data": {"reference": "just-now"}}', now() - interval '5 minutes');
select is(warn_operator() ->> 'payments_stuck', '1', 'money Paystack has and we have no paid record of is warned about, once');
select throws_ok($$ select settle_payment_by_hand('nobody-knows', ' ') $$, 'note_missing', 'sorting it out needs a note');
select settle_payment_by_hand('nobody-knows', 'refunded in Paystack');
select is(warn_operator() ->> 'payments_stuck', '0', 'and then the warning stops');
insert into payment_events (body_sha256, event, payload, created_at) values ('stuck-3', 'charge.success', '{"data": {}}', now() - interval '31 minutes');
select settle_payment_by_hand('stuck-3', 'not ours');
select is(warn_operator() ->> 'payments_stuck', '0', 'a message with no reference can be settled too');
select throws_ok($$ select settle_payment_by_hand('no-such-payment', 'x') $$, 'payment_not_found', 'an unknown one is refused');
update payments set checked_at = now() - interval '3 hours', created_at = now() - interval '4 hours' where reference = 'homely-rc-never';
select ok((warn_operator() ->> 'payments_not_checked')::int >= 1, 'payments nobody has checked are warned about');
update payments set checked_at = now() where reference = 'homely-rc-never';
select ok((warn_operator() ->> 'payments_not_checked')::int >= 1, 'asking Paystack without an answer is not a check');
create temp table waiting as select (warn_operator() ->> 'payments_not_checked')::int as n;
update payments set checked_at = null where reference = 'homely-rc-never';
select throws_ok($$ select settle_payment_by_hand('homely-rc-never', 'x') $$, 'payment_not_reported', 'one Paystack never told us about needs to be said out loud');
select settle_payment_by_hand('homely-rc-never', 'refunded in Paystack', true);
select is((warn_operator() ->> 'payments_not_checked')::int, (select n - 1 from waiting), 'one settled by hand is not waited for');
select ok(not exists (select 1 from payments_to_reconcile(100) r where r = 'homely-rc-never'), 'nor read back again');
select is((select confirm_payment(reference, amount_kobo, 'NGN', '1', 'card') from payments where reference = 'homely-rc-never'),
  'settled_by_hand', 'and can never become a booking as well');
select is((select count(*)::int from refunds r join payments p on p.id = r.payment_id where p.reference = 'homely-rc-never'), 0, 'nor be refunded twice');
select throws_ok(format('select settle_payment_by_hand(%L, %L)', (select reference from payments where status = 'succeeded' limit 1), 'x'),
  'payment_already_recorded', 'one that is already a booking or refund of ours is refused');
select is(warn_operator() ->> 'jobs_not_set_up', '0', 'the jobs'' address and key are stored');
delete from vault.secrets where name = 'jobs_secret';
select is(warn_operator() ->> 'jobs_not_set_up', '1', 'and one missing is warned about');

-- ───────────── Refunds that need attention are looked at daily ─────────────
update refunds set status = 'processed' where id <> (select refund from b where n = 2) and status = 'requested';
select is((select count(*)::int from claim_refunds(10)), 0, 'not again within a day');
update refunds set claimed_at = now() - interval '25 hours' where id = (select refund from b where n = 2);
select is((select mode from claim_refunds(10)), 'check', 'after a day it is read back from Paystack');
update refunds set claimed_at = now() - interval '25 hours', provider_id = null where id = (select refund from b where n = 2);
select is((select mode from claim_refunds(10)), 'look', 'with no Paystack id it is only looked for, never sent');
select is((select status::text from refunds where id = (select refund from b where n = 2)), 'needs_attention', 'and still needs attention');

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
