// The key guard: production takes only a live key; everywhere else only a test key.
import { assertEquals } from '../search/assert.ts';
import { paystackSecret } from './paystack-env.ts';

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
