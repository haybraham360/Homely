// Which web pages may call our functions: only our own web version, and none until it is set.
import { assertEquals } from '../search/assert.ts';
import { forWebApp, webAppAddress } from './web-app.ts';

const WEB = 'https://homely.example';
const inner = () =>
  new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
const ask = (origin: string | null, method = 'POST') =>
  new Request('http://localhost/functions/v1/search', {
    method,
    headers: origin ? { origin } : {},
  });

Deno.test('our web version may ask, and only it is named', async () => {
  const handler = forWebApp(inner, WEB);
  const before = await handler(ask(WEB, 'OPTIONS'));
  assertEquals([before.status, before.headers.get('access-control-allow-origin')], [204, WEB]);
  assertEquals(before.headers.get('access-control-allow-methods'), 'POST');
  const res = await handler(ask(WEB));
  assertEquals(
    [res.status, res.headers.get('access-control-allow-origin'), res.headers.get('vary')],
    [200, WEB, 'Origin'],
  );
  assertEquals(res.headers.get('content-type'), 'application/json');
});

Deno.test('other sites, and every site when none is set, are not let in', async () => {
  for (const [origin, allowed] of [
    ['https://evil.example', WEB],
    [`${WEB}.evil.example`, WEB],
    [WEB, null],
    ['null', null],
  ] as const) {
    const handler = forWebApp(inner, allowed);
    for (const method of ['OPTIONS', 'POST']) {
      assertEquals(
        (await handler(ask(origin, method))).headers.get('access-control-allow-origin'),
        null,
      );
    }
  }
});

Deno.test('phones send no origin and are answered as before', async () => {
  const res = await forWebApp(inner, WEB)(ask(null));
  assertEquals([res.status, res.headers.get('access-control-allow-origin')], [200, null]);
});

Deno.test('the address must be a plain web address: https, or http on a home network', () => {
  assertEquals(webAppAddress('https://homely.example'), 'https://homely.example');
  assertEquals(webAppAddress('https://homely.example/'), 'https://homely.example');
  assertEquals(webAppAddress('http://192.168.0.5:8081'), 'http://192.168.0.5:8081');
  for (const bad of [
    undefined,
    '',
    '*',
    'homely.example',
    'http://homely.example',
    'javascript:alert(1)',
    'https://a.example/path',
    'https://a:b@c.example',
  ]) {
    assertEquals(webAppAddress(bad), null);
  }
});
