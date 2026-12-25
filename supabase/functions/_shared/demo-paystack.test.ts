// The online demo's pretend Paystack, through the same calls the real one gets.
import { assertEquals } from '../search/assert.ts';
import { type DemoBooks, demoFetch, type DemoRefund } from './demo-paystack.ts';
import { createRefund, fetchRefund, findRefund, initialize, PaystackError, verify } from './paystack.ts';

async function reason(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'nothing thrown';
  } catch (e) {
    return e instanceof PaystackError ? e.reason : 'another error';
  }
}

function setUp(over: Partial<DemoBooks> = {}) {
  const paid = new Map<string, { id: number; status: string; amountKobo: number }>();
  const refunds: DemoRefund[] = [];
  const books: DemoBooks = {
    start: (reference, amountKobo) => {
      paid.set(reference, { id: paid.size + 1, status: 'abandoned', amountKobo });
      return Promise.resolve(true);
    },
    payment: (reference) => Promise.resolve(paid.get(reference) ?? null),
    refund: (reference, amountKobo, note) => {
      refunds.push({ id: refunds.length + 1, reference, amountKobo, note });
      return Promise.resolve(refunds.length);
    },
    refundById: (id) => Promise.resolve(refunds[id - 1] ?? null),
    refundsSince: (_since, page, perPage) =>
      Promise.resolve({
        refunds: refunds.slice((page - 1) * perPage, page * perPage),
        pageCount: Math.max(1, Math.ceil(refunds.length / perPage)),
      }),
    ...over,
  };
  const deps = {
    secretKey: 'sk_test_homely_demo',
    fetch: demoFetch(books, 'https://homely.test/pretend-payment'),
    timeoutMs: 1000,
    demo: true,
  };
  return { deps, paid, refunds };
}
const START = { email: 'a@b.test', amountKobo: 5000, reference: 'homely-1', callbackUrl: 'https://f.test/back', bookingId: 'b' };

Deno.test('starting sends the guest to our own page, with the payment not yet paid', async () => {
  const { deps } = setUp();
  assertEquals(await initialize(deps, START), { authorizationUrl: 'https://homely.test/pretend-payment?ref=homely-1' });
  const read = await verify(deps, 'homely-1');
  assertEquals([read?.status, read?.amountKobo, read?.currency], ['abandoned', 5000, 'NGN']);
});

Deno.test('a payment the database refuses, such as for a real stay, never starts', async () => {
  const { deps } = setUp({ start: () => Promise.resolve(false) });
  assertEquals(await reason(() => initialize(deps, START)), 'refused');
});

Deno.test('an unknown payment is unknown, and a database fault is "no answer", never "not paid"', async () => {
  assertEquals(await verify(setUp().deps, 'homely-none'), null);
  const broken = setUp({ payment: () => Promise.reject(new Error('down')) });
  assertEquals(await reason(() => verify(broken.deps, 'homely-1')), 'unavailable');
});

Deno.test('refunds are made, read back, and found again by our note', async () => {
  const { deps } = setUp();
  const made = await createRefund(deps, { transactionReference: 'homely-1', amountKobo: 100, refundId: 'r1' });
  assertEquals(made, { providerId: '1', status: 'processed' });
  assertEquals(await fetchRefund(deps, '1'), made);
  const since = '2026-12-25T00:00:00Z';
  assertEquals(await findRefund(deps, { refundId: 'r1', transactionReference: 'homely-1' }, since), made);
  assertEquals(await findRefund(deps, { refundId: 'r2', transactionReference: 'homely-2' }, since), null);
});

Deno.test('a refund the database refuses is refused', async () => {
  const { deps } = setUp({ refund: () => Promise.resolve(null) });
  assertEquals(await reason(() => createRefund(deps, { transactionReference: 'homely-1', amountKobo: 100, refundId: 'r1' })), 'refused');
});
