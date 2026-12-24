// The payment-return Edge Function. verify_jwt is off: Paystack's browser redirect has no key.
import { webAppAddress } from '../_shared/web-app.ts';
import { handler } from './handler.ts';

const web = webAppAddress();
Deno.serve((req) => handler(req, web));
