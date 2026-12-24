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
  /** The guest who booked, or an operator. Hosts ask an operator (docs/08), so they get false. */
  mayCancel: (bookingId: string, userId: string) => Promise<boolean>;
  preview: (bookingId: string, userId: string) => Promise<CancelAnswer>;
  cancel: (bookingId: string, userId: string) => Promise<CancelAnswer>;
};

const Input = z.object({ booking_id: z.uuid(), preview: z.boolean() });

const REFUSALS: Record<string, [number, string]> = {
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
    const { booking_id: bookingId, preview } = parsed.data;

    try {
      const userId = await deps.readUser(token);
      if (!userId) return error(401, 'not_signed_in');
      if (!(await deps.hitRateLimit(`cancel-booking:${userId}`, HOUR, TRIES_PER_HOUR))) {
        return error(429, 'rate_limited');
      }
      if (!(await deps.mayCancel(bookingId, userId))) return error(404, 'booking_not_found');
      const answer = await (preview ? deps.preview(bookingId, userId) : deps.cancel(bookingId, userId));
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
