// settlePayment(reference): the only path to a confirmed booking (docs/08, Paying, step 5).
// Used by the webhook, check-payment (the payment status screen) and, in Phase 8, the reconcile job.
// Safe to run any number of times: confirm_payment() answers already_confirmed the second time.

import type { Transaction } from './paystack.ts';

export type SettleResult =
  | 'confirmed'
  | 'already_confirmed'
  | 'needs_refund'
  | 'amount_mismatch'
  | 'unknown_reference'
  /** An operator is giving this payment back by hand, so it is never confirmed. */
  | 'settled_by_hand'
  /** Paystack's answer may still change (pending, abandoned, or failed: the guest can try another
   * card on the same Paystack page) or it has no such reference yet. */
  | 'not_paid'
  /** Paystack's answer is final and not a payment: reversed. */
  | 'failed';

export type SettleDeps = {
  /** Paystack's verify endpoint. null when Paystack has no such reference. */
  verify: (reference: string) => Promise<Transaction | null>;
  /** confirm_payment() in the database. */
  confirm: (reference: string, amountKobo: number, currency: string, transactionId: string, channel: string | null) => Promise<string>;
  /** Records an event an operator must look at: its name and our payment reference, nothing else. */
  alert: (event: string, reference: string) => void;
};

const FINAL_NOT_PAID = new Set(['reversed']);
const DB_RESULTS = new Set(['confirmed', 'already_confirmed', 'needs_refund', 'amount_mismatch', 'unknown_reference', 'settled_by_hand']);
const ALERTS: Partial<Record<SettleResult, string>> = {
  // Refunds are sent by the send-refunds job (Phase 8); the database has already recorded one.
  needs_refund: 'payment_needs_refund',
  amount_mismatch: 'payment_amount_mismatch',
  unknown_reference: 'payment_unknown_reference',
  // The guest's money is with Paystack and we won't book or refund it: check that someone did.
  settled_by_hand: 'payment_settled_by_hand',
};

export async function settlePayment(deps: SettleDeps, reference: string): Promise<SettleResult> {
  const tx = await deps.verify(reference);
  // Only Paystack's exact word "success" counts. Nothing else touches the booking.
  if (!tx) return 'not_paid';
  if (FINAL_NOT_PAID.has(tx.status)) return 'failed';
  if (tx.status !== 'success') return 'not_paid';

  const result = await deps.confirm(reference, tx.amountKobo, tx.currency, tx.transactionId, tx.channel);
  if (!DB_RESULTS.has(result)) throw new Error('confirm_payment_unexpected_result');
  const settled = result as SettleResult;
  const alert = ALERTS[settled];
  if (alert) deps.alert(alert, reference);
  return settled;
}
