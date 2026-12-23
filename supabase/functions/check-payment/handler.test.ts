// check-payment: settles the caller's own unpaid payments by reading them back from Paystack.
// Fake database and Paystack (docs/11). The app's word is never taken for a payment.
import { assertEquals } from '../search/assert.ts';
import type { SettleResult } from '../_shared/settle.ts';
import { type CheckDeps, createHandler } from './handler.ts';

const KEY = 'sb_publishable_test';
const BOOKING = '0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';

function fake(over: Partial<CheckDeps> = {}) {
  const calls: string[] = [];
  const deps: CheckDeps = {
    publishableKeys: [KEY],
    readUser: (token) => Promise.resolve(token === 'good-token' ? 'user-1' : null),
    hitRateLimit: (bucket, windowSeconds, max) => {
      calls.push(`limit:${bucket}:${windowSeconds}:${max}`);
      return Promise.resolve(true);
    },
    unpaidReferences: (bookingId, userId) => {
      calls.push(`find:${bookingId}:${userId}`);
      return Promise.resolve(['homely-2', 'homely-1']);
    },
    settle: (reference) => {
      calls.push(`settle:${reference}`);
      return Promise.resolve('not_paid' as SettleResult);
    },
    ...over,
  };
  return { deps, calls };
}

function post(body: unknown = { booking_id: BOOKING }, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('http://localhost/functions/v1/check-payment', {
    method,
    headers: { apikey: KEY, authorization: 'Bearer good-token', 'content-type': 'application/json', ...headers },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
}

async function code(res: Response) {
  return ((await res.json()) as { error?: { code: string } }).error?.code;
}

Deno.test("reads back each of the person's unpaid payments for the booking", async () => {
  const { deps, calls } = fake();
  const res = await createHandler(deps)(post());
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { checked: 2 });
  assertEquals(calls, [
    'limit:check-payment:user-1:3600:60',
    `find:${BOOKING}:user-1`,
    'settle:homely-2',
    'settle:homely-1',
  ]);
});

Deno.test('stops once a payment confirms the booking', async () => {
  const { deps, calls } = fake({
    settle: (reference) => {
      calls.push(`settle:${reference}`);
      return Promise.resolve('confirmed' as SettleResult);
    },
  });
  await createHandler(deps)(post());
  assertEquals(calls.filter((c) => c.startsWith('settle:')), ['settle:homely-2']);
});

Deno.test('the person comes from the session, and someone else\'s booking is not found', async () => {
  const { deps, calls } = fake({ unpaidReferences: () => Promise.resolve(null) });
  const res = await createHandler(deps)(post({ booking_id: BOOKING, user_id: 'someone-else' }));
  assertEquals([res.status, await code(res)], [404, 'booking_not_found']);
  assertEquals(calls.some((c) => c.startsWith('settle:')), false);
});

Deno.test('nothing to check is fine', async () => {
  const { deps } = fake({ unpaidReferences: () => Promise.resolve([]) });
  const res = await createHandler(deps)(post());
  assertEquals(await res.json(), { checked: 0 });
});

Deno.test('only POST with a publishable key and a sign-in', async () => {
  const { deps, calls } = fake();
  const handler = createHandler(deps);
  assertEquals((await handler(post(undefined, {}, 'GET'))).status, 405);
  assertEquals((await handler(post(undefined, { apikey: 'wrong' }))).status, 401);
  const res = await handler(post(undefined, { authorization: 'Bearer stolen' }));
  assertEquals([res.status, await code(res)], [401, 'not_signed_in']);
  assertEquals(calls, []);
});

Deno.test('a request without a booking id is refused', async () => {
  for (const body of [{}, { booking_id: 'abc' }, { booking_id: 5 }]) {
    const { deps, calls } = fake();
    const res = await createHandler(deps)(post(body));
    assertEquals([res.status, await code(res)], [400, 'invalid_request']);
    assertEquals(calls, []);
  }
});

Deno.test('too many checks in an hour are refused before Paystack is called', async () => {
  const { deps, calls } = fake({ hitRateLimit: () => Promise.resolve(false) });
  const res = await createHandler(deps)(post());
  assertEquals([res.status, await code(res)], [429, 'rate_limited']);
  assertEquals(calls, []);
});

Deno.test('if Paystack or the database fails, the app is told to keep waiting', async () => {
  const { deps } = fake({ settle: () => Promise.reject(new Error('paystack_unavailable')) });
  const res = await createHandler(deps)(post());
  assertEquals([res.status, await code(res)], [503, 'unavailable']);
});
