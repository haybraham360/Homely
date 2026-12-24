// jobs (docs/05): the scheduler calls it with { job } and a named secret key.
// Fakes for the database and Paystack (docs/11).
import { assertEquals } from '../search/assert.ts';
import type { SettleResult } from '../_shared/settle.ts';
import { createHandler, type JobsDeps, reconcilePayments, replayRefundEvents } from './handler.ts';

const SECRET = 'jobs-secret-for-tests-0123456789';

function fake(over: Partial<JobsDeps> = {}) {
  const calls: string[] = [];
  const job = (name: string) => () => {
    calls.push(name);
    return Promise.resolve({ ran: name });
  };
  const deps: JobsDeps = {
    secret: () => SECRET,
    jobs: {
      'expire-holds': job('expire-holds'),
      'reconcile-payments': job('reconcile-payments'),
      'send-refunds': job('send-refunds'),
      'send-notifications': job('send-notifications'),
      'complete-stays': job('complete-stays'),
      'clean-up': job('clean-up'),
    },
    ...over,
  };
  return { deps, calls };
}

function post(body: unknown, key: string | null = SECRET, method = 'POST') {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key !== null) headers['x-jobs-key'] = key;
  return new Request('http://localhost/functions/v1/jobs', {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
}

Deno.test('each named job runs when the key is right', async () => {
  for (const name of ['expire-holds', 'reconcile-payments', 'send-refunds', 'complete-stays', 'clean-up']) {
    const { deps, calls } = fake();
    const res = await createHandler(deps)(post({ job: name }));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { job: name, result: { ran: name } });
    assertEquals(calls, [name]);
  }
});

Deno.test('a missing or wrong key runs nothing', async () => {
  for (const key of [null, '', 'wrong', SECRET + 'x', SECRET.slice(0, -1)]) {
    const { deps, calls } = fake();
    assertEquals((await createHandler(deps)(post({ job: 'send-refunds' }, key))).status, 401);
    assertEquals(calls, []);
  }
});

Deno.test('with no key set up, or one too short to be safe, every call is refused', async () => {
  for (const secret of [null, 'short']) {
    const { deps, calls } = fake({ secret: () => secret });
    assertEquals((await createHandler(deps)(post({ job: 'send-refunds' }, secret ?? ''))).status, 401);
    assertEquals(calls, []);
  }
});

Deno.test('an unknown job, a bad body or a GET is refused', async () => {
  const { deps, calls } = fake();
  const handler = createHandler(deps);
  assertEquals((await handler(post({ job: 'drop-tables' }))).status, 400);
  assertEquals((await handler(post('nonsense'))).status, 400);
  assertEquals((await handler(post({}, SECRET, 'GET'))).status, 405);
  assertEquals(calls, []);
});

Deno.test('a job that fails answers 500 and logs only its name', async () => {
  const { deps } = fake();
  deps.jobs['send-refunds'] = () => Promise.reject(new Error('db down: secret details'));
  const logged: string[] = [];
  const original = console.error;
  console.error = (line: string) => logged.push(line);
  try {
    assertEquals((await createHandler(deps)(post({ job: 'send-refunds' }))).status, 500);
  } finally {
    console.error = original;
  }
  assertEquals(logged, [JSON.stringify({ event: 'job_failed', job: 'send-refunds' })]);
});

// ───────────── reconcile-payments ─────────────

Deno.test('reconcile settles each unpaid payment the database lists, in the same way as the webhook', async () => {
  const seen: string[] = [];
  const results: Record<string, SettleResult> = { 'homely-1': 'confirmed', 'homely-2': 'not_paid', 'homely-3': 'failed' };
  const out = await reconcilePayments({
    references: (limit) => {
      seen.push(`list:${limit}`);
      return Promise.resolve(['homely-1', 'homely-2', 'homely-3']);
    },
    settle: (ref) => {
      seen.push(`settle:${ref}`);
      return Promise.resolve(results[ref]);
    },
  });
  assertEquals(seen, ['list:25', 'settle:homely-1', 'settle:homely-2', 'settle:homely-3']);
  assertEquals(out, { checked: 3, confirmed: 1, errors: 0 });
});

Deno.test('one payment Paystack cannot answer for does not stop the rest', async () => {
  const out = await reconcilePayments({
    references: () => Promise.resolve(['homely-1', 'homely-2']),
    settle: (ref) => (ref === 'homely-1' ? Promise.reject(new Error('down')) : Promise.resolve('confirmed')),
  });
  assertEquals(out, { checked: 2, confirmed: 1, errors: 1 });
});

// ───────────── refund messages that came before we could match them ─────────────

Deno.test('saved, unfinished refund messages are tried again, and one failing does not stop the rest', async () => {
  const seen: string[] = [];
  const out = await replayRefundEvents({
    pending: () => Promise.resolve([
      { sha256: 'a', event: 'refund.processed', payload: { event: 'refund.processed', data: { id: 1 } } },
      { sha256: 'b', event: 'refund.processed', payload: { event: 'refund.processed', data: { id: 2 } } },
      { sha256: 'd', event: 'refund.processed', payload: { data: { id: 4 } } },
      { sha256: 'c', event: 'refund.failed', payload: { event: 'refund.failed' } },
    ]),
    refundEvent: (data) => {
      seen.push(`apply:${data.id}`);
      if (data.id === 4) return Promise.reject(new Error('down'));
      return Promise.resolve(data.id === 2 ? 'unknown' : 'updated');
    },
    markProcessed: (sha) => {
      seen.push(`done:${sha}`);
      return Promise.resolve();
    },
  });
  assertEquals(seen, ['apply:1', 'done:a', 'apply:2', 'apply:4', 'apply:undefined', 'done:c']);
  assertEquals(out, { replayed: 4, matched: 2, errors: 1 });
});
