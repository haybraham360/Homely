// cancel-booking (docs/05): shows the refund first (preview), then cancels. The amount always comes
// from the database (cancel_preview / cancel_booking), never from the app.
import { assertEquals } from '../search/assert.ts';
import { type CancelDeps, createHandler } from './handler.ts';

const KEY = 'sb_publishable_test';
const BOOKING = '0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';

function fake(over: Partial<CancelDeps> = {}) {
  const calls: string[] = [];
  const deps: CancelDeps = {
    publishableKeys: [KEY],
    readUser: (token) => Promise.resolve(token === 'good-token' ? 'user-1' : null),
    hitRateLimit: (bucket, windowSeconds, max) => {
      calls.push(`limit:${bucket}:${windowSeconds}:${max}`);
      return Promise.resolve(true);
    },
    bookingStatus: () => Promise.resolve('confirmed'),
    preview: (bookingId, userId) => {
      calls.push(`preview:${bookingId}:${userId}`);
      return Promise.resolve({ refundKobo: 3_300_000, status: 'confirmed' });
    },
    cancel: (bookingId, userId, expected) => {
      calls.push(`cancel:${bookingId}:${userId}:${expected}`);
      return Promise.resolve({ refundKobo: 3_300_000, status: 'cancelled' });
    },
    ...over,
  };
  return { deps, calls };
}

function post(body: unknown = { booking_id: BOOKING, preview: true }, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('http://localhost/functions/v1/cancel-booking', {
    method,
    headers: { apikey: KEY, authorization: 'Bearer good-token', 'content-type': 'application/json', ...headers },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
}

async function code(res: Response) {
  return (await res.json()).error.code;
}

Deno.test('a preview shows the refund and cancels nothing', async () => {
  const { deps, calls } = fake();
  const res = await createHandler(deps)(post());
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { refund_kobo: 3_300_000, status: 'confirmed' });
  assertEquals(calls, ['limit:cancel-booking:user-1:3600:30', `preview:${BOOKING}:user-1`]);
});

Deno.test('an unpaid hold cannot be previewed or cancelled: it may be paid for before the second tap', async () => {
  for (const preview of [true, false]) {
    const { deps, calls } = fake({ bookingStatus: () => Promise.resolve('held') });
    const res = await createHandler(deps)(post({ booking_id: BOOKING, preview, expected_refund_kobo: 0 }));
    assertEquals([res.status, await code(res)], [409, 'cannot_cancel']);
    assertEquals(calls.length, 1);
  }
});

Deno.test('cancelling returns the refund and the cancelled status', async () => {
  const { deps, calls } = fake();
  const res = await createHandler(deps)(post({ booking_id: BOOKING, preview: false, expected_refund_kobo: 3_300_000 }));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { refund_kobo: 3_300_000, status: 'cancelled' });
  assertEquals(calls[1], `cancel:${BOOKING}:user-1:3300000`);
});

Deno.test('preview must be said explicitly, so a cancel never happens by accident', async () => {
  const { deps, calls } = fake();
  const res = await createHandler(deps)(post({ booking_id: BOOKING }));
  assertEquals(res.status, 400);
  assertEquals(calls, []);
});

Deno.test('the person comes from the session, never the body', async () => {
  const { deps, calls } = fake();
  await createHandler(deps)(post({ booking_id: BOOKING, preview: true, user_id: 'someone-else' }));
  assertEquals(calls[1], `preview:${BOOKING}:user-1`);
});

Deno.test('database refusals become clear error codes', async () => {
  const cases: Array<[string, number, string]> = [
    ['cannot_cancel', 409, 'cannot_cancel'],
    ['refund_changed', 409, 'refund_changed'],
    ['booking_not_found', 404, 'booking_not_found'],
    ['account_not_found', 401, 'not_signed_in'],
    ['payment_not_found', 503, 'unavailable'],
    ['anything else', 503, 'unavailable'],
  ];
  for (const [reason, status, expected] of cases) {
    for (const preview of [true, false]) {
      const { deps } = fake({
        preview: () => Promise.resolve({ refusal: reason }),
        cancel: () => Promise.resolve({ refusal: reason }),
      });
      const res = await createHandler(deps)(post({ booking_id: BOOKING, preview, expected_refund_kobo: 3_300_000 }));
      assertEquals([res.status, await code(res)], [status, expected]);
    }
  }
});

Deno.test('a wrong key, no session, a deleted session or a bad body is refused before the database', async () => {
  const wrongKey = fake();
  assertEquals((await createHandler(wrongKey.deps)(post(undefined, { apikey: 'sb_secret_x' }))).status, 401);
  assertEquals(wrongKey.calls, []);
  const noSession = fake();
  const res = await createHandler(noSession.deps)(post(undefined, { authorization: '' }));
  assertEquals(await code(res), 'not_signed_in');
  const badToken = fake();
  assertEquals((await createHandler(badToken.deps)(post(undefined, { authorization: 'Bearer old' }))).status, 401);
  assertEquals(badToken.calls, []);
  const badBody = fake();
  assertEquals((await createHandler(badBody.deps)(post({ booking_id: 'x', preview: true }))).status, 400);
  assertEquals((await createHandler(badBody.deps)(post(undefined, {}, 'GET'))).status, 405);
  assertEquals(badBody.calls, []);
});

Deno.test('too many tries are refused', async () => {
  const { deps } = fake({ hitRateLimit: () => Promise.resolve(false) });
  const res = await createHandler(deps)(post());
  assertEquals([res.status, await code(res)], [429, 'rate_limited']);
});

Deno.test('a database failure answers 503 and logs only its name', async () => {
  const { deps } = fake({ cancel: () => Promise.reject(new Error('host phone +234...')) });
  const logged: string[] = [];
  const original = console.error;
  console.error = (line: string) => logged.push(line);
  try {
    const res = await createHandler(deps)(post({ booking_id: BOOKING, preview: false, expected_refund_kobo: 3_300_000 }));
    assertEquals([res.status, await code(res)], [503, 'unavailable']);
  } finally {
    console.error = original;
  }
  assertEquals(logged, [JSON.stringify({ event: 'cancel_booking_failed' })]);
});

Deno.test('a host cannot cancel from the app: only the guest or an operator can (docs/08)', async () => {
  for (const preview of [true, false]) {
    const { deps, calls } = fake({ bookingStatus: () => Promise.resolve(null) });
    const res = await createHandler(deps)(post({ booking_id: BOOKING, preview, expected_refund_kobo: 3_300_000 }));
    assertEquals([res.status, await code(res)], [404, 'booking_not_found']);
    assertEquals(calls, ['limit:cancel-booking:user-1:3600:30']);
  }
});

Deno.test('a real cancel must say the refund the person was shown, as whole kobo', async () => {
  const { deps, calls } = fake();
  for (const expected_refund_kobo of [undefined, -1, 1.5, '3300000']) {
    assertEquals((await createHandler(deps)(post({ booking_id: BOOKING, preview: false, expected_refund_kobo }))).status, 400);
  }
  assertEquals(calls, []);
});
