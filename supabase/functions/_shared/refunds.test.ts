// sendRefunds() and refundEvent(): the refund job and Paystack's refund messages (docs/08 Refunds).
// Fakes for the database and Paystack (docs/11). A refund is never sent twice on a guess.
import { assertEquals } from '../search/assert.ts';
import { PaystackError, type RefundState } from './paystack.ts';
import { type Claim, refundEvent, type RefundEventDeps, type RefundJobDeps, sendRefunds } from './refunds.ts';

const R1 = '6f1c2a4e-8a8b-4f0e-9a51-2b9a3e6d7c11';

function claim(mode: Claim['mode'], over: Partial<Claim> = {}): Claim {
  return { refundId: R1, transactionReference: 'homely-1', amountKobo: 6_600_000, mode, providerId: null, createdAt: '2026-12-10T09:00:00.000Z', ...over };
}

function fake(claims: Claim[], over: Partial<RefundJobDeps> = {}) {
  const calls: string[] = [];
  const deps: RefundJobDeps = {
    claim: (limit) => {
      calls.push(`claim:${limit}`);
      return Promise.resolve(claims);
    },
    sent: (id, providerId) => {
      calls.push(`sent:${id === R1 ? 'R1' : id}:${providerId}`);
      return Promise.resolve();
    },
    setStatus: (id, status, providerId) => {
      calls.push(`status:${id === R1 ? 'R1' : id}:${status}:${providerId}`);
      return Promise.resolve('updated');
    },
    create: (input) => {
      calls.push(`create:${input.transactionReference}:${input.amountKobo}`);
      return Promise.resolve({ providerId: '900', status: 'processing' } as RefundState);
    },
    find: (look, since) => {
      calls.push(`find:${look.refundId === R1 ? 'R1' : look.refundId}:${look.transactionReference}:${since}`);
      return Promise.resolve(null);
    },
    fetch: (providerId) => {
      calls.push(`fetch:${providerId}`);
      return Promise.resolve({ providerId, status: 'processed' } as RefundState);
    },
    alert: (event, id) => calls.push(`alert:${event}:${id === R1 ? 'R1' : id}`),
    ...over,
  };
  return { deps, calls };
}

const fail = (reason: ConstructorParameters<typeof PaystackError>[0]) => () => Promise.reject(new PaystackError(reason));

// ───────────── send ─────────────

Deno.test('a new refund is sent once and Paystack\'s refund id is saved', async () => {
  const { deps, calls } = fake([claim('send')]);
  const out = await sendRefunds(deps);
  assertEquals(calls, ['claim:10', 'create:homely-1:6600000', 'sent:R1:900']);
  assertEquals(out.sent, 1);
});

Deno.test('a refund Paystack finishes at once has its final state recorded too', async () => {
  const { deps, calls } = fake([claim('send')], {
    create: () => Promise.resolve({ providerId: '900', status: 'processed' }),
  });
  await sendRefunds(deps);
  assertEquals(calls.slice(1), ['sent:R1:900', 'status:R1:processed:900']);
});

Deno.test('when Paystack refuses a refund it waits for an operator, who is alerted', async () => {
  const { deps, calls } = fake([claim('send')], { create: fail('refused') });
  const out = await sendRefunds(deps);
  assertEquals(calls.slice(1), ['status:R1:needs_attention:null', 'alert:refund_refused:R1']);
  assertEquals(out.refused, 1);
});

Deno.test('when the answer is lost (timeout, server error, odd reply) nothing is recorded or resent now', async () => {
  for (const reason of ['unavailable', 'bad_reply', 'wrong_mode'] as const) {
    const { deps, calls } = fake([claim('send')], { create: fail(reason) });
    const out = await sendRefunds(deps);
    assertEquals(calls.slice(1), reason === 'wrong_mode' ? ['alert:refund_wrong_mode:R1'] : []);
    assertEquals(out.unknown, 1);
  }
});

// ───────────── find, after a lost answer ─────────────

Deno.test('a refund whose answer was lost is looked up first, and not resent when Paystack has it', async () => {
  const { deps, calls } = fake([claim('find')], {
    find: () => Promise.resolve({ providerId: '901', status: 'processing' }),
  });
  const out = await sendRefunds(deps);
  assertEquals(calls.slice(1), ['sent:R1:901']);
  assertEquals(out.found, 1);
});

Deno.test('the lookup goes back to when the refund was made (an hour before, for clocks that differ)', async () => {
  const { deps, calls } = fake([claim('find')]);
  await sendRefunds(deps);
  assertEquals(calls[1], 'find:R1:homely-1:2026-12-10T08:00:00.000Z');
});

Deno.test('only when Paystack shows no such refund is it sent', async () => {
  const { deps, calls } = fake([claim('find')]);
  await sendRefunds(deps);
  assertEquals(calls.slice(2), ['create:homely-1:6600000', 'sent:R1:900']);
});

Deno.test('if the lookup itself fails, nothing is sent', async () => {
  const { deps, calls } = fake([claim('find')], { find: fail('unavailable') });
  const out = await sendRefunds(deps);
  assertEquals(calls.slice(1), []);
  assertEquals(out.unknown, 1);
});

// ───────────── check ─────────────

Deno.test('a sent refund with no news is checked with Paystack and its state recorded', async () => {
  const { deps, calls } = fake([claim('check', { providerId: '900' })]);
  const out = await sendRefunds(deps);
  assertEquals(calls.slice(1), ['fetch:900', 'status:R1:processed:900']);
  assertEquals(out.checked, 1);
});

Deno.test('a refund that needs attention alerts an operator (they ask for bank details in the dashboard)', async () => {
  const { deps, calls } = fake([claim('check', { providerId: '900' })], {
    fetch: (providerId) => Promise.resolve({ providerId, status: 'needs_attention' }),
  });
  await sendRefunds(deps);
  assertEquals(calls.slice(1), ['status:R1:needs_attention:900', 'alert:refund_needs_attention:R1']);
});

Deno.test('an alert is not repeated when the state had already been recorded', async () => {
  const { deps, calls } = fake([claim('check', { providerId: '900' })], {
    fetch: (providerId) => Promise.resolve({ providerId, status: 'failed' }),
    setStatus: () => Promise.resolve('unchanged'),
  });
  await sendRefunds(deps);
  assertEquals(calls.slice(1), []);
});

// ───────────── many at once ─────────────

Deno.test('one refund going wrong does not stop the others', async () => {
  const other = '7a2d3b5f-9b9c-4a1f-8b62-3cab4f7e8d22';
  const { deps, calls } = fake([claim('send'), claim('send', { refundId: other, transactionReference: 'homely-2' })], {
    sent: (id) => (id === R1 ? Promise.reject(new Error('db down')) : (calls.push('sent:other'), Promise.resolve())),
  });
  const out = await sendRefunds(deps);
  assertEquals(calls.includes('sent:other'), true);
  assertEquals(out.errors, 1);
  assertEquals(out.sent, 1);
});

// ───────────── Paystack's refund messages ─────────────

function eventFake(over: Partial<RefundEventDeps> = {}) {
  const calls: string[] = [];
  const deps: RefundEventDeps = {
    openRefund: (providerId, reference) => {
      calls.push(`open:${providerId}:${reference}`);
      return Promise.resolve({ refundId: R1, providerId: '900' });
    },
    fetch: (providerId) => {
      calls.push(`fetch:${providerId}`);
      return Promise.resolve({ providerId, status: 'processed' });
    },
    setStatus: (_id, status, providerId) => {
      calls.push(`status:${status}:${providerId}`);
      return Promise.resolve('updated');
    },
    alert: (event) => calls.push(`alert:${event}`),
    ...over,
  };
  return { deps, calls };
}

Deno.test('a refund message without an id makes us read our refund back from Paystack', async () => {
  const { deps, calls } = eventFake();
  assertEquals(await refundEvent(deps, { transaction_reference: 'homely-1', amount: '6600000' }), 'updated');
  assertEquals(calls, ['open:null:homely-1', 'fetch:900', 'status:processed:900']);
});

Deno.test('what the message claims is never recorded: only what Paystack answers', async () => {
  const { deps, calls } = eventFake({ fetch: (providerId) => Promise.resolve({ providerId, status: 'needs_attention' }) });
  await refundEvent(deps, { id: 955, status: 'processed', transaction_reference: 'homely-1' });
  assertEquals(calls, ['open:955:homely-1', 'status:needs_attention:900', 'alert:refund_needs_attention']);
});

Deno.test('a message about no open refund of ours (made by hand, or finished) is done with', async () => {
  const { deps, calls } = eventFake({ openRefund: () => Promise.resolve(null) });
  assertEquals(await refundEvent(deps, { transaction_reference: 'homely-9' }), 'unchanged');
  assertEquals(calls, []);
});

Deno.test('while the id of our own refund is not known yet, the message waits', async () => {
  const { deps, calls } = eventFake({ openRefund: () => Promise.resolve({ refundId: R1, providerId: null }) });
  assertEquals(await refundEvent(deps, { transaction_reference: 'homely-1' }), 'unknown');
  assertEquals(calls, []);
});

Deno.test('if Paystack cannot be read, the error is passed on so the message is tried again', async () => {
  const { deps } = eventFake({ fetch: fail('unavailable') });
  let failed = false;
  await refundEvent(deps, { transaction_reference: 'homely-1' }).catch(() => (failed = true));
  assertEquals(failed, true);
});

Deno.test('a refund that needs attention is looked for, never sent', async () => {
  const absent = fake([claim('look')]);
  await sendRefunds(absent.deps);
  assertEquals(absent.calls.slice(1), ['find:R1:homely-1:2026-12-10T08:00:00.000Z']);
  const there = fake([claim('look')], { find: () => Promise.resolve({ providerId: '901', status: 'processed' }) });
  await sendRefunds(there.deps);
  assertEquals(there.calls.slice(1), ['sent:R1:901', 'status:R1:processed:901']);
});

Deno.test('a refund whose answer was lost too often alerts an operator and is not sent', async () => {
  const { deps, calls } = fake([claim('stuck')]);
  const out = await sendRefunds(deps);
  assertEquals(calls.slice(1), ['alert:refund_stuck:R1']);
  assertEquals(out.stuck, 1);
});
