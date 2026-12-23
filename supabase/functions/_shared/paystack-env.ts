// Paystack settings from the function's secrets. Shared by every function that calls Paystack.
// A live key is refused unless ALLOW_LIVE_PAYMENTS is "true" (set only on production): test keys
// only, outside production.
import { PaystackError, type PaystackDeps } from './paystack.ts';

const TIMEOUT_MS = 10_000;

export function paystackSecret(): string {
  const key = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';
  if (!key.startsWith('sk_test_') && !key.startsWith('sk_live_')) {
    console.error(JSON.stringify({ event: 'paystack_not_set_up' }));
    throw new PaystackError('unavailable');
  }
  if (key.startsWith('sk_live_') && Deno.env.get('ALLOW_LIVE_PAYMENTS') !== 'true') {
    console.error(JSON.stringify({ event: 'paystack_live_key_refused' }));
    throw new PaystackError('unavailable');
  }
  return key;
}

export function paystackDeps(): PaystackDeps {
  return { secretKey: paystackSecret(), fetch, timeoutMs: TIMEOUT_MS };
}
