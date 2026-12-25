// The key guard: production takes only a live key; everywhere else only a test key.
import { assertEquals } from '../search/assert.ts';
import { DEMO_KEY, paystackDeps, paystackSecret } from './paystack-env.ts';

function outcome(key: string | null, live: string | null): string {
  key === null ? Deno.env.delete('PAYSTACK_SECRET_KEY') : Deno.env.set('PAYSTACK_SECRET_KEY', key);
  live === null ? Deno.env.delete('ALLOW_LIVE_PAYMENTS') : Deno.env.set('ALLOW_LIVE_PAYMENTS', live);
  try {
    return paystackSecret().slice(0, 8);
  } catch {
    return 'refused';
  } finally {
    Deno.env.delete('PAYSTACK_SECRET_KEY');
    Deno.env.delete('ALLOW_LIVE_PAYMENTS');
  }
}

Deno.test('a test key works outside production, a live key does not', () => {
  assertEquals(outcome('sk_test_abc', null), 'sk_test_');
  assertEquals(outcome('sk_live_abc', null), 'refused');
  assertEquals(outcome('sk_live_abc', 'yes'), 'refused');
});

Deno.test('production takes only a live key, so test cards never book real stays', () => {
  assertEquals(outcome('sk_live_abc', 'true'), 'sk_live_');
  assertEquals(outcome('sk_test_abc', 'true'), 'refused');
});

Deno.test('no key, or something that is not a secret key, stops payments', () => {
  assertEquals(outcome(null, null), 'refused');
  assertEquals(outcome('pk_test_abc', null), 'refused');
  assertEquals(outcome('', 'true'), 'refused');
});

const HERE = {
  PAYSTACK_SECRET_KEY: DEMO_KEY,
  PAYSTACK_DEMO_URL: 'http://host.docker.internal:8792',
  SUPABASE_URL: 'http://kong:8000',
};
function demo(change: Record<string, string | null>): string {
  const names = [...new Set([...Object.keys(HERE), 'ALLOW_LIVE_PAYMENTS', ...Object.keys(change)])];
  const before = names.map((n) => [n, Deno.env.get(n)] as const);
  for (const [n, v] of Object.entries({ ...HERE, ...change })) v === null ? Deno.env.delete(n) : Deno.env.set(n, v);
  try {
    return paystackDeps().demo ? 'demo' : 'real';
  } catch {
    return 'refused';
  } finally {
    for (const [n, v] of before) v === undefined ? Deno.env.delete(n) : Deno.env.set(n, v);
  }
}

Deno.test('pretend payments work on this computer', () => {
  assertEquals(demo({}), 'demo');
});

Deno.test('and nowhere else: any sign of a real project stops payments', () => {
  assertEquals(demo({ SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' }), 'refused');
  assertEquals(demo({ SUPABASE_URL: null }), 'refused');
  assertEquals(demo({ ALLOW_LIVE_PAYMENTS: 'true' }), 'refused');
  assertEquals(demo({ PAYSTACK_SECRET_KEY: 'sk_test_abc' }), 'refused');
  assertEquals(demo({ PAYSTACK_SECRET_KEY: 'sk_live_abc', ALLOW_LIVE_PAYMENTS: 'true' }), 'refused');
  assertEquals(demo({ PAYSTACK_DEMO_URL: 'http://example.com:80' }), 'refused');
  assertEquals(demo({ PAYSTACK_DEMO_URL: null }), 'refused');
});

Deno.test('without it, an ordinary test key talks to Paystack', () => {
  assertEquals(demo({ PAYSTACK_SECRET_KEY: 'sk_test_abc', PAYSTACK_DEMO_URL: null }), 'real');
});

const ONLINE = {
  PAYSTACK_DEMO_URL: null,
  DEMO_PAYMENTS: 'true',
  WEB_APP_URL: 'https://homely.example',
  SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
  SUPABASE_SECRET_KEY: 'sb_secret_test',
};

Deno.test('the online demo pretends to take payments only when every setting says so', () => {
  assertEquals(demo(ONLINE), 'demo');
  assertEquals(demo({ ...ONLINE, DEMO_PAYMENTS: null }), 'refused');
  assertEquals(demo({ ...ONLINE, DEMO_PAYMENTS: 'yes' }), 'refused');
  assertEquals(demo({ ...ONLINE, WEB_APP_URL: null }), 'refused');
  assertEquals(demo({ ...ONLINE, WEB_APP_URL: 'http://homely.example' }), 'refused');
  assertEquals(demo({ ...ONLINE, ALLOW_LIVE_PAYMENTS: 'true' }), 'refused');
  assertEquals(demo({ ...ONLINE, PAYSTACK_DEMO_URL: HERE.PAYSTACK_DEMO_URL }), 'refused');
});

Deno.test('a real Paystack key and pretend payments never mix', () => {
  assertEquals(demo({ ...ONLINE, PAYSTACK_SECRET_KEY: 'sk_test_abc' }), 'refused');
  assertEquals(demo({ ...ONLINE, PAYSTACK_SECRET_KEY: 'sk_live_abc', ALLOW_LIVE_PAYMENTS: 'true' }), 'refused');
});
