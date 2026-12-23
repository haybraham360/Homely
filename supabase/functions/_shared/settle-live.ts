// settlePayment() with its real connections: Paystack's verify endpoint and confirm_payment().
// Shared by paystack-webhook and check-payment, so both settle a payment the same way.
import type { SupabaseClient } from '@supabase/supabase-js';
import { paystackDeps } from './paystack-env.ts';
import { verify } from './paystack.ts';
import { type SettleResult, settlePayment } from './settle.ts';

export function liveSettle(admin: SupabaseClient): (reference: string) => Promise<SettleResult> {
  return async (reference) => {
    const result = await settlePayment({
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
      // The reference is our own random id: it lets an operator find the payment, and is not personal.
      alert: (event, ref) => console.error(JSON.stringify({ event, alert: true, reference: ref })),
    }, reference);
    // Paystack's answer is final: close the payment so it isn't checked again. Never confirms anything.
    if (result === 'failed') {
      const { error } = await admin.from('payments').update({ status: 'failed' })
        .eq('reference', reference).eq('status', 'initialized');
      if (error) throw new Error('mark payment failed');
    }
    return result;
  };
}
