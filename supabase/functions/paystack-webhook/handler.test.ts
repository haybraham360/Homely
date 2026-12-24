// paystack-webhook (docs/08, Webhook): signature, saving each event once, and what each event does.
// Fake database and settlePayment: the automatic checks never call the real Paystack (docs/11).
import { assertEquals } from '../search/assert.ts';
import type { SettleResult } from '../_shared/settle.ts';
import { createHandler, type WebhookDeps } from './handler.ts';

const SECRET = 'sk_test_x';

async function sign(body: string, secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fake(over: Partial<WebhookDeps> = {}, stored: Record<string, boolean> = {}) {
  const calls: string[] = [];
  const deps: WebhookDeps = {
    secret: () => SECRET,
    saveEvent: (sha, event) => {
      calls.push(`save:${event}`);
      if (sha in stored) return Promise.resolve(stored[sha] ? 'processed' : 'pending');
      stored[sha] = false;
      return Promise.resolve('new');
    },
    markProcessed: (sha) => {
      calls.push('processed');
      stored[sha] = true;
      return Promise.resolve();
    },
    settle: (reference) => {
      calls.push(`settle:${reference}`);
      return Promise.resolve('confirmed' as SettleResult);
    },
    refundEvent: (event, data) => {
      calls.push(`refund:${event}:${data.id}`);
      return Promise.resolve('updated');
    },
    ...over,
  };
  return { deps, calls, stored };
}

async function send(handler: (r: Request) => Promise<Response>, body: string, signature?: string | null) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const sig = signature === undefined ? await sign(body) : signature;
  if (sig !== null) headers['x-paystack-signature'] = sig;
  return handler(new Request('http://localhost/functions/v1/paystack-webhook', { method: 'POST', headers, body }));
}

const CHARGE = JSON.stringify({ event: 'charge.success', data: { reference: 'homely-1', amount: 100 } });

Deno.test('charge.success is saved, settled by reading the payment back, then marked done', async () => {
  const { deps, calls } = fake();
  const res = await send(createHandler(deps), CHARGE);
  assertEquals(res.status, 200);
  assertEquals(calls, ['save:charge.success', 'settle:homely-1', 'processed']);
});

Deno.test('a bad, missing or wrong-secret signature is refused and nothing is saved', async () => {
  for (const sig of [null, '', 'abc', await sign(CHARGE, 'someone-else')]) {
    const { deps, calls } = fake();
    const res = await send(createHandler(deps), CHARGE, sig);
    assertEquals(res.status, 401);
    assertEquals(calls, []);
  }
});

Deno.test('a body changed after signing is refused', async () => {
  const { deps, calls } = fake();
  const res = await send(createHandler(deps), CHARGE.replace('homely-1', 'homely-2'), await sign(CHARGE));
  assertEquals(res.status, 401);
  assertEquals(calls, []);
});

Deno.test('with no Paystack key set up, every webhook is refused', async () => {
  const { deps, calls } = fake({ secret: () => null });
  assertEquals((await send(createHandler(deps), CHARGE)).status, 401);
  assertEquals(calls, []);
});

Deno.test('the same event twice is handled once', async () => {
  const stored = {};
  const { deps, calls } = fake({}, stored);
  const handler = createHandler(deps);
  assertEquals((await send(handler, CHARGE)).status, 200);
  assertEquals((await send(handler, CHARGE)).status, 200);
  assertEquals(calls.filter((c) => c.startsWith('settle:')).length, 1);
});

Deno.test('an event saved earlier but not finished is handled again', async () => {
  // First try fails and is not marked done.
  const stored: Record<string, boolean> = {};
  const first = fake({ settle: () => Promise.reject(new Error('db down')) }, stored);
  assertEquals((await send(createHandler(first.deps), CHARGE)).status, 500);
  assertEquals(Object.values(stored), [false]);
  // Paystack retries: it is settled this time.
  const second = fake({}, stored);
  assertEquals((await send(createHandler(second.deps), CHARGE)).status, 200);
  assertEquals(second.calls, ['save:charge.success', 'settle:homely-1', 'processed']);
});

Deno.test('a database or Paystack failure returns 500 so Paystack tries again', async () => {
  const cases: Partial<WebhookDeps>[] = [
    { saveEvent: () => Promise.reject(new Error('deadlock detected')) },
    { settle: () => Promise.reject(new Error('paystack_unavailable')) },
    { markProcessed: () => Promise.reject(new Error('connection lost')) },
  ];
  for (const over of cases) {
    const { deps } = fake(over);
    const res = await send(createHandler(deps), CHARGE);
    assertEquals(res.status, 500);
    assertEquals((await res.text()).includes('deadlock'), false);
  }
});

Deno.test('if Paystack does not yet report the payment as a success, it is tried again later', async () => {
  const { deps, calls } = fake({ settle: () => Promise.resolve('not_paid' as SettleResult) });
  assertEquals((await send(createHandler(deps), CHARGE)).status, 500);
  assertEquals(calls.includes('processed'), false);
});

Deno.test('every other settle result is final: marked done and answered 200', async () => {
  const results: SettleResult[] = ['confirmed', 'already_confirmed', 'needs_refund', 'amount_mismatch', 'unknown_reference', 'failed'];
  for (const r of results) {
    const { deps, calls } = fake({ settle: () => Promise.resolve(r) });
    assertEquals((await send(createHandler(deps), CHARGE)).status, 200);
    assertEquals(calls.at(-1), 'processed');
  }
});

Deno.test('a charge.success without a usable reference is marked done and not settled', async () => {
  for (const data of [{}, { reference: 5 }, { reference: '../x' }]) {
    const body = JSON.stringify({ event: 'charge.success', data });
    const { deps, calls } = fake();
    assertEquals((await send(createHandler(deps), body)).status, 200);
    assertEquals(calls, ['save:charge.success', 'processed']);
  }
});

Deno.test('a refund message updates our refund, then is marked done', async () => {
  for (const event of ['refund.processed', 'refund.failed', 'refund.needs-attention', 'refund.pending']) {
    const { deps, calls } = fake();
    const body = JSON.stringify({ event, data: { id: 900, transaction_reference: 'homely-1' } });
    assertEquals((await send(createHandler(deps), body)).status, 200);
    assertEquals(calls, [`save:${event}`, `refund:${event}:900`, 'processed']);
  }
});

Deno.test('a refund message that matches no refund yet stays saved and unfinished, for the refund job to retry', async () => {
  const { deps, calls } = fake({
    refundEvent: (event) => {
      calls.push(`refund:${event}`);
      return Promise.resolve('unknown');
    },
  });
  const body = JSON.stringify({ event: 'refund.processed', data: { transaction_reference: 'homely-9' } });
  assertEquals((await send(createHandler(deps), body)).status, 200);
  assertEquals(calls, ['save:refund.processed', 'refund:refund.processed']);
});

Deno.test('a refund message that fails to apply returns 500 so Paystack tries again', async () => {
  const { deps } = fake({ refundEvent: () => Promise.reject(new Error('db down')) });
  const body = JSON.stringify({ event: 'refund.processed', data: { id: 900 } });
  assertEquals((await send(createHandler(deps), body)).status, 500);
});

Deno.test('the refund fields kept include our merchant note, which carries only our refund id', async () => {
  let kept: unknown = null;
  const { deps } = fake({ saveEvent: (_sha, _event, payload) => { kept = payload; return Promise.resolve('new'); } });
  const body = JSON.stringify({ event: 'refund.processed', data: { id: 900, merchant_note: 'homely-refund:x', customer_note: 'personal' } });
  await send(createHandler(deps), body);
  assertEquals(kept, { event: 'refund.processed', data: { id: 900, merchant_note: 'homely-refund:x' } });
});

Deno.test('other events are accepted and ignored', async () => {
  const { deps, calls } = fake();
  const body = JSON.stringify({ event: 'transfer.success', data: {} });
  assertEquals((await send(createHandler(deps), body)).status, 200);
  assertEquals(calls, ['save:transfer.success', 'processed']);
});

Deno.test('a signed body that is not a Paystack event is refused without saving', async () => {
  for (const body of ['not json', '[]', '{"data":{}}', '{"event":5}']) {
    const { deps, calls } = fake();
    assertEquals((await send(createHandler(deps), body)).status, 400);
    assertEquals(calls, []);
  }
});

Deno.test('only POST is accepted, and very large bodies are refused unread', async () => {
  const { deps, calls } = fake();
  const handler = createHandler(deps);
  const get = await handler(new Request('http://localhost/functions/v1/paystack-webhook', { method: 'GET' }));
  assertEquals(get.status, 405);
  const big = JSON.stringify({ event: 'charge.success', data: { pad: 'x'.repeat(300_000) } });
  assertEquals((await send(handler, big)).status, 413);
  assertEquals(calls, []);
});

Deno.test('events are saved under the SHA-256 of the exact body', async () => {
  let saved = '';
  const { deps } = fake({ saveEvent: (sha) => { saved = sha; return Promise.resolve('new'); } });
  await send(createHandler(deps), CHARGE);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(CHARGE));
  assertEquals(saved, [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''));
});

Deno.test('the card token and customer details are not kept with the event', async () => {
  let kept: unknown = null;
  const { deps } = fake({ saveEvent: (_sha, _event, payload) => { kept = payload; return Promise.resolve('new'); } });
  const body = JSON.stringify({
    event: 'charge.success',
    data: { reference: 'homely-1', amount: 100, authorization: { authorization_code: 'AUTH_x' }, customer: { email: 'a@b.test' } },
  });
  await send(createHandler(deps), body);
  assertEquals(kept, { event: 'charge.success', data: { reference: 'homely-1', amount: 100 } });
});

Deno.test('only the listed payment fields are kept: no IP address, page log or metadata', async () => {
  let kept: unknown = null;
  const { deps } = fake({ saveEvent: (_sha, _event, payload) => { kept = payload; return Promise.resolve('new'); } });
  const body = JSON.stringify({
    event: 'charge.success',
    data: {
      id: 7, reference: 'homely-1', status: 'success', amount: 100, currency: 'NGN', paid_at: '2026-12-24T10:00:00Z',
      channel: 'card', domain: 'test', ip_address: '1.2.3.4', log: { history: [] }, metadata: { x: 1 }, fees: 5,
    },
  });
  await send(createHandler(deps), body);
  assertEquals(kept, {
    event: 'charge.success',
    data: { id: 7, reference: 'homely-1', status: 'success', amount: 100, currency: 'NGN', paid_at: '2026-12-24T10:00:00Z', channel: 'card', domain: 'test' },
  });
});

Deno.test('refund events keep the fields the refund job needs and nothing else', async () => {
  let kept: unknown = null;
  const { deps } = fake({ saveEvent: (_sha, _event, payload) => { kept = payload; return Promise.resolve('new'); } });
  const body = JSON.stringify({
    event: 'refund.processed',
    data: { status: 'processed', transaction_reference: 'homely-1', refund_reference: 'r1', amount: 100, currency: 'NGN', customer: { email: 'a@b.test' } },
  });
  await send(createHandler(deps), body);
  assertEquals(kept, {
    event: 'refund.processed',
    data: { status: 'processed', transaction_reference: 'homely-1', refund_reference: 'r1', amount: 100, currency: 'NGN' },
  });
});

Deno.test('other events are kept with their name only, never bank or account details', async () => {
  let kept: unknown = null;
  const { deps } = fake({ saveEvent: (_sha, _event, payload) => { kept = payload; return Promise.resolve('new'); } });
  const body = JSON.stringify({ event: 'transfer.success', data: { recipient: { details: { account_number: '0123456789' } } } });
  await send(createHandler(deps), body);
  assertEquals(kept, { event: 'transfer.success' });
});

Deno.test('a large body sent without a length is refused before it is all read', async () => {
  const { deps, calls } = fake();
  let pulled = 0;
  const chunk = new Uint8Array(64 * 1024).fill(120);
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      if (pulled > 320) controller.close(); // about 20 MB if read to the end
      else controller.enqueue(chunk);
    },
  });
  const res = await createHandler(deps)(
    new Request('http://localhost/functions/v1/paystack-webhook', { method: 'POST', body: stream }),
  );
  assertEquals(res.status, 413);
  assertEquals(calls, []);
  assertEquals(pulled < 10, true);
});
