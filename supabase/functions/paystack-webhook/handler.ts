// paystack-webhook (docs/05, docs/08 Webhook). Paystack calls this; there is no person.
// 1. Read the raw body before parsing it; check x-paystack-signature on it (docs/13).
// 2. Save the event by the SHA-256 of its body. Already done: answer 200.
// 3. Handle it, mark it done, answer 200. Any failure: 500, and Paystack tries again.
// Events can arrive twice, late or out of order: every step is safe to repeat.
// Nothing from the body is logged.
import { checkSignature } from '../_shared/paystack.ts';
import type { SettleResult } from '../_shared/settle.ts';

const MAX_BODY_BYTES = 256 * 1024;
const REFERENCE = /^[A-Za-z0-9.=-]{1,100}$/;

export type WebhookDeps = {
  /** The Paystack secret key, or null when it isn't set up. */
  secret: () => string | null;
  /** Saves the event once. 'processed' when it was already handled. */
  saveEvent: (sha256: string, event: string, payload: unknown) => Promise<'new' | 'pending' | 'processed'>;
  markProcessed: (sha256: string) => Promise<void>;
  settle: (reference: string) => Promise<SettleResult>;
  /** Applies a refund message to our refund. 'unknown' when it matches none yet. */
  refundEvent: (event: string, data: Record<string, unknown>) => Promise<'updated' | 'unchanged' | 'unknown'>;
};

function status(code: number): Response {
  return new Response(null, { status: code });
}

function log(event: string) {
  console.error(JSON.stringify({ event }));
}

// Kept events hold only what settling and refunds need (docs/10 "Collect only", docs/13):
// never the card token, customer details, IP address, page log, metadata or bank details.
const CHARGE_FIELDS = ['id', 'reference', 'status', 'amount', 'currency', 'paid_at', 'channel', 'domain'];
const REFUND_FIELDS = ['id', 'status', 'transaction_reference', 'refund_reference', 'amount', 'currency', 'domain', 'merchant_note'];

function pick(data: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (f in data) out[f] = data[f];
  return out;
}

function keptPart(event: string, data: unknown): Record<string, unknown> {
  const fields = event.startsWith('charge.') ? CHARGE_FIELDS : event.startsWith('refund.') ? REFUND_FIELDS : null;
  if (!fields || data === null || typeof data !== 'object' || Array.isArray(data)) return { event };
  return { event, data: pick(data as Record<string, unknown>, fields) };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Reads the body in pieces and stops as soon as it passes the limit, with or without a length header. */
async function readLimited(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return new TextDecoder().decode(bytes);
}

export function createHandler(deps: WebhookDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return status(405);
    try {
      const raw = await readLimited(req);
      if (raw === null) return status(413);
      const secret = deps.secret();
      if (!secret || !(await checkSignature(raw, req.headers.get('x-paystack-signature'), secret))) {
        log('webhook_bad_signature');
        return status(401);
      }

      let payload: unknown;
      try {
        payload = JSON.parse(raw);
      } catch {
        return status(400);
      }
      const body = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : null;
      if (!body || typeof body.event !== 'string') return status(400);
      const event = body.event;

      const sha = await sha256Hex(raw);
      if ((await deps.saveEvent(sha, event, keptPart(event, body.data))) === 'processed') return status(200);

      if (event === 'charge.success') {
        const data = body.data as Record<string, unknown> | null | undefined;
        const reference = data && typeof data === 'object' ? data.reference : undefined;
        if (typeof reference !== 'string' || !REFERENCE.test(reference)) {
          log('webhook_charge_without_reference');
          await deps.markProcessed(sha);
          return status(200);
        }
        const result = await deps.settle(reference);
        // Paystack reported success but its verify endpoint doesn't yet: let Paystack try again.
        // A final answer (failed, reversed) is marked done below like any other.
        if (result === 'not_paid') {
          log('webhook_charge_not_yet_verified');
          return status(500);
        }
        await deps.markProcessed(sha);
        return status(200);
      }

      // A refund message for a refund we can't match yet stays unfinished; the send-refunds job
      // tries saved, unfinished refund messages again (docs/13). Out of order is fine: a processed
      // or failed refund never moves back.
      if (event.startsWith('refund.')) {
        const data = body.data !== null && typeof body.data === 'object' && !Array.isArray(body.data)
          ? (body.data as Record<string, unknown>)
          : {};
        if ((await deps.refundEvent(event, data)) === 'unknown') {
          log('webhook_refund_not_matched');
          return status(200);
        }
        await deps.markProcessed(sha);
        return status(200);
      }

      await deps.markProcessed(sha);
      return status(200);
    } catch {
      log('webhook_failed');
      return status(500);
    }
  };
}
