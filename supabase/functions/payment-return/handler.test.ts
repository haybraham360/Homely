// payment-return: sends the browser back to the app. It changes nothing (docs/05).
import { assertEquals } from '../search/assert.ts';
import { handler } from './handler.ts';

const ID = '0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';
const get = (query: string, method = 'GET', web: string | null = null) =>
  handler(new Request(`http://localhost/functions/v1/payment-return${query}`, { method }), web);

Deno.test('sends the browser to the trip in the app', async () => {
  const res = await get(`?booking_id=${ID}&trxref=homely-1&reference=homely-1`);
  assertEquals(res.status, 302);
  assertEquals(res.headers.get('location'), `homely://trip/${ID}?from=payment`);
  assertEquals(res.headers.get('cache-control'), 'no-store');
  assertEquals((await res.text()).includes('Homely'), true);
});

Deno.test('the payment reference Paystack adds is not passed on', () => {
  const res = get(`?booking_id=${ID}&reference=homely-1`);
  assertEquals(res.headers.get('location')?.includes('homely-1'), false);
});

Deno.test('anything that is not a booking id is not put into the link', () => {
  for (const q of [
    '',
    '?booking_id=abc',
    '?booking_id=../../x',
    `?booking_id=${ID}%22onload`,
    '?booking_id=javascript:alert(1)',
  ]) {
    const res = get(q);
    assertEquals(res.status, 302);
    assertEquals(res.headers.get('location'), 'homely://trips');
  }
});

Deno.test('the reply is plain text, never a page that runs anything', () => {
  assertEquals(get(`?booking_id=${ID}`).headers.get('content-type'), 'text/plain; charset=utf-8');
});

Deno.test('only GET is accepted', () => {
  assertEquals(get(`?booking_id=${ID}`, 'POST').status, 405);
});

Deno.test('someone who paid on the web goes back to our web version', () => {
  const web = 'https://homely.example';
  assertEquals(
    get(`?booking_id=${ID}&from=web`, 'GET', web).headers.get('location'),
    `${web}/trip/${ID}?from=payment`,
  );
  assertEquals(get('?booking_id=x&from=web', 'GET', web).headers.get('location'), `${web}/trips`);
  // Paid in the phone app: back to the app, even when a web version exists.
  assertEquals(
    get(`?booking_id=${ID}`, 'GET', web).headers.get('location'),
    `homely://trip/${ID}?from=payment`,
  );
});

Deno.test('where to go back to never comes from the link', () => {
  const res = get(`?booking_id=${ID}&from=https://evil.example&web=https://evil.example`);
  assertEquals(res.headers.get('location'), `homely://trip/${ID}?from=payment`);
  // No web version set up: the app, never a guess.
  assertEquals(
    get(`?booking_id=${ID}&from=web`).headers.get('location'),
    `homely://trip/${ID}?from=payment`,
  );
});
