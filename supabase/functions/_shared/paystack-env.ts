// Paystack settings from the function's secrets. Shared by every function that calls Paystack.
// With ALLOW_LIVE_PAYMENTS "true" (production only) only a live key is accepted; otherwise only a
// test key. A key of the wrong kind stops payments rather than taking test cards for real stays.
import { demoFetch } from './demo-paystack.ts';
import { demoBooks } from './demo-paystack-live.ts';
import { PaystackError, type PaystackDeps } from './paystack.ts';
import { webAppAddress } from './web-app.ts';

const TIMEOUT_MS = 10_000;
const PAYSTACK = 'https://api.paystack.co';
export const DEMO_KEY = 'sk_test_homely_demo';

function refuseDemo(): never {
  console.error(JSON.stringify({ event: 'paystack_demo_refused' }));
  throw new PaystackError('unavailable');
}

/**
 * The online demo (docs/13): our own functions answer in Paystack's place, for sample stays only,
 * and the guest "pays" on the web app's page. Its address when on, null when off. Turned on
 * together with anything that belongs to real payments, payments stop.
 */
export function onlineDemo(): string | null {
  if (Deno.env.get('DEMO_PAYMENTS') !== 'true') return null;
  const web = webAppAddress();
  if (
    !web || Deno.env.get('PAYSTACK_SECRET_KEY') !== DEMO_KEY || Deno.env.get('ALLOW_LIVE_PAYMENTS') === 'true' ||
    Deno.env.get('PAYSTACK_DEMO_URL')
  ) refuseDemo();
  return web;
}

/**
 * `npm run demo` answers in Paystack's place, on the owner's own computer (docs/13). Null when it is
 * off. If it is on anywhere else, payments stop: a hosted project always has an https address.
 */
function demoAddress(key: string): string | null {
  const address = Deno.env.get('PAYSTACK_DEMO_URL');
  if (!address && key !== DEMO_KEY) return null;
  const here = (Deno.env.get('SUPABASE_URL') ?? '').startsWith('http://');
  if (
    !here || key !== DEMO_KEY || Deno.env.get('ALLOW_LIVE_PAYMENTS') === 'true' ||
    !/^http:\/\/host\.docker\.internal:\d+$/.test(address ?? '')
  ) refuseDemo();
  return address!;
}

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
  if (!onlineDemo()) demoAddress(key);
  return key;
}

export function paystackDeps(): PaystackDeps {
  const secretKey = paystackSecret();
  const web = onlineDemo();
  if (web) {
    return { secretKey, fetch: demoFetch(demoBooks(), `${web}/pretend-payment`), timeoutMs: TIMEOUT_MS, demo: true };
  }
  const demo = demoAddress(secretKey);
  if (!demo) return { secretKey, fetch, timeoutMs: TIMEOUT_MS };
  return {
    secretKey,
    fetch: (input, init) => fetch(String(input).replace(PAYSTACK, demo), init),
    timeoutMs: TIMEOUT_MS,
    demo: true,
  };
}
