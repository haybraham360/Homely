// Paystack settings from the function's secrets. Shared by every function that calls Paystack.
// With ALLOW_LIVE_PAYMENTS "true" (production only) only a live key is accepted; otherwise only a
// test key. A key of the wrong kind stops payments rather than taking test cards for real stays.
import { PaystackError, type PaystackDeps } from './paystack.ts';

const TIMEOUT_MS = 10_000;

export function paystackSecret(): string {
  const key = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';
  if (!key.startsWith('sk_test_') && !key.startsWith('sk_live_')) {
    console.error(JSON.stringify({ event: 'paystack_not_set_up' }));
    throw new PaystackError('unavailable');
  }
  // Production takes only a live key; everywhere else takes only a test key.
  const live = Deno.env.get('ALLOW_LIVE_PAYMENTS') === 'true';
  if (live !== key.startsWith('sk_live_')) {
    console.error(JSON.stringify({ event: live ? 'paystack_test_key_refused' : 'paystack_live_key_refused' }));
    throw new PaystackError('unavailable');
  }
  return key;
}

export function paystackDeps(): PaystackDeps {
  return { secretKey: paystackSecret(), fetch, timeoutMs: TIMEOUT_MS };
}
