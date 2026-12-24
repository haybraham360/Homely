// Paystack refunds: create, find after a lost answer, and check. A fake fetch, never the real
// Paystack (docs/11). Field names follow Paystack's published API description (docs/13).
import { assertEquals } from '../search/assert.ts';
import {
  createRefund,
  fetchRefund,
  findRefund,
  PaystackError,
  type PaystackDeps,
  refundNote,
  refundStatus,
} from './paystack.ts';

type Seen = { url: string; init: RequestInit };
const REFUND_ID = '6f1c2a4e-8a8b-4f0e-9a51-2b9a3e6d7c11';
const LOOK = { refundId: REFUND_ID, transactionReference: 'homely-1' };

function fakeFetch(replies: Array<[number, unknown]>, seen: Seen[] = []): typeof fetch {
  let i = 0;
  return ((url: string, init: RequestInit) => {
    seen.push({ url, init });
    const [status, body] = replies[Math.min(i++, replies.length - 1)];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as unknown as typeof fetch;
}

function deps(f: typeof fetch, secretKey = 'sk_test_x'): PaystackDeps {
  return { secretKey, fetch: f, timeoutMs: 1000 };
}

async function rejects(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof PaystackError ? e.reason : 'other';
  }
  return 'resolved';
}

const CREATED = { status: true, data: { id: 3018284, status: 'pending', amount: 6_600_000, currency: 'NGN', domain: 'test' } };

// ───────────── create ─────────────

Deno.test('createRefund sends the payment reference, whole kobo, NGN and our refund id in the merchant note', async () => {
  const seen: Seen[] = [];
  const out = await createRefund(deps(fakeFetch([[200, CREATED]], seen)), {
    transactionReference: 'homely-abc',
    amountKobo: 6_600_000,
    refundId: REFUND_ID,
  });
  assertEquals(out, { providerId: '3018284', status: 'processing' });
  assertEquals(seen[0].url, 'https://api.paystack.co/refund');
  assertEquals(seen[0].init.method, 'POST');
  assertEquals(JSON.parse(String(seen[0].init.body)), {
    transaction: 'homely-abc',
    amount: 6_600_000,
    currency: 'NGN',
    merchant_note: `homely-refund:${REFUND_ID}`,
  });
});

Deno.test('createRefund refuses a non-whole amount or a bad reference before calling Paystack', async () => {
  const seen: Seen[] = [];
  const f = fakeFetch([[200, CREATED]], seen);
  assertEquals(await rejects(createRefund(deps(f), { transactionReference: 'homely-1', amountKobo: 10.5, refundId: REFUND_ID })), 'bad_amount');
  assertEquals(await rejects(createRefund(deps(f), { transactionReference: 'homely-1', amountKobo: 0, refundId: REFUND_ID })), 'bad_amount');
  assertEquals(await rejects(createRefund(deps(f), { transactionReference: 'homely_1', amountKobo: 100, refundId: REFUND_ID })), 'bad_reference');
  assertEquals(seen.length, 0);
});

Deno.test('a refused refund is "refused"; a server error, timeout or odd answer is "unavailable" or "bad_reply" (outcome unknown)', async () => {
  const input = { transactionReference: 'homely-1', amountKobo: 100, refundId: REFUND_ID };
  assertEquals(await rejects(createRefund(deps(fakeFetch([[400, { status: false, message: 'Transaction has been fully reversed' }]])), input)), 'refused');
  assertEquals(await rejects(createRefund(deps(fakeFetch([[502, {}]])), input)), 'unavailable');
  assertEquals(await rejects(createRefund(deps(fakeFetch([[200, { status: true, data: {} }]])), input)), 'bad_reply');
  const hangs = (() => Promise.reject(new Error('timeout'))) as unknown as typeof fetch;
  assertEquals(await rejects(createRefund(deps(hangs), input)), 'unavailable');
});

Deno.test('a refund from the other mode (test or live) is not accepted', async () => {
  const input = { transactionReference: 'homely-1', amountKobo: 100, refundId: REFUND_ID };
  const live = { status: true, data: { ...CREATED.data, domain: 'live' } };
  assertEquals(await rejects(createRefund(deps(fakeFetch([[200, live]])), input)), 'wrong_mode');
});

// ───────────── find, after a lost answer ─────────────

Deno.test('findRefund looks through recent refunds for our refund id in the merchant note', async () => {
  const seen: Seen[] = [];
  const page1 = {
    status: true,
    data: [
      { id: 11, status: 'processed', merchant_note: 'homely-refund:someone-else', transaction_reference: 'homely-x', domain: 'test' },
      { id: 12, status: 'processing', merchant_note: `homely-refund:${REFUND_ID}`, transaction_reference: 'homely-1', domain: 'test' },
    ],
    meta: { page: 1, pageCount: 1 },
  };
  const out = await findRefund(deps(fakeFetch([[200, page1]], seen)), LOOK, '2026-12-20T00:00:00.000Z');
  assertEquals(out, { providerId: '12', status: 'processing' });
  assertEquals(seen[0].url, 'https://api.paystack.co/refund?from=2026-12-20T00%3A00%3A00.000Z&perPage=100&page=1');
});

Deno.test('findRefund reads further pages, and says null when our refund is not there', async () => {
  const seen: Seen[] = [];
  const page = (n: number) => ({ status: true, data: [{ id: n, status: 'processed', merchant_note: '', transaction_reference: 'homely-other', domain: 'test' }], meta: { page: n, pageCount: 2 } });
  const out = await findRefund(deps(fakeFetch([[200, page(1)], [200, page(2)]], seen)), LOOK, '2026-12-20T00:00:00.000Z');
  assertEquals(out, null);
  assertEquals(seen.length, 2);
});

Deno.test('findRefund that cannot reach Paystack fails, so nothing is sent again on a guess', async () => {
  assertEquals(await rejects(findRefund(deps(fakeFetch([[503, {}]])), LOOK, '2026-12-20T00:00:00.000Z')), 'unavailable');
  assertEquals(await rejects(findRefund(deps(fakeFetch([[200, { status: true, data: 'x' }]])), LOOK, '2026-12-20T00:00:00.000Z')), 'bad_reply');
});

// ───────────── check ─────────────

Deno.test('fetchRefund reads one refund by Paystack\'s id', async () => {
  const seen: Seen[] = [];
  const out = await fetchRefund(deps(fakeFetch([[200, { status: true, data: { id: 12, status: 'processed', domain: 'test' } }]], seen)), '12');
  assertEquals(out, { providerId: '12', status: 'processed' });
  assertEquals(seen[0].url, 'https://api.paystack.co/refund/12');
  assertEquals(await rejects(fetchRefund(deps(fakeFetch([[200, CREATED]])), '../x')), 'bad_reference');
});

// ───────────── words ─────────────

Deno.test('Paystack refund states map onto ours; anything unknown is still in progress', () => {
  assertEquals(refundStatus('processed'), 'processed');
  assertEquals(refundStatus('failed'), 'failed');
  assertEquals(refundStatus('needs-attention'), 'needs_attention');
  assertEquals(refundStatus('pending'), 'processing');
  assertEquals(refundStatus('processing'), 'processing');
  assertEquals(refundStatus('something-new'), 'processing');
});

Deno.test('the merchant note carries only our refund id', () => {
  assertEquals(refundNote(REFUND_ID), `homely-refund:${REFUND_ID}`);
});

Deno.test('a passing refusal (bad key, too many requests) is not a "no": the outcome is unknown and it is tried again', async () => {
  const input = { transactionReference: 'homely-1', amountKobo: 100, refundId: REFUND_ID };
  for (const status of [401, 403, 408, 429]) {
    assertEquals(await rejects(createRefund(deps(fakeFetch([[status, { status: false }]])), input)), 'unavailable');
  }
});

Deno.test('a list without a page count, or with an unexplained refund of the same payment, does not prove our refund is missing', async () => {
  const noMeta = { status: true, data: [] };
  assertEquals(await rejects(findRefund(deps(fakeFetch([[200, noMeta]])), LOOK, '2026-12-20T00:00:00.000Z')), 'bad_reply');
  const samePayment = {
    status: true,
    data: [{ id: 5, status: 'processed', merchant_note: null, transaction_reference: 'homely-1', domain: 'test' }],
    meta: { page: 1, pageCount: 1 },
  };
  assertEquals(await rejects(findRefund(deps(fakeFetch([[200, samePayment]])), LOOK, '2026-12-20T00:00:00.000Z')), 'bad_reply');
});

Deno.test('an entry that does not say which payment it is for could be ours, so nothing is resent', async () => {
  const page = { status: true, data: [{ id: 5, status: 'processed', domain: 'test' }], meta: { page: 1, pageCount: 1 } };
  assertEquals(await rejects(findRefund(deps(fakeFetch([[200, page]])), LOOK, '2026-12-20T00:00:00.000Z')), 'bad_reply');
});
