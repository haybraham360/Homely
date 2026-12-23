// check-payment (docs/13): the payment status screen asks the server to read the guest's own
// unpaid payments back from Paystack, so a booking is confirmed even when the webhook never
// arrives. It runs settlePayment(), the only path to a confirmed booking; the app reports nothing.
import { z } from 'zod';
import type { SettleResult } from '../_shared/settle.ts';

const HOUR = 3600;
const CHECKS_PER_HOUR = 60;

export type CheckDeps = {
  publishableKeys: string[];
  readUser: (token: string) => Promise<string | null>;
  hitRateLimit: (bucket: string, windowSeconds: number, max: number) => Promise<boolean>;
  /** References of unpaid payments for this person's own booking, newest first; null if not theirs. */
  unpaidReferences: (bookingId: string, userId: string) => Promise<string[] | null>;
  settle: (reference: string) => Promise<SettleResult>;
};

const Input = z.object({ booking_id: z.uuid() });

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
const error = (status: number, code: string) => reply(status, { error: { code } });

export function createHandler(deps: CheckDeps) {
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

    try {
      const userId = await deps.readUser(token);
      if (!userId) return error(401, 'not_signed_in');
      if (!(await deps.hitRateLimit(`check-payment:${userId}`, HOUR, CHECKS_PER_HOUR))) {
        return error(429, 'rate_limited');
      }
      const references = await deps.unpaidReferences(parsed.data.booking_id, userId);
      if (references === null) return error(404, 'booking_not_found');
      let checked = 0;
      for (const reference of references) {
        checked++;
        const result = await deps.settle(reference);
        if (result === 'confirmed' || result === 'already_confirmed') break;
      }
      return reply(200, { checked });
    } catch {
      console.error(JSON.stringify({ event: 'check_payment_failed' }));
      return error(503, 'unavailable');
    }
  };
}
