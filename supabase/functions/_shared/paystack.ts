// Paystack: start a payment, read a transaction back, and check a webhook's signature.
// Amounts are integer kobo. Nothing here logs keys, bodies or payment details.
// The answer from verify() is the only thing that may confirm a booking (docs/08).

const BASE = 'https://api.paystack.co';
/** Paystack allows only letters, digits, '-', '.' and '=' in a reference. */
const REFERENCE = /^[A-Za-z0-9.=-]{1,100}$/;

export type PaystackDeps = {
  secretKey: string;
  fetch: typeof fetch;
  /** Every call is given up on after this long. */
  timeoutMs: number;
  /** Pretend payments only: with `npm run demo` the page is on the home network, so it isn't https. */
  demo?: boolean;
};

export type FailReason = 'bad_amount' | 'bad_reference' | 'refused' | 'bad_reply' | 'unavailable' | 'wrong_mode';

export class PaystackError extends Error {
  constructor(readonly reason: FailReason) {
    super(`paystack_${reason}`);
  }
}

export type Transaction = {
  /** Paystack's word for the state, e.g. success, abandoned, failed, ongoing, pending, reversed. */
  status: string;
  amountKobo: number;
  currency: string;
  reference: string;
  transactionId: string;
  channel: string | null;
  paidAt: string | null;
};

type Reply = { httpStatus: number; body: unknown };

async function call(deps: PaystackDeps, path: string, init: { method: string; body?: unknown }): Promise<Reply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
  try {
    const res = await deps.fetch(`${BASE}${path}`, {
      method: init.method,
      headers: { authorization: `Bearer ${deps.secretKey}`, 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { httpStatus: res.status, body };
  } catch {
    throw new PaystackError('unavailable');
  } finally {
    clearTimeout(timer);
  }
}

function record(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function wholeKobo(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
}

export type StartInput = {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  bookingId: string;
};

/** Starts a payment. Returns the Paystack page the guest pays on. */
export async function initialize(deps: PaystackDeps, input: StartInput): Promise<{ authorizationUrl: string }> {
  if (!wholeKobo(input.amountKobo)) throw new PaystackError('bad_amount');
  if (!REFERENCE.test(input.reference)) throw new PaystackError('bad_reference');
  const r = await call(deps, '/transaction/initialize', {
    method: 'POST',
    body: {
      email: input.email,
      amount: String(input.amountKobo), // docs/08: kobo, as a string
      currency: 'NGN',
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: { booking_id: input.bookingId },
    },
  });
  if (r.httpStatus >= 500) throw new PaystackError('unavailable');
  const body = record(r.body);
  if (r.httpStatus !== 200 || body?.status !== true) throw new PaystackError('refused');
  const url = record(body.data)?.authorization_url;
  if (typeof url !== 'string' || !(deps.demo ? /^https?:\/\// : /^https:\/\//).test(url)) throw new PaystackError('bad_reply');
  return { authorizationUrl: url };
}

/** Reads a transaction back from Paystack. Returns null when Paystack has no such reference. */
export async function verify(deps: PaystackDeps, reference: string): Promise<Transaction | null> {
  if (!REFERENCE.test(reference)) throw new PaystackError('bad_reference');
  const r = await call(deps, `/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
  if (r.httpStatus >= 500) throw new PaystackError('unavailable');
  const body = record(r.body);
  // Paystack may answer an unknown reference with 404 or with 400 "Transaction reference not found".
  if (r.httpStatus === 404) return null;
  if (r.httpStatus === 400 && typeof body?.message === 'string' && /not found/i.test(body.message)) return null;
  if (r.httpStatus !== 200 || body?.status !== true) throw new PaystackError('refused');
  const d = record(body.data);
  if (
    !d || typeof d.status !== 'string' || !wholeKobo(d.amount) || typeof d.currency !== 'string' ||
    d.reference !== reference || (typeof d.id !== 'number' && typeof d.id !== 'string')
  ) {
    throw new PaystackError('bad_reply');
  }
  // A test payment never counts for a live key, nor a live one for a test key.
  if (d.domain !== keyMode(deps)) throw new PaystackError('wrong_mode');
  return {
    status: d.status,
    amountKobo: d.amount,
    currency: d.currency,
    reference,
    transactionId: String(d.id),
    channel: typeof d.channel === 'string' ? d.channel : null,
    paidAt: typeof d.paid_at === 'string' ? d.paid_at : null,
  };
}

// ───────────── Refunds (docs/08, docs/13) ─────────────
// Paystack's refund API takes no reference of ours, so our refund id goes in merchant_note.
// After a lost answer, findRefund() looks for that note before anything is sent again.

export type OurRefundStatus = 'processing' | 'processed' | 'failed' | 'needs_attention';
export type RefundState = { providerId: string; status: OurRefundStatus };

/** Paystack's refund states, mapped onto ours. Anything else is still in progress. */
export function refundStatus(paystack: string): OurRefundStatus {
  if (paystack === 'processed') return 'processed';
  if (paystack === 'failed') return 'failed';
  if (paystack === 'needs-attention') return 'needs_attention';
  return 'processing';
}

export function refundNote(refundId: string): string {
  return `homely-refund:${refundId}`;
}

function keyMode(deps: PaystackDeps): 'live' | 'test' {
  return deps.secretKey.startsWith('sk_live_') ? 'live' : 'test';
}

function refundState(deps: PaystackDeps, d: Record<string, unknown> | null): RefundState {
  if (!d || (typeof d.id !== 'number' && typeof d.id !== 'string') || typeof d.status !== 'string') {
    throw new PaystackError('bad_reply');
  }
  if (d.domain !== undefined && d.domain !== keyMode(deps)) throw new PaystackError('wrong_mode');
  return { providerId: String(d.id), status: refundStatus(d.status) };
}

export type RefundInput = { transactionReference: string; amountKobo: number; refundId: string };

/**
 * Asks Paystack to refund. 'refused' means Paystack said no. 'unavailable' or 'bad_reply' mean
 * the outcome is unknown: the refund may exist, so it must be looked up, never resent blindly.
 */
export async function createRefund(deps: PaystackDeps, input: RefundInput): Promise<RefundState> {
  if (!wholeKobo(input.amountKobo)) throw new PaystackError('bad_amount');
  if (!REFERENCE.test(input.transactionReference)) throw new PaystackError('bad_reference');
  const r = await call(deps, '/refund', {
    method: 'POST',
    body: {
      transaction: input.transactionReference,
      amount: input.amountKobo,
      currency: 'NGN',
      merchant_note: refundNote(input.refundId),
    },
  });
  const body = record(r.body);
  if ([400, 404, 422].includes(r.httpStatus)) throw new PaystackError('refused');
  // Anything else (a bad key, too many requests, a server error) is not Paystack's word on this refund.
  if (r.httpStatus !== 200 && r.httpStatus !== 201) throw new PaystackError('unavailable');
  if (body?.status !== true) throw new PaystackError('bad_reply');
  return refundState(deps, record(body.data));
}

const MOST_PAGES = 10;

export type RefundLookup = { refundId: string; transactionReference: string };

/**
 * Looks through refunds made since `since` for one carrying our refund id. Null only when
 * Paystack's full list shows no refund of this payment; any doubt throws, so nothing is resent.
 */
export async function findRefund(deps: PaystackDeps, look: RefundLookup, since: string): Promise<RefundState | null> {
  const note = refundNote(look.refundId);
  let samePayment = false;
  for (let page = 1; page <= MOST_PAGES; page++) {
    const query = new URLSearchParams({ from: since, perPage: '100', page: String(page) });
    const r = await call(deps, `/refund?${query}`, { method: 'GET' });
    if (r.httpStatus !== 200) throw new PaystackError('unavailable');
    const body = record(r.body);
    const pageCount = record(body?.meta)?.pageCount;
    if (body?.status !== true || !Array.isArray(body.data) || typeof pageCount !== 'number') {
      throw new PaystackError('bad_reply');
    }
    for (const item of body.data) {
      const d = record(item);
      if (d?.merchant_note === note) return refundState(deps, d);
      // An entry that doesn't say which payment it is for could be ours.
      if (typeof d?.transaction_reference !== 'string') throw new PaystackError('bad_reply');
      if (d.transaction_reference === look.transactionReference) samePayment = true;
    }
    if (page >= pageCount) {
      // A refund of this payment without our note: made by hand, or the note was lost.
      if (samePayment) throw new PaystackError('bad_reply');
      return null;
    }
  }
  throw new PaystackError('unavailable'); // more pages than we read
}

/** Reads one refund by Paystack's id. */
export async function fetchRefund(deps: PaystackDeps, providerId: string): Promise<RefundState> {
  if (!/^[0-9]{1,20}$/.test(providerId)) throw new PaystackError('bad_reference');
  const r = await call(deps, `/refund/${providerId}`, { method: 'GET' });
  if (r.httpStatus >= 500) throw new PaystackError('unavailable');
  const body = record(r.body);
  if (r.httpStatus !== 200 || body?.status !== true) throw new PaystackError('refused');
  return refundState(deps, record(body.data));
}

/**
 * The x-paystack-signature check: HMAC SHA-512 of the exact raw body with the secret key, as hex.
 * Compared in constant time. The newer Paystack-Signature header is planned for later (docs/13).
 */
export async function checkSignature(rawBody: string, signature: string | null, secret: string): Promise<boolean> {
  if (!secret || !signature) return false;
  const given = signature.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(given)) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
