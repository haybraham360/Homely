// The cancel-booking Edge Function: real connections for handler.ts.
// verify_jwt is off, as for create-booking: handler.ts checks the key and reads the session itself.
import { createClient } from '@supabase/supabase-js';
import { keys } from '../_shared/supabase-keys.ts';
import { forWebApp } from '../_shared/web-app.ts';
import { type CancelAnswer, createHandler } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const secretKey = keys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')[0];
const publishableKeys = keys('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY');
if (!url || !secretKey || publishableKeys.length === 0) {
  throw new Error('cancel-booking: Supabase URL and keys are missing');
}

const TIMEOUT_MS = 10_000;
const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

const admin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: timedFetch },
});

/** The codes cancel_preview() and cancel_booking() raise on purpose. */
const REFUSALS = new Set([
  'refund_changed', 'cannot_cancel', 'booking_not_found', 'account_not_found', 'payment_not_found',
]);

async function ask(
  fn: 'cancel_preview' | 'cancel_booking',
  bookingId: string,
  userId: string,
  more: { p_expected_refund_kobo?: number } = {},
): Promise<{ refundKobo: number } | { refusal: string }> {
  const { data, error } = await admin.rpc(fn, { p_booking: bookingId, p_actor: userId, ...more });
  if (error) {
    if (REFUSALS.has(error.message)) return { refusal: error.message };
    throw new Error(`${fn} failed`);
  }
  if (typeof data !== 'number' || !Number.isSafeInteger(data)) throw new Error(`${fn} odd reply`);
  return { refundKobo: data };
}

Deno.serve(
  forWebApp(createHandler({
    publishableKeys,
    readUser: async (token) => {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    hitRateLimit: async (bucket, windowSeconds, max) => {
      const { data, error } = await admin.rpc('hit_rate_limit', {
        p_bucket: bucket,
        p_window_seconds: windowSeconds,
        p_max: max,
      });
      if (error) throw new Error('hit_rate_limit failed');
      return data === true;
    },
    bookingStatus: async (bookingId, userId) => {
      const { data: booking, error } = await admin.from('bookings')
        .select('guest_id, status').eq('id', bookingId).maybeSingle();
      if (error) throw new Error('read booking failed');
      if (!booking) return null;
      if (booking.guest_id === userId) return booking.status;
      const { data: role, error: roleError } = await admin.from('user_roles')
        .select('role').eq('user_id', userId).eq('role', 'operator').maybeSingle();
      if (roleError) throw new Error('read role failed');
      return role ? booking.status : null;
    },
    preview: async (bookingId, userId): Promise<CancelAnswer> => {
      const answer = await ask('cancel_preview', bookingId, userId);
      if ('refusal' in answer) return answer;
      // Read only after cancel_preview() has checked the booking is this person's to cancel.
      const { data, error } = await admin.from('bookings').select('status').eq('id', bookingId).single();
      if (error || !data) throw new Error('read booking failed');
      return { ...answer, status: data.status };
    },
    cancel: async (bookingId, userId, expectedRefundKobo): Promise<CancelAnswer> => {
      const answer = await ask('cancel_booking', bookingId, userId, { p_expected_refund_kobo: expectedRefundKobo });
      return 'refusal' in answer ? answer : { ...answer, status: 'cancelled' };
    },
  })),
);
