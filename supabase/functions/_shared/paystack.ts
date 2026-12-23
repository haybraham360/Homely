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
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new PaystackError('bad_reply');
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
  const mode = deps.secretKey.startsWith('sk_live_') ? 'live' : 'test';
  if (d.domain !== mode) throw new PaystackError('wrong_mode');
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
