// settlePayment(reference): the only path to a confirmed booking (docs/08, Paying, step 5).
// Used by the webhook, the payment status check and (Phase 8) the reconcile job.
// Safe to run any number of times: confirm_payment() answers already_confirmed the second time.

import type { Transaction } from './paystack.ts';

export type SettleResult =
  | 'confirmed'
  | 'already_confirmed'
  | 'needs_refund'
  | 'amount_mismatch'
  | 'unknown_reference'
  | 'not_paid';

export type SettleDeps = {
  /** Paystack's verify endpoint. null when Paystack has no such reference. */
  verify: (reference: string) => Promise<Transaction | null>;
  /** confirm_payment() in the database. */
  confirm: (reference: string, amountKobo: number, currency: string, transactionId: string, channel: string | null) => Promise<string>;
  /** Records an event an operator must look at. Gets an event name only, never payment details. */
  alert: (event: string) => void;
};

const DB_RESULTS = new Set(['confirmed', 'already_confirmed', 'needs_refund', 'amount_mismatch', 'unknown_reference']);
const ALERTS: Partial<Record<SettleResult, string>> = {
  // Refunds are sent by the send-refunds job (Phase 8); the database has already recorded one.
  needs_refund: 'payment_needs_refund',
  amount_mismatch: 'payment_amount_mismatch',
  unknown_reference: 'payment_unknown_reference',
};

export async function settlePayment(deps: SettleDeps, reference: string): Promise<SettleResult> {
  const tx = await deps.verify(reference);
  // Only Paystack's exact word "success" counts. Anything else may still change, so nothing is touched.
  if (!tx || tx.status !== 'success') return 'not_paid';

  const result = await deps.confirm(reference, tx.amountKobo, tx.currency, tx.transactionId, tx.channel);
  if (!DB_RESULTS.has(result)) throw new Error('confirm_payment_unexpected_result');
  const settled = result as SettleResult;
  const alert = ALERTS[settled];
  if (alert) deps.alert(alert);
  return settled;
}
