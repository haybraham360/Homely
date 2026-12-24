// create-booking (docs/05, docs/08 Paying): holds the dates, records a payment and starts Paystack.
// The person comes only from their session. Prices come only from the database: the app's
// expected total is compared, never charged. Nothing about the person or payment is logged.
import { z } from 'zod';
import { isIsoDate } from '../_shared/dates.ts';
import type { StartInput } from '../_shared/paystack.ts';

const HOUR = 3600;
const ATTEMPTS_PER_HOUR = 10;

/** A refusal raised by create_booking() or start_payment(), by its code. */
export class BookingRefusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export type Hold = { id: string; hold_expires_at: string; total_kobo: number };

export type BookingInput = z.infer<typeof Input>;

export type CreateBookingDeps = {
  publishableKeys: string[];
  /** The person for a session token, or null when it isn't a valid sign-in. */
  readUser: (token: string) => Promise<{ id: string; email: string | null } | null>;
  hitRateLimit: (bucket: string, windowSeconds: number, max: number) => Promise<boolean>;
  /** Whether a usable Paystack key is set up. Checked before any dates are held. */
  paymentsReady: () => boolean;
  /** create_booking(). Throws BookingRefusal with the database's code. */
  createBooking: (userId: string, input: BookingInput) => Promise<Hold>;
  /** start_payment(). Returns the amount to charge. Throws BookingRefusal. */
  startPayment: (bookingId: string, userId: string, reference: string) => Promise<number>;
  /** Paystack initialize. */
  initialize: (input: StartInput) => Promise<{ authorizationUrl: string }>;
  newReference: () => string;
  callbackUrl: (bookingId: string, web: boolean) => string;
};

const isoDate = z.string().refine(isIsoDate);
const Input = z.object({
  listing_id: z.uuid(),
  check_in: isoDate,
  check_out: isoDate,
  guests: z.number().int().min(1).max(50),
  expected_total_kobo: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  /** Paying in the web version: go back there afterwards, not to the phone app. */
  web: z.boolean().optional(),
});

/** Refusals from holding the dates, passed on as they are (docs/05). */
const HOLD_REFUSALS = new Set([
  'dates_unavailable', 'invalid_dates', 'invalid_nights', 'too_many_guests', 'own_listing',
  'listing_unavailable', 'bookings_paused',
]);

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function error(status: number, code: string, extra: Record<string, unknown> = {}): Response {
  return reply(status, { error: { code, ...extra } });
}

function log(event: string) {
  console.error(JSON.stringify({ event }));
}

export function createHandler(deps: CreateBookingDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return error(405, 'invalid_request');
    const apikey = req.headers.get('apikey') ?? '';
    if (!apikey || !deps.publishableKeys.includes(apikey)) return error(401, 'invalid_request');
    const auth = req.headers.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return error(401, 'not_signed_in');

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return error(400, 'invalid_request');
    }
    const parsed = Input.safeParse(raw);
    if (!parsed.success) return error(400, 'invalid_request');
    const input = parsed.data;

    try {
      const user = await deps.readUser(token);
      if (!user) return error(401, 'not_signed_in');
      if (!(await deps.hitRateLimit(`create-booking:${user.id}`, HOUR, ATTEMPTS_PER_HOUR))) {
        return error(429, 'rate_limited');
      }

      // Nothing is held unless the payment can start: Paystack needs an email and a usable key.
      if (!user.email || !deps.paymentsReady()) {
        log(user.email ? 'create_booking_payments_not_ready' : 'create_booking_no_email');
        return error(503, 'payment_unavailable');
      }

      const hold = await deps.createBooking(user.id, input);
      if (hold.total_kobo !== input.expected_total_kobo) {
        // The hold stays, so the guest can look at the new total and pay without losing the dates.
        return error(409, 'price_changed', { total_kobo: hold.total_kobo });
      }

      const reference = deps.newReference();
      const amountKobo = await deps.startPayment(hold.id, user.id, reference);
      const { authorizationUrl } = await deps.initialize({
        email: user.email,
        amountKobo,
        reference,
        callbackUrl: deps.callbackUrl(hold.id, input.web === true),
        bookingId: hold.id,
      });
      return reply(200, {
        booking_id: hold.id,
        hold_expires_at: hold.hold_expires_at,
        total_kobo: amountKobo,
        authorization_url: authorizationUrl,
      });
    } catch (e) {
      if (e instanceof BookingRefusal) {
        if (HOLD_REFUSALS.has(e.code)) return error(409, e.code);
        if (e.code === 'account_not_found') return error(401, 'not_signed_in');
        // hold_ended / booking_not_found: the hold went in the moment between holding and paying.
        log('create_booking_hold_gone');
        return error(503, 'payment_unavailable');
      }
      log('create_booking_failed');
      return error(503, 'payment_unavailable');
    }
  };
}
