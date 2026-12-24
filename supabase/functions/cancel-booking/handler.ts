// cancel-booking (docs/05, docs/08 Cancelling). With preview: true, returns the refund without
// cancelling. The refund is worked out in one SQL function, so the preview and the real cancel
// can't disagree. The refund itself is sent by the send-refunds job.
import { z } from 'zod';

const HOUR = 3600;
const TRIES_PER_HOUR = 30;

/** The refund in kobo and the booking's status now, or the database's reason for refusing. */
export type CancelAnswer = { refundKobo: number; status: string } | { refusal: string };

export type CancelDeps = {
  publishableKeys: string[];
  readUser: (token: string) => Promise<string | null>;
  hitRateLimit: (bucket: string, windowSeconds: number, max: number) => Promise<boolean>;
  /** The booking's status, for the guest who booked or an operator. Hosts ask an operator (docs/08): null. */
  bookingStatus: (bookingId: string, userId: string) => Promise<string | null>;
  preview: (bookingId: string, userId: string) => Promise<CancelAnswer>;
  /** Refuses with refund_changed if the refund is no longer the one the person was shown. */
  cancel: (bookingId: string, userId: string, expectedRefundKobo: number) => Promise<CancelAnswer>;
};

const Input = z.discriminatedUnion('preview', [
  z.object({ booking_id: z.uuid(), preview: z.literal(true) }),
  z.object({
    booking_id: z.uuid(),
    preview: z.literal(false),
    expected_refund_kobo: z.number().int().nonnegative(),
  }),
]);

const REFUSALS: Record<string, [number, string]> = {
  refund_changed: [409, 'refund_changed'],
  cannot_cancel: [409, 'cannot_cancel'],
  booking_not_found: [404, 'booking_not_found'],
  account_not_found: [401, 'not_signed_in'],
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
const error = (status: number, code: string) => reply(status, { error: { code } });

export function createHandler(deps: CancelDeps) {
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
    const bookingId = input.booking_id;

    try {
      const userId = await deps.readUser(token);
      if (!userId) return error(401, 'not_signed_in');
      if (!(await deps.hitRateLimit(`cancel-booking:${userId}`, HOUR, TRIES_PER_HOUR))) {
        return error(429, 'rate_limited');
      }
      const status = await deps.bookingStatus(bookingId, userId);
      if (status === null) return error(404, 'booking_not_found');
      // An unpaid hold just runs out. Previewing one could end in cancelling a stay paid for since.
      if (status === 'held') return error(409, 'cannot_cancel');
      const answer = await (input.preview
        ? deps.preview(bookingId, userId)
        : deps.cancel(bookingId, userId, input.expected_refund_kobo));
      if ('refusal' in answer) {
        const known = REFUSALS[answer.refusal];
        if (known) return error(...known);
        console.error(JSON.stringify({ event: 'cancel_booking_failed' }));
        return error(503, 'unavailable');
      }
      return reply(200, { refund_kobo: answer.refundKobo, status: answer.status });
    } catch {
      console.error(JSON.stringify({ event: 'cancel_booking_failed' }));
      return error(503, 'unavailable');
    }
  };
}
