// The refund job and refund messages with their real connections: the Phase 8 database functions
// and Paystack's refund endpoints. Shared by paystack-webhook and jobs.
import type { SupabaseClient } from '@supabase/supabase-js';
import { paystackDeps } from './paystack-env.ts';
import { createRefund, fetchRefund, findRefund } from './paystack.ts';
import { type Claim, refundEvent, sendRefunds } from './refunds.ts';

// Our refund id is a random uuid: it lets an operator find the refund, and is not personal.
const alert = (event: string, refundId: string) =>
  console.error(JSON.stringify({ event, alert: true, refund: refundId }));

function setStatus(admin: SupabaseClient) {
  return async (refundId: string, status: string, providerId: string | null): Promise<string> => {
    const { data, error } = await admin.rpc('set_refund_status', {
      p_refund: refundId,
      p_status: status,
      p_provider_id: providerId,
    });
    if (error || typeof data !== 'string') throw new Error('set_refund_status failed');
    return data;
  };
}

export function liveRefundEvent(admin: SupabaseClient) {
  return (data: Record<string, unknown>) =>
    refundEvent({
      openRefund: async (providerId, transactionReference) => {
        const { data: rows, error } = await admin.rpc('open_refund', {
          p_provider_id: providerId,
          p_transaction_reference: transactionReference,
        });
        if (error || !Array.isArray(rows)) throw new Error('open_refund failed');
        const row = rows[0] as { refund_id: string; provider_id: string | null } | undefined;
        return row ? { refundId: row.refund_id, providerId: row.provider_id } : null;
      },
      fetch: (providerId) => fetchRefund(paystackDeps(), providerId),
      setStatus: setStatus(admin),
      alert,
    }, data);
}

type ClaimRow = {
  refund_id: string;
  transaction_reference: string;
  amount_kobo: number;
  mode: Claim['mode'];
  provider_id: string | null;
  created_at: string;
};

export function liveSendRefunds(admin: SupabaseClient) {
  return () => {
    paystackDeps(); // no usable key: fail before claiming anything
    return sendRefunds({
      claim: async (limit) => {
        const { data, error } = await admin.rpc('claim_refunds', { p_limit: limit });
        if (error || !Array.isArray(data)) throw new Error('claim_refunds failed');
        return (data as ClaimRow[]).map((r) => ({
          refundId: r.refund_id,
          transactionReference: r.transaction_reference,
          amountKobo: r.amount_kobo,
          mode: r.mode,
          providerId: r.provider_id,
          createdAt: r.created_at,
        }));
      },
      sent: async (refundId, providerId) => {
        const { error } = await admin.rpc('refund_sent', { p_refund: refundId, p_provider_id: providerId });
        if (error) throw new Error('refund_sent failed');
      },
      setStatus: setStatus(admin),
      create: (input) => createRefund(paystackDeps(), input),
      find: (look, since) => findRefund(paystackDeps(), look, since),
      fetch: (providerId) => fetchRefund(paystackDeps(), providerId),
      alert,
    });
  };
}
