// create-booking: who may call it, what it refuses, and what it hands back (docs/05, docs/08).
// Fake database and Paystack: the automatic checks never call the real Paystack (docs/11).
import { assertEquals } from '../search/assert.ts';
import { BookingRefusal, type CreateBookingDeps, createHandler } from './handler.ts';

const KEY = 'sb_publishable_test';
const LISTING = '7d1c1a52-3a0b-4a53-9f3e-1d3f7a2b9c10';
const BOOKING = '0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';
const HOLD_ENDS = '2026-12-23T10:15:00+00:00';

function fake(over: Partial<CreateBookingDeps> = {}) {
  const calls: string[] = [];
  const deps: CreateBookingDeps = {
    publishableKeys: [KEY],
    readUser: (token) => Promise.resolve(token === 'good-token' ? { id: 'user-1', email: 'ada@test.homely' } : null),
    hitRateLimit: (bucket, windowSeconds, max) => {
      calls.push(`limit:${bucket}:${windowSeconds}:${max}`);
      return Promise.resolve(true);
    },
    paymentsReady: () => true,
    createBooking: (userId, input) => {
      calls.push(`hold:${userId}:${input.listing_id}:${input.check_in}:${input.check_out}:${input.guests}`);
      return Promise.resolve({ id: BOOKING, hold_expires_at: HOLD_ENDS, total_kobo: 4_500_000 });
    },
    startPayment: (bookingId, userId, reference) => {
      calls.push(`payment:${bookingId}:${userId}:${reference}`);
      return Promise.resolve(4_500_000);
    },
    initialize: (input) => {
      calls.push(`paystack:${input.email}:${input.amountKobo}:${input.reference}:${input.callbackUrl}:${input.bookingId}`);
      return Promise.resolve({ authorizationUrl: 'https://checkout.paystack.com/abc' });
    },
    newReference: () => 'homely-r1',
    callbackUrl: (bookingId, web) =>
      `https://fn.test/payment-return?booking_id=${bookingId}${web ? '&from=web' : ''}`,
    ...over,
  };
  return { deps, calls };
}

const BODY = {
  listing_id: LISTING,
  check_in: '2027-01-10',
  check_out: '2027-01-12',
  guests: 2,
  expected_total_kobo: 4_500_000,
};

function post(body: unknown = BODY, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('http://localhost/functions/v1/create-booking', {
    method,
    headers: { apikey: KEY, authorization: 'Bearer good-token', 'content-type': 'application/json', ...headers },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

type Reply = { error?: { code: string; total_kobo?: number }; [k: string]: unknown };
async function read(res: Response): Promise<Reply> {
  return (await res.json()) as Reply;
}

Deno.test('holds the dates, records the payment, starts Paystack and hands back the page to pay on', async () => {
  const { deps, calls } = fake();
  const res = await createHandler(deps)(post());
  assertEquals(res.status, 200);
  assertEquals(await read(res), {
    booking_id: BOOKING,
    hold_expires_at: HOLD_ENDS,
    total_kobo: 4_500_000,
    authorization_url: 'https://checkout.paystack.com/abc',
  });
  assertEquals(calls, [
    'limit:create-booking:user-1:3600:10',
    `hold:user-1:${LISTING}:2027-01-10:2027-01-12:2`,
    `payment:${BOOKING}:user-1:homely-r1`,
    `paystack:ada@test.homely:4500000:homely-r1:https://fn.test/payment-return?booking_id=${BOOKING}:${BOOKING}`,
  ]);
});

Deno.test('the amount charged is the one the database recorded, never the one the app sent', async () => {
  const { deps, calls } = fake({ startPayment: () => Promise.resolve(4_500_000) });
  await createHandler(deps)(post({ ...BODY }));
  assertEquals(calls.at(-1)?.split(':')[2], '4500000');
});

Deno.test('a different total returns price_changed with the new total, keeps the hold and charges nothing', async () => {
  const { deps, calls } = fake();
  const res = await createHandler(deps)(post({ ...BODY, expected_total_kobo: 4_000_000 }));
  assertEquals(res.status, 409);
  const body = await read(res);
  assertEquals(body.error, { code: 'price_changed', total_kobo: 4_500_000 });
  assertEquals(calls.some((c) => c.startsWith('payment:') || c.startsWith('paystack:')), false);
});

Deno.test('only POST with a publishable key and a sign-in is accepted', async () => {
  const { deps, calls } = fake();
  const handler = createHandler(deps);
  assertEquals((await handler(post(BODY, {}, 'GET'))).status, 405);
  assertEquals((await read(await handler(post(BODY, { apikey: 'wrong' })))).error?.code, 'invalid_request');
  const noToken = await handler(post(BODY, { authorization: '' }));
  assertEquals([noToken.status, (await read(noToken)).error?.code], [401, 'not_signed_in']);
  const badToken = await handler(post(BODY, { authorization: 'Bearer stolen' }));
  assertEquals([badToken.status, (await read(badToken)).error?.code], [401, 'not_signed_in']);
  assertEquals(calls, []);
});

Deno.test('the person is taken from the session, never from the request body', async () => {
  const { deps, calls } = fake();
  await createHandler(deps)(post({ ...BODY, guest_id: 'someone-else', user_id: 'someone-else' }));
  assertEquals(calls[1].split(':')[1], 'user-1');
});

Deno.test('a request that is not well formed is refused before anything is held', async () => {
  const bad = [
    'not json',
    {},
    { ...BODY, listing_id: 'abc' },
    { ...BODY, check_in: '10/01/2027' },
    { ...BODY, check_in: '2027-02-30' },
    { ...BODY, check_out: '2027-1-12' },
    { ...BODY, guests: 0 },
    { ...BODY, guests: 2.5 },
    { ...BODY, guests: '2' },
    { ...BODY, expected_total_kobo: 4500.5 },
    { ...BODY, expected_total_kobo: -1 },
    { ...BODY, expected_total_kobo: '4500000' },
  ];
  for (const body of bad) {
    const { deps, calls } = fake();
    const res = await createHandler(deps)(post(body));
    assertEquals([res.status, (await read(res)).error?.code], [400, 'invalid_request']);
    assertEquals(calls, []);
  }
});

Deno.test('more than 10 attempts an hour are refused before anything is held', async () => {
  const { deps, calls } = fake({ hitRateLimit: () => Promise.resolve(false) });
  const res = await createHandler(deps)(post());
  assertEquals([res.status, (await read(res)).error?.code], [429, 'rate_limited']);
  assertEquals(calls, []);
});

Deno.test('each refusal from holding the dates is passed on with its own code', async () => {
  const codes = [
    'dates_unavailable', 'invalid_dates', 'invalid_nights', 'too_many_guests', 'own_listing',
    'listing_unavailable', 'bookings_paused',
  ];
  for (const code of codes) {
    const { deps, calls } = fake({ createBooking: () => Promise.reject(new BookingRefusal(code)) });
    const res = await createHandler(deps)(post());
    assertEquals([res.status, (await read(res)).error?.code], [409, code]);
    assertEquals(calls.some((c) => c.startsWith('paystack:')), false);
  }
});

Deno.test('a deleted account is treated as signed out', async () => {
  for (const step of ['createBooking', 'startPayment'] as const) {
    const { deps } = fake({ [step]: () => Promise.reject(new BookingRefusal('account_not_found')) });
    const res = await createHandler(deps)(post());
    assertEquals([res.status, (await read(res)).error?.code], [401, 'not_signed_in']);
  }
});

Deno.test('if the hold is gone before the payment is recorded, nothing is charged', async () => {
  for (const code of ['hold_ended', 'booking_not_found']) {
    const { deps, calls } = fake({ startPayment: () => Promise.reject(new BookingRefusal(code)) });
    const res = await createHandler(deps)(post());
    assertEquals([res.status, (await read(res)).error?.code], [503, 'payment_unavailable']);
    assertEquals(calls.some((c) => c.startsWith('paystack:')), false);
  }
});

Deno.test('if Paystack cannot start the payment, the guest is told payment is unavailable', async () => {
  const { deps } = fake({ initialize: () => Promise.reject(new Error('paystack_unavailable')) });
  const res = await createHandler(deps)(post());
  assertEquals([res.status, (await read(res)).error?.code], [503, 'payment_unavailable']);
});

Deno.test('an account with no email holds nothing, since Paystack needs one', async () => {
  const { deps, calls } = fake({ readUser: () => Promise.resolve({ id: 'user-1', email: null }) });
  const res = await createHandler(deps)(post());
  assertEquals([res.status, (await read(res)).error?.code], [503, 'payment_unavailable']);
  assertEquals(calls.some((c) => c.startsWith('hold:') || c.startsWith('paystack:')), false);
});

Deno.test('with Paystack not set up, no dates are held', async () => {
  const { deps, calls } = fake({ paymentsReady: () => false });
  const res = await createHandler(deps)(post());
  assertEquals([res.status, (await read(res)).error?.code], [503, 'payment_unavailable']);
  assertEquals(calls.some((c) => c.startsWith('hold:')), false);
});

Deno.test('an unexpected database error is not shown to the guest', async () => {
  const { deps } = fake({ createBooking: () => Promise.reject(new Error('connection refused at 10.0.0.1')) });
  const res = await createHandler(deps)(post());
  const body = await read(res);
  assertEquals([res.status, body.error?.code], [503, 'payment_unavailable']);
  assertEquals(JSON.stringify(body).includes('10.0.0.1'), false);
});

Deno.test('someone paying in the web version is sent back there', async () => {
  const { deps, calls } = fake();
  assertEquals((await createHandler(deps)(post({ ...BODY, web: true }))).status, 200);
  assertEquals(calls.at(-1)?.includes(`booking_id=${BOOKING}&from=web`), true);
});
