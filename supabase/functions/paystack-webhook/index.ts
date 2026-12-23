// The paystack-webhook Edge Function: real connections for handler.ts.
// verify_jwt is off: Paystack has no Supabase key. The signature on the raw body is the check.
import { createClient } from '@supabase/supabase-js';
import { paystackDeps, paystackSecret } from '../_shared/paystack-env.ts';
import { verify } from '../_shared/paystack.ts';
import { settlePayment } from '../_shared/settle.ts';
import { keys } from '../_shared/supabase-keys.ts';
import { createHandler } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const secretKey = keys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')[0];
if (!url || !secretKey) throw new Error('paystack-webhook: Supabase URL and key are missing');

const TIMEOUT_MS = 10_000;
const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

const admin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: timedFetch },
});

Deno.serve(
  createHandler({
    secret: () => {
      try {
        return paystackSecret();
      } catch {
        return null;
      }
    },
    saveEvent: async (sha256, event, payload) => {
      const { error } = await admin.from('payment_events')
        .upsert({ body_sha256: sha256, event, payload }, { onConflict: 'body_sha256', ignoreDuplicates: true });
      if (error) throw new Error('save event failed');
      const { data, error: readError } = await admin.from('payment_events')
        .select('processed_at').eq('body_sha256', sha256).single();
      if (readError || !data) throw new Error('read event failed');
      return data.processed_at ? 'processed' : 'pending';
    },
    markProcessed: async (sha256) => {
      const { error } = await admin.from('payment_events')
        .update({ processed_at: new Date().toISOString() }).eq('body_sha256', sha256).is('processed_at', null);
      if (error) throw new Error('mark event failed');
    },
    settle: (reference) =>
      settlePayment({
        verify: (ref) => verify(paystackDeps(), ref),
        confirm: async (ref, amountKobo, currency, transactionId, channel) => {
          const { data, error } = await admin.rpc('confirm_payment', {
            p_reference: ref,
            p_amount_kobo: amountKobo,
            p_currency: currency,
            p_provider_id: transactionId,
            p_channel: channel ?? '',
          });
          if (error || typeof data !== 'string') throw new Error('confirm_payment failed');
          return data;
        },
        alert: (event) => console.error(JSON.stringify({ event, alert: true })),
      }, reference),
  }),
);
