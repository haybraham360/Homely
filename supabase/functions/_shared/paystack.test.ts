// Paystack helpers: tested with a fake fetch, never the real Paystack (docs/11).
import { assertEquals } from '../search/assert.ts';
import { checkSignature, initialize, PaystackError, type PaystackDeps, verify } from './paystack.ts';

type Seen = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, seen: Seen[] = []): typeof fetch {
  return ((url: string, init: RequestInit) => {
    seen.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as unknown as typeof fetch;
}

function deps(f: typeof fetch): PaystackDeps {
  return { secretKey: 'sk_test_x', fetch: f, timeoutMs: 1000 };
}

async function rejects(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof PaystackError ? e.reason : 'other';
  }
  return 'resolved';
}

// ───────────── initialize ─────────────

Deno.test('initialize sends kobo, NGN, the reference and the secret key, and returns the page to pay on', async () => {
  const seen: Seen[] = [];
  const f = fakeFetch(200, {
    status: true,
    data: { authorization_url: 'https://checkout.paystack.com/abc', access_code: 'abc', reference: 'homely-1' },
  }, seen);
  const out = await initialize(deps(f), {
    email: 'a@b.test',
    amountKobo: 4_500_000,
    reference: 'homely-1',
    callbackUrl: 'https://x.test/payment-return',
    bookingId: 'b-1',
  });
  assertEquals(out.authorizationUrl, 'https://checkout.paystack.com/abc');
  assertEquals(seen[0].url, 'https://api.paystack.co/transaction/initialize');
  assertEquals(seen[0].init.method, 'POST');
  assertEquals((seen[0].init.headers as Record<string, string>).authorization, 'Bearer sk_test_x');
  const sent = JSON.parse(seen[0].init.body as string);
  assertEquals(sent.amount, "4500000");
  assertEquals(sent.currency, 'NGN');
  assertEquals(sent.reference, 'homely-1');
  assertEquals(sent.metadata, { booking_id: 'b-1' });
});

Deno.test('initialize refuses an amount that is not a whole positive number of kobo', async () => {
  for (const amountKobo of [0, -5, 10.5]) {
    const r = await rejects(initialize(deps(fakeFetch(200, {})), {
      email: 'a@b.test', amountKobo, reference: 'homely-1', callbackUrl: 'https://x.test', bookingId: 'b',
    }));
    assertEquals(r, 'bad_amount');
  }
});

Deno.test('initialize fails cleanly when Paystack says no or answers oddly', async () => {
  const input = { email: 'a@b.test', amountKobo: 100, reference: 'homely-1', callbackUrl: 'https://x.test', bookingId: 'b' };
  assertEquals(await rejects(initialize(deps(fakeFetch(400, { status: false, message: 'no' })), input)), 'refused');
  assertEquals(await rejects(initialize(deps(fakeFetch(200, { status: true, data: {} })), input)), 'bad_reply');
  assertEquals(await rejects(initialize(deps(fakeFetch(502, 'oops')), input)), 'unavailable');
});

Deno.test('a Paystack call that hangs is given up on', async () => {
  const hang = ((_u: string, init: RequestInit) =>
    new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('t', 'AbortError'))))
  ) as unknown as typeof fetch;
  const r = await rejects(verify({ secretKey: 'sk', fetch: hang, timeoutMs: 20 }, 'homely-1'));
  assertEquals(r, 'unavailable');
});

// ───────────── verify ─────────────

Deno.test('verify reads back status, amount, currency and the transaction', async () => {
  const seen: Seen[] = [];
  const f = fakeFetch(200, {
    status: true,
    data: {
      id: 987, status: 'success', amount: 4_500_000, currency: 'NGN', reference: 'homely-1', domain: 'test',
      channel: 'card', paid_at: '2026-12-23T10:00:00.000Z',
    },
  }, seen);
  const t = await verify(deps(f), 'homely-1');
  assertEquals(seen[0].url, 'https://api.paystack.co/transaction/verify/homely-1');
  assertEquals(t, {
    status: 'success', amountKobo: 4_500_000, currency: 'NGN', reference: 'homely-1',
    transactionId: '987', channel: 'card', paidAt: '2026-12-23T10:00:00.000Z',
  });
});

Deno.test('verify reports an unknown reference as not found, not as a failure to pay', async () => {
  const t = await verify(deps(fakeFetch(404, { status: false, message: 'Transaction reference not found' })), 'homely-x');
  assertEquals(t, null);
});

Deno.test('verify reads Paystack\'s 400 "reference not found" as not found too', async () => {
  const t = await verify(deps(fakeFetch(400, { status: false, message: 'Transaction reference not found.' })), 'homely-x');
  assertEquals(t, null);
  assertEquals(await rejects(verify(deps(fakeFetch(400, { status: false, message: 'Invalid key' })), 'homely-x')), 'refused');
});

Deno.test('a test payment never counts for a live key, nor a live payment for a test key', async () => {
  const tx = (domain: unknown) => ({
    status: true,
    data: { id: 1, status: 'success', amount: 100, currency: 'NGN', reference: 'homely-1', domain },
  });
  const live = (f: typeof fetch): PaystackDeps => ({ secretKey: 'sk_live_x', fetch: f, timeoutMs: 1000 });
  assertEquals(await rejects(verify(live(fakeFetch(200, tx('test'))), 'homely-1')), 'wrong_mode');
  assertEquals(await rejects(verify(deps(fakeFetch(200, tx('live'))), 'homely-1')), 'wrong_mode');
  assertEquals(await rejects(verify(deps(fakeFetch(200, tx(undefined))), 'homely-1')), 'wrong_mode');
  assertEquals((await verify(live(fakeFetch(200, tx('live'))), 'homely-1'))?.status, 'success');
});

Deno.test('verify refuses a reference with characters Paystack does not allow', async () => {
  assertEquals(await rejects(verify(deps(fakeFetch(200, {})), '../balance')), 'bad_reference');
});

Deno.test('verify does not trust an answer for a different reference or a non-whole amount', async () => {
  const other = { status: true, data: { id: 1, status: 'success', amount: 100, currency: 'NGN', reference: 'homely-2', domain: 'test' } };
  assertEquals(await rejects(verify(deps(fakeFetch(200, other)), 'homely-1')), 'bad_reply');
  const frac = { status: true, data: { id: 1, status: 'success', amount: 100.5, currency: 'NGN', reference: 'homely-1', domain: 'test' } };
  assertEquals(await rejects(verify(deps(fakeFetch(200, frac)), 'homely-1')), 'bad_reply');
});

// ───────────── webhook signature ─────────────

async function sign(body: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.test('a webhook signed with our secret over the exact body is accepted', async () => {
  const body = '{"event":"charge.success","data":{"reference":"homely-1"}}';
  assertEquals(await checkSignature(body, await sign(body, 'sk_test_x'), 'sk_test_x'), true);
});

Deno.test('a webhook is refused if the body changed, the secret differs or there is no signature', async () => {
  const body = '{"event":"charge.success"}';
  const good = await sign(body, 'sk_test_x');
  assertEquals(await checkSignature(body + ' ', good, 'sk_test_x'), false);
  assertEquals(await checkSignature(body, await sign(body, 'other'), 'sk_test_x'), false);
  assertEquals(await checkSignature(body, '', 'sk_test_x'), false);
  assertEquals(await checkSignature(body, null, 'sk_test_x'), false);
  assertEquals(await checkSignature(body, good.slice(0, 20), 'sk_test_x'), false);
  assertEquals(await checkSignature(body, good, ''), false);
});

Deno.test('the signature check ignores letter case in the hex', async () => {
  const body = '{}';
  assertEquals(await checkSignature(body, (await sign(body, 's')).toUpperCase(), 's'), true);
});
