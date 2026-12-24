import { BookError, checkPayment, startBooking, type BookInput, isPayPage } from './api';

jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: () => mockSession() } },
}));
const mockSession = jest.fn();

const INPUT: BookInput = {
  listing_id: '7d1c1a52-3a0b-4a53-9f3e-1d3f7a2b9c10',
  check_in: '2027-01-10',
  check_out: '2027-01-12',
  guests: 2,
  expected_total_kobo: 4_500_000,
};
const OK = {
  booking_id: '0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33',
  hold_expires_at: '2026-12-23T10:15:00+00:00',
  total_kobo: 4_500_000,
  authorization_url: 'https://checkout.paystack.com/abc',
};

function reply(status: number, body: unknown): typeof fetch {
  return jest.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as never;
}
const deps = (fetchFn: typeof fetch) => ({ fetchFn, url: 'https://x.test/', publishableKey: 'pk' });

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e instanceof BookError ? [e.code, e.newTotalKobo] : ['other'];
  }
  return ['resolved'];
}

beforeEach(() => {
  mockSession.mockResolvedValue({ data: { session: { access_token: 'tok' } } });
});

it('posts the request with the key and the sign-in, and returns the page to pay on', async () => {
  const fetchFn = reply(200, OK);
  expect(await startBooking(INPUT, deps(fetchFn))).toEqual(OK);
  const [url, init] = (fetchFn as jest.Mock).mock.calls[0];
  expect(url).toBe('https://x.test/functions/v1/create-booking');
  expect(init.headers).toEqual({
    'content-type': 'application/json',
    apikey: 'pk',
    authorization: 'Bearer tok',
  });
  expect(JSON.parse(init.body)).toEqual(INPUT);
});

it('refuses without a sign-in, before calling anything', async () => {
  mockSession.mockResolvedValue({ data: { session: null } });
  const fetchFn = reply(200, OK);
  expect(await codeOf(startBooking(INPUT, deps(fetchFn)))).toEqual(['not_signed_in', undefined]);
  expect(fetchFn).not.toHaveBeenCalled();
});

it('passes on a price change with the new total', async () => {
  const fetchFn = reply(409, { error: { code: 'price_changed', total_kobo: 4_800_000 } });
  expect(await codeOf(startBooking(INPUT, deps(fetchFn)))).toEqual(['price_changed', 4_800_000]);
});

it('passes on known refusals', async () => {
  for (const code of ['dates_unavailable', 'own_listing', 'rate_limited', 'not_signed_in']) {
    expect(await codeOf(startBooking(INPUT, deps(reply(409, { error: { code } }))))).toEqual([
      code,
      undefined,
    ]);
  }
});

it('treats anything odd as payment unavailable', async () => {
  for (const [status, body] of [
    [500, 'oops'],
    [409, { error: { code: 'something_new' } }],
    [200, { ...OK, authorization_url: 'http://not-secure.test' }],
    [200, { ...OK, total_kobo: 10.5 }],
  ] as const) {
    expect(await codeOf(startBooking(INPUT, deps(reply(status, body))))).toEqual([
      'payment_unavailable',
      undefined,
    ]);
  }
});

it('says offline when there is no connection', async () => {
  const fetchFn = jest.fn(() => Promise.reject(new TypeError('Network request failed'))) as never;
  expect(await codeOf(startBooking(INPUT, deps(fetchFn)))).toEqual(['offline', undefined]);
});

describe('checkPayment', () => {
  it('asks the server to check this booking, with the key and the sign-in', async () => {
    const fetchFn = reply(200, { checked: 1 });
    await checkPayment(OK.booking_id, deps(fetchFn));
    const [url, init] = (fetchFn as jest.Mock).mock.calls[0];
    expect(url).toBe('https://x.test/functions/v1/check-payment');
    expect(init.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body)).toEqual({ booking_id: OK.booking_id });
  });

  it('never throws: the screen reads the booking either way', async () => {
    const fetchFn = jest.fn(() => Promise.reject(new TypeError('offline'))) as never;
    await expect(checkPayment(OK.booking_id, deps(fetchFn))).resolves.toBeUndefined();
    mockSession.mockResolvedValue({ data: { session: null } });
    const notCalled = reply(200, {});
    await checkPayment(OK.booking_id, deps(notCalled));
    expect(notCalled).not.toHaveBeenCalled();
  });
});

it('opens only a secure payment page, except the demo page in development', () => {
  const server = 'http://192.168.0.2:54321';
  expect(isPayPage('https://checkout.paystack.com/x', server, false)).toBe(true);
  expect(isPayPage('http://192.168.0.2:8792/pay/x', server, true)).toBe(true);
  expect(isPayPage('http://192.168.0.2:8792/pay/x', server, false)).toBe(false);
  expect(isPayPage('http://example.com/pay/x', server, true)).toBe(false);
});
