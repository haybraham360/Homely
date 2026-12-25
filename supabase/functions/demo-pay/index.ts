// The demo-pay Edge Function: real connections for handler.ts. verify_jwt is off, as for the others:
// handler.ts checks the publishable key itself.
import { demoDatabase } from '../_shared/demo-paystack-live.ts';
import { onlineDemo } from '../_shared/paystack-env.ts';
import { keys } from '../_shared/supabase-keys.ts';
import { forWebApp } from '../_shared/web-app.ts';
import { createHandler } from './handler.ts';

const publishableKeys = keys('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY');
if (publishableKeys.length === 0) throw new Error('demo-pay: Supabase keys are missing');
const db = demoDatabase();

Deno.serve(
  forWebApp(createHandler({
    publishableKeys,
    on: () => {
      try {
        return onlineDemo() !== null;
      } catch {
        return false;
      }
    },
    read: async (reference) => {
      const { data, error } = await db.from('demo_payments')
        .select('status, amount_kobo, callback_url').eq('reference', reference).maybeSingle();
      if (error) throw new Error('read failed');
      return data && { status: data.status, amountKobo: data.amount_kobo, callbackUrl: data.callback_url };
    },
    answer: async (reference, paid) => {
      const { error } = await db.rpc('answer_demo_payment', { p_reference: reference, p_paid: paid });
      if (error) throw new Error('answer failed');
    },
  })),
);
