// demo-pay: the pretend payment page's questions and answers, with a fake database.
import { assertEquals } from '../search/assert.ts';
import { createHandler, type DemoPayDeps } from './handler.ts';

const KEY = 'sb_publishable_test';
const REF = 'homely-0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';

function ask(body: unknown, over: Partial<DemoPayDeps> = {}, headers: Record<string, string> = {}) {
  const answers: string[] = [];
  let status = 'abandoned';
  const handler = createHandler({
    publishableKeys: [KEY],
    on: () => true,
    read: (reference) =>
      Promise.resolve(reference === REF ? { status, amountKobo: 5000, callbackUrl: 'https://f.test/back' } : null),
    answer: (reference, paid) => {
      answers.push(`${reference}:${paid}`);
      status = paid ? 'success' : 'failed';
      return Promise.resolve();
    },
    ...over,
  });
  const req = new Request('http://localhost/functions/v1/demo-pay', {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return Promise.resolve(handler(req)).then(async (res) => ({ status: res.status, body: await res.json(), answers }));
}

Deno.test('looking changes nothing', async () => {
  const { status, body, answers } = await ask({ reference: REF });
  assertEquals([status, answers.length], [200, 0]);
  assertEquals(body, { status: 'abandoned', amount_kobo: 5000, callback_url: 'https://f.test/back' });
});

Deno.test('yes pays and no refuses the card', async () => {
  assertEquals((await ask({ reference: REF, answer: 'yes' })).body.status, 'success');
  assertEquals((await ask({ reference: REF, answer: 'no' })).body.status, 'failed');
});

Deno.test('where the demo is off it does nothing at all', async () => {
  const { status, body, answers } = await ask({ reference: REF, answer: 'yes' }, { on: () => false });
  assertEquals([status, body.error.code, answers.length], [404, 'demo_off', 0]);
});

Deno.test('settings that contradict each other are a fault, not "off", so the launch check sees them', async () => {
  const on = () => {
    throw new Error('refused');
  };
  assertEquals((await ask({ reference: REF, answer: 'yes' }, { on })).status, 503);
});

Deno.test('a wrong key, a wrong reference and an odd answer are refused', async () => {
  assertEquals((await ask({ reference: REF }, {}, { apikey: 'nope' })).status, 401);
  assertEquals((await ask({ reference: 'homely-1' })).status, 400);
  assertEquals((await ask({ reference: REF, answer: 'maybe' })).status, 400);
  assertEquals((await ask({ reference: REF.replace('0b', '1b') })).body.error.code, 'not_found');
});

Deno.test('a database fault says so', async () => {
  assertEquals((await ask({ reference: REF }, { read: () => Promise.reject(new Error('x')) })).status, 503);
});
