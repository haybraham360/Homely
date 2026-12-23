// The payment-return Edge Function. verify_jwt is off: Paystack's browser redirect has no key.
import { handler } from './handler.ts';

Deno.serve(handler);
