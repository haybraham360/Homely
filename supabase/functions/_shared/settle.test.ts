// settlePayment: the only path to a confirmed booking (docs/08). Fake Paystack and database.
import { assertEquals } from '../search/assert.ts';
import type { Transaction } from './paystack.ts';
import { type SettleDeps, settlePayment } from './settle.ts';

const PAID: Transaction = {
  status: 'success', amountKobo: 4_500_000, currency: 'NGN', reference: 'homely-1',
  transactionId: '987', channel: 'card', paidAt: '2026-12-23T10:00:00.000Z',
};

function fake(tx: Transaction | null, dbResult = 'confirmed') {
  const confirms: unknown[][] = [];
  const alerts: string[] = [];
  const deps: SettleDeps = {
    verify: () => Promise.resolve(tx),
    confirm: (...args) => {
      confirms.push(args);
      return Promise.resolve(dbResult);
    },
    alert: (event, reference) => alerts.push(`${event}:${reference}`),
  };
  return { deps, confirms, alerts };
}

Deno.test('a successful payment is confirmed with the amount and currency Paystack reports', async () => {
  const { deps, confirms } = fake(PAID);
  assertEquals(await settlePayment(deps, 'homely-1'), 'confirmed');
  assertEquals(confirms, [['homely-1', 4_500_000, 'NGN', '987', 'card']]);
});

Deno.test('a payment that is not a success is never confirmed', async () => {
  for (const status of ['abandoned', 'ongoing', 'pending', 'processing', 'queued', 'SUCCESS', 'new_word']) {
    const { deps, confirms } = fake({ ...PAID, status });
    assertEquals(await settlePayment(deps, 'homely-1'), 'not_paid');
    assertEquals(confirms.length, 0);
  }
});

Deno.test('a failed try is not final: the guest can pay with another card on the same page', async () => {
  const { deps, confirms } = fake({ ...PAID, status: 'failed' });
  assertEquals(await settlePayment(deps, 'homely-1'), 'not_paid');
  assertEquals(confirms, []);
});

Deno.test('a reversed payment is final: reported as failed, never confirmed', async () => {
  for (const status of ['reversed']) {
    const { deps, confirms } = fake({ ...PAID, status });
    assertEquals(await settlePayment(deps, 'homely-1'), 'failed');
    assertEquals(confirms.length, 0);
  }
});

Deno.test('a reference Paystack does not know is not paid, and nothing is confirmed', async () => {
  const { deps, confirms } = fake(null);
  assertEquals(await settlePayment(deps, 'homely-1'), 'not_paid');
  assertEquals(confirms.length, 0);
});

Deno.test('each database result is passed back, and the ones an operator must see raise an alert', async () => {
  const cases: [string, string | null][] = [
    ['confirmed', null],
    ['already_confirmed', null],
    ['settled_by_hand', 'payment_settled_by_hand:homely-1'],
    ['needs_refund', 'payment_needs_refund:homely-1'],
    ['amount_mismatch', 'payment_amount_mismatch:homely-1'],
    ['unknown_reference', 'payment_unknown_reference:homely-1'],
  ];
  for (const [result, alert] of cases) {
    const { deps, alerts } = fake(PAID, result);
    assertEquals(await settlePayment(deps, 'homely-1'), result);
    assertEquals(alerts, alert ? [alert] : []);
  }
});

Deno.test('an answer the database should never give is treated as an error, not as success', async () => {
  const { deps } = fake(PAID, 'something_new');
  let threw = false;
  try {
    await settlePayment(deps, 'homely-1');
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});

Deno.test('if Paystack cannot be reached, the error is passed on so the caller can retry later', async () => {
  const deps: SettleDeps = {
    verify: () => Promise.reject(new Error('unavailable')),
    confirm: () => Promise.resolve('confirmed'),
    alert: () => {},
  };
  let threw = false;
  try {
    await settlePayment(deps, 'homely-1');
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});
