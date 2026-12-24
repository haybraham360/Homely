import { assert, assertEquals } from '../search/assert.ts';
import { emailSender } from './email.ts';
import { pushReceipts, sendPushes } from './expo-push.ts';
import { type Email, emailFor, nameOf, type Notification, type PushMessage, pushWords, type SendDeps, sendNotifications } from './notifications.ts';

const TODAY = '2026-12-24';
const n = (over: Partial<Notification> = {}): Notification => ({
  id: 'n1',
  channel: 'push',
  kind: 'booking_confirmed',
  booking_id: 'b1',
  conversation_id: null,
  to_host: false,
  email: 'ada@example.com',
  tokens: ['T1'],
  other_name: 'Ngozi',
  stay: 'Quiet flat\nin Lekki',
  code: 'A1B2C3D4',
  check_in: '2027-01-10',
  check_out: '2027-01-12',
  total_kobo: 31_350_000,
  refund_kobo: null,
  extra_payment: false,
  alert: null,
  ...over,
});

function fakes(work: Notification[], over: Partial<SendDeps> = {}) {
  const log = { finished: {} as Record<string, string>, pushed: [] as PushMessage[], emails: [] as Email[], dropped: [] as string[], kept: [] as string[], forgotten: [] as string[] };
  const deps: SendDeps = {
    claim: () => Promise.resolve(work),
    finish: (id, status) => Promise.resolve(void (log.finished[id] = status)),
    push: (ms) => Promise.resolve(ms.map((m) => (log.pushed.push(m), { ticket: `t-${m.to}` }))),
    email: (e) => Promise.resolve((log.emails.push(e), 'sent' as const)),
    dropToken: (t) => Promise.resolve(void log.dropped.push(t)),
    keepTickets: (ts) => Promise.resolve(void log.kept.push(...ts.map((t) => t.id))),
    oldTickets: () => Promise.resolve([]),
    receipts: () => Promise.resolve(new Map()),
    forgetTickets: (ids) => Promise.resolve(void log.forgotten.push(...ids)),
    today: () => TODAY,
    ...over,
  };
  return { log, deps };
}

Deno.test('push words carry no amount, stay name, code or message, to either person', () => {
  for (const kind of ['booking_confirmed', 'booking_cancelled', 'payment_refunded', 'checkin_tomorrow', 'new_message'] as const) {
    for (const to_host of [true, false]) {
      const { title, body } = pushWords(n({ kind, to_host, refund_kobo: 100_00 }));
      assert(!/₦|\d|Lekki|A1B2/.test(title + body), `${title} ${body}`);
    }
  }
  assertEquals(pushWords(n({ kind: 'new_message', other_name: 'Tobi' })).body, 'New message from Tobi');
  assertEquals(pushWords(n({ kind: 'new_message', other_name: null })).body, 'New message from your host');
});

Deno.test('an operator is told what is wrong, with no amount, person or number', () => {
  const alert = n({ kind: 'operator_alert', booking_id: null, stay: null, code: null, check_in: null, check_out: null, total_kobo: null, other_name: null, alert: 'payments_stuck,refunds_failed' });
  assertEquals(pushWords(alert), { title: 'Homely needs you', body: 'Someone may have paid and have no booking, and more. Open the runbook.' });
  const email = emailFor(alert, TODAY)!;
  assertEquals(email.subject, 'Homely needs you');
  assert(email.text.includes('- Someone may have paid and have no booking (payments_stuck)\n- A refund failed (refunds_failed)'));
  assert(!/₦|\d/.test(email.text));
  assertEquals(pushWords({ ...alert, alert: 'something_new' }).body, 'Something needs checking. Open the runbook.');
});

Deno.test('the guest email has dates, code and total; the host one has no amounts; neither has an address', () => {
  const guest = emailFor(n(), TODAY)!;
  assertEquals(guest.subject, 'Booking confirmed, 10–12 Jan 2027');
  assert(guest.text.includes('Quiet flat in Lekki\n10–12 Jan 2027\nBooking code A1B2C3D4'));
  assert(guest.text.includes('Total paid ₦313,500'));
  const host = emailFor(n({ to_host: true }), TODAY)!;
  assert(!host.text.includes('₦'));
  assertEquals(emailFor(n({ kind: 'new_message' }), TODAY), null);
  assertEquals(emailFor(n({ kind: 'payment_refunded' }), TODAY), null);
  assert(emailFor(n({ kind: 'booking_cancelled', refund_kobo: 15_675_000 }), TODAY)!.text.includes("We're refunding ₦156,750"));
  assert(emailFor(n({ kind: 'booking_cancelled' }), TODAY)!.text.includes('There was no refund'));
});

Deno.test('each phone gets the push, a tap opens the right screen, and someone with no phone is skipped', async () => {
  const { log, deps } = fakes([
    n({ tokens: ['T1', 'T2'] }),
    n({ id: 'n2', tokens: [] }),
    n({ id: 'n3', kind: 'new_message', booking_id: null, conversation_id: 'c1', tokens: ['T3'] }),
  ]);
  await sendNotifications(deps);
  assertEquals(log.pushed.map((p) => [p.to, p.data.path]), [['T1', '/trip/b1'], ['T2', '/trip/b1'], ['T3', '/chat/c1']]);
  assertEquals(log.finished, { n2: 'skipped', n1: 'sent', n3: 'sent' });
  assertEquals(log.kept, ['t-T1', 't-T2', 't-T3']);
});

Deno.test('a phone that is gone is removed; no answer means try later; one phone reached is enough', async () => {
  const { log, deps } = fakes([n({ tokens: ['gone'] }), n({ id: 'n2', tokens: ['slow'] }), n({ id: 'n3', tokens: ['ok', 'slow'] })], {
    push: (ms) => Promise.resolve(ms.map((m) => m.to === 'gone' ? { gone: true } : m.to === 'slow' ? { later: true } : { ticket: 't' })),
  });
  const result = await sendNotifications(deps);
  assertEquals(log.dropped, ['gone']);
  assertEquals(log.finished, { n1: 'skipped', n3: 'sent' });
  assertEquals(result.later, 1);
});

Deno.test('while emails are off they are skipped, not kept for later', async () => {
  const { log, deps } = fakes([n({ channel: 'email' })], { email: null });
  await sendNotifications(deps);
  assertEquals(log.finished, { n1: 'skipped' });
});

Deno.test('with emails on, each is sent once, and one with no answer is left for later', async () => {
  const { log, deps } = fakes([n({ channel: 'email' }), n({ id: 'n2', channel: 'email' })], {
    email: (_e, id) => Promise.resolve(id === 'n1' ? 'sent' : 'later'),
  });
  await sendNotifications(deps);
  assertEquals(log.finished, { n1: 'sent' });
});

Deno.test('receipts remove phones that are gone, and are asked about until answered', async () => {
  const { log, deps } = fakes([], {
    oldTickets: () => Promise.resolve([...['a', 'b', 'c'].map((id) => ({ id, token: id.toUpperCase(), created_at: 'then' }))]),
    receipts: () => Promise.resolve(new Map([['a', 'ok'], ['b', 'gone']] as const)),
  });
  assertEquals((await sendNotifications(deps)).phones_removed, 1);
  assertEquals([log.dropped, log.forgotten], [['B'], ['a', 'b']]);
});

const answer = (status: number, body: unknown) => ({
  accessToken: null,
  fetchFn: (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as typeof fetch,
});
const message = { to: 'T' } as PushMessage;

Deno.test('Expo answers are read as sent, gone, later or failed', async () => {
  const mixed = { data: [{ status: 'ok', id: 'x' }, { status: 'error', message: 'm', details: { error: 'DeviceNotRegistered' } }] };
  assertEquals(await sendPushes(answer(200, mixed), [message, message]), [{ ticket: 'x' }, { gone: true }]);
  assertEquals(await sendPushes(answer(429, {}), [message]), [{ later: true }]);
  assertEquals(await sendPushes(answer(503, {}), [message]), [{ later: true }]);
  assertEquals(await sendPushes(answer(400, { errors: [] }), [message]), [{ failed: true }]);
  // Fewer answers than messages: we can't tell which is which.
  assertEquals(await sendPushes(answer(200, { data: [{ status: 'ok', id: 'x' }] }), [message, message]), [{ failed: true }, { failed: true }]);
  const down = { accessToken: null, fetchFn: (() => Promise.reject(new Error('net'))) as typeof fetch };
  assertEquals(await sendPushes(down, [message]), [{ later: true }]);
  assertEquals((await pushReceipts(down, ['a'])).size, 0);
  const receipts = await pushReceipts(answer(200, { data: { a: { status: 'ok' }, b: { status: 'error', details: { error: 'DeviceNotRegistered' } } } }), ['a', 'b', 'c']);
  assertEquals([...receipts], [['a', 'ok'], ['b', 'gone']]);
});

Deno.test('emails stay off without both a key and a sender; on, they carry the id that stops repeats', async () => {
  assertEquals(emailSender({ fetchFn: fetch, key: 'k', from: null }), null);
  assertEquals(emailSender({ fetchFn: fetch, key: null, from: 'Homely <a@b.c>' }), null);
  const seen: RequestInit[] = [];
  const by = (status: number) =>
    emailSender({
      key: 'k',
      from: 'Homely <a@b.c>',
      fetchFn: ((_u: string, init: RequestInit) => (seen.push(init), Promise.resolve(new Response('{}', { status })))) as typeof fetch,
    })!({ to: 'x@y.z', subject: 's', text: 't' }, 'n1');
  assertEquals([await by(200), await by(429), await by(500), await by(422)], ['sent', 'later', 'later', 'failed']);
  assertEquals((seen[0]!.headers as Record<string, string>)['idempotency-key'], 'n1');
});

Deno.test('one bad token fails alone, not everyone sent with it', async () => {
  const deps = {
    accessToken: null,
    fetchFn: ((_u: string, init: RequestInit) => {
      const to = (JSON.parse(init.body as string) as PushMessage[]).map((m) => m.to);
      const body = to.includes('bad') ? { errors: [{}] } : { data: to.map((id) => ({ status: 'ok', id })) };
      return Promise.resolve(new Response(JSON.stringify(body), { status: to.includes('bad') ? 400 : 200 }));
    }) as typeof fetch,
  };
  const answers = await sendPushes(deps, ['a', 'b', 'bad', 'c', 'd'].map((to) => ({ to }) as PushMessage));
  assertEquals(answers, [{ ticket: 'a' }, { ticket: 'b' }, { failed: true }, { ticket: 'c' }, { ticket: 'd' }]);
});

Deno.test('a push that went is marked sent even if the notes about it cannot be saved', async () => {
  const { log, deps } = fakes([n(), n({ id: 'n2', tokens: ['T2'] })], { keepTickets: () => Promise.reject(new Error('down')) });
  await sendNotifications(deps);
  assertEquals(log.finished, { n1: 'sent', n2: 'sent' });
});

Deno.test("many phones go in batches of at most 100, one person's together", async () => {
  const sizes: number[] = [];
  const work = Array.from({ length: 12 }, (_, i) => n({ id: `n${i}`, tokens: Array.from({ length: 9 }, (_, j) => `${i}-${j}`) }));
  const { log, deps } = fakes(work, { push: (ms) => (sizes.push(ms.length), Promise.resolve(ms.map((m) => ({ ticket: m.to })))) });
  await sendNotifications(deps);
  assertEquals(sizes, [99, 9]);
  assertEquals(Object.keys(log.finished).length, 12);
});

Deno.test('a name that could pass for a message from Homely is left out', () => {
  for (const name of ["Ngozi", "Mary-Jane", "Chi’dera", 'Ọláolú', 'Ada Obi']) assertEquals(nameOf({ other_name: name }, 'a guest'), name);
  for (const name of ['Homely.\n\nYour booking failed. Pay again to GTB 0123456789', 'Homely Support', 'Support Team', 'Call 0801', 'evil.com', 'Your booking has failed', '', '@me', null]) {
    assertEquals(nameOf({ other_name: name }, 'a guest'), 'a guest');
  }
});

Deno.test('an extra payment going back says the booking stands', () => {
  const extra = n({ kind: 'payment_refunded', extra_payment: true, refund_kobo: 100_00 });
  assert(pushWords(extra).body.includes("hasn't changed"));
  assert(emailFor(extra, TODAY)!.text.includes('the extra ₦100'));
});
