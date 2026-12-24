// The send-refunds job and Paystack's refund messages (docs/08 Refunds, docs/13).
// The database decides which refunds to work on (claim_refunds), so two jobs never share one.
// After a lost answer a refund is looked up at Paystack before anything is sent again.
// Logs and alerts carry only an event name and our refund id (random, not personal).
import { type OurRefundStatus, PaystackError, type RefundInput, type RefundLookup, type RefundState } from './paystack.ts';

export type Claim = {
  refundId: string;
  /** Our payment reference, which Paystack knows the transaction by. */
  transactionReference: string;
  amountKobo: number;
  /** 'look': find it, but never send it. 'stuck': the database has already set it to needs_attention. */
  mode: 'send' | 'find' | 'look' | 'check' | 'stuck';
  providerId: string | null;
  createdAt: string;
};

type SetStatus = (refundId: string, status: OurRefundStatus, providerId: string | null) => Promise<string>;

export type RefundJobDeps = {
  claim: (limit: number) => Promise<Claim[]>;
  sent: (refundId: string, providerId: string) => Promise<void>;
  setStatus: SetStatus;
  create: (input: RefundInput) => Promise<RefundState>;
  find: (look: RefundLookup, since: string) => Promise<RefundState | null>;
  fetch: (providerId: string) => Promise<RefundState>;
  alert: (event: string, refundId: string) => void;
};

export type RefundJobResult = {
  claimed: number;
  sent: number;
  found: number;
  checked: number;
  refused: number;
  stuck: number;
  unknown: number;
  errors: number;
};

/** Our clock and Paystack's may differ a little. */
const CLOCK_SLACK_MS = 60 * 60_000;

async function record(
  deps: { setStatus: SetStatus; alert: (event: string, refundId: string) => void },
  refundId: string,
  status: OurRefundStatus,
  providerId: string | null,
): Promise<string> {
  const result = await deps.setStatus(refundId, status, providerId);
  if (result === 'updated' && status === 'failed') deps.alert('refund_failed', refundId);
  if (result === 'updated' && status === 'needs_attention') deps.alert('refund_needs_attention', refundId);
  if (result === 'mismatch') deps.alert('refund_mismatch', refundId);
  return result;
}

/** Paystack has the refund: keep its id, and its state if it is already past processing. */
async function keep(deps: RefundJobDeps, refundId: string, state: RefundState) {
  await deps.sent(refundId, state.providerId);
  if (state.status !== 'processing') await record(deps, refundId, state.status, state.providerId);
}

async function send(deps: RefundJobDeps, c: Claim, out: RefundJobResult) {
  let state: RefundState;
  try {
    state = await deps.create({ transactionReference: c.transactionReference, amountKobo: c.amountKobo, refundId: c.refundId });
  } catch (e) {
    if (e instanceof PaystackError && (e.reason === 'refused' || e.reason === 'bad_amount' || e.reason === 'bad_reference')) {
      // Not 'failed', which is final: an operator can still sort it out.
      await deps.setStatus(c.refundId, 'needs_attention', null);
      deps.alert('refund_refused', c.refundId);
      out.refused++;
      return;
    }
    // Outcome unknown: the refund stays claimed, and is looked up (never resent) in 15 minutes.
    if (e instanceof PaystackError && e.reason === 'wrong_mode') deps.alert('refund_wrong_mode', c.refundId);
    out.unknown++;
    return;
  }
  await keep(deps, c.refundId, state);
  out.sent++;
}

export async function sendRefunds(deps: RefundJobDeps, limit = 10): Promise<RefundJobResult> {
  const out: RefundJobResult = { claimed: 0, sent: 0, found: 0, checked: 0, refused: 0, stuck: 0, unknown: 0, errors: 0 };
  const claims = await deps.claim(limit);
  out.claimed = claims.length;
  for (const c of claims) {
    try {
      if (c.mode === 'stuck') {
        deps.alert('refund_stuck', c.refundId);
        out.stuck++;
      } else if (c.mode === 'send') {
        await send(deps, c, out);
      } else if (c.mode === 'find' || c.mode === 'look') {
        let found: RefundState | null;
        try {
          found = await deps.find(
            { refundId: c.refundId, transactionReference: c.transactionReference },
            new Date(Date.parse(c.createdAt) - CLOCK_SLACK_MS).toISOString(),
          );
        } catch {
          out.unknown++;
          continue;
        }
        if (found) {
          await keep(deps, c.refundId, found);
          out.found++;
        } else if (c.mode === 'find') {
          await send(deps, c, out);
        }
      } else if (c.providerId) {
        let state: RefundState;
        try {
          state = await deps.fetch(c.providerId);
        } catch {
          out.unknown++;
          continue;
        }
        await record(deps, c.refundId, state.status, state.providerId);
        out.checked++;
      }
    } catch {
      out.errors++;
    }
  }
  return out;
}

// ───────────── Paystack's refund messages ─────────────

export type RefundEventDeps = {
  /** Our sent, unfinished refund for this message. providerId is null while its sending is unknown. */
  openRefund: (
    providerId: string | null,
    transactionReference: string | null,
  ) => Promise<{ refundId: string; providerId: string | null } | null>;
  fetch: (providerId: string) => Promise<RefundState>;
  setStatus: SetStatus;
  alert: (event: string, refundId: string) => void;
};

/**
 * A refund message is only a prompt: our refund is read back from Paystack by the id we stored,
 * as verify does for payments. So a message about a refund made by hand can't change ours.
 * 'unknown': our refund was sent but its id isn't known yet, so try the message again later.
 */
export async function refundEvent(
  deps: RefundEventDeps,
  data: Record<string, unknown>,
): Promise<'updated' | 'unchanged' | 'unknown'> {
  const providerId = typeof data.id === 'number' || typeof data.id === 'string' ? String(data.id) : null;
  const reference = typeof data.transaction_reference === 'string' ? data.transaction_reference : null;
  const ours = await deps.openRefund(providerId, reference);
  if (!ours) return 'unchanged';
  if (!ours.providerId) return 'unknown';
  const state = await deps.fetch(ours.providerId);
  return (await record(deps, ours.refundId, state.status, state.providerId)) === 'updated' ? 'updated' : 'unchanged';
}
