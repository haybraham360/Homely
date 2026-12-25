// The create-booking Edge Function: real connections for handler.ts.
// verify_jwt is off (supabase/config.jsonc), as for delete-account: handler.ts checks the
// publishable key and reads the person from their session itself. Secrets never leave the server.
import { createClient } from '@supabase/supabase-js';
import { onlineDemo, paystackDeps, paystackSecret } from '../_shared/paystack-env.ts';
import { initialize } from '../_shared/paystack.ts';
import { keys } from '../_shared/supabase-keys.ts';
import { forWebApp } from '../_shared/web-app.ts';
import { BookingRefusal, createHandler, type Hold } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const secretKey = keys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')[0];
const publishableKeys = keys('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY');
if (!url || !secretKey || publishableKeys.length === 0) {
  throw new Error('create-booking: Supabase URL and keys are missing');
}
// The address phones and Paystack use to reach our functions. Locally SUPABASE_URL is an
// address inside Docker, so PUBLIC_FUNCTIONS_URL must be set for the payment-return page.
const functionsUrl = (Deno.env.get('PUBLIC_FUNCTIONS_URL') ?? `${url}/functions/v1`).replace(/\/+$/, '');

const TIMEOUT_MS = 10_000;
const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

// Bypasses row level security. Used only for the steps below, for the person in the session.
const admin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: timedFetch },
});

/** Every code create_booking() and start_payment() raise on purpose. */
const REFUSALS = new Set([
  'dates_unavailable', 'invalid_dates', 'invalid_nights', 'too_many_guests', 'own_listing',
  'listing_unavailable', 'bookings_paused', 'account_not_found', 'hold_ended', 'booking_not_found',
]);

function refusalOr(error: { message: string }, what: string): Error {
  return REFUSALS.has(error.message) ? new BookingRefusal(error.message) : new Error(`${what} failed`);
}

function pretending(): boolean {
  try {
    return onlineDemo() !== null;
  } catch {
    return false;
  }
}

Deno.serve(
  forWebApp(createHandler({
    publishableKeys,
    readUser: async (token) => {
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) return null;
      const { id, email, is_anonymous } = data.user;
      // Guests of the online demo have no email. Paystack never hears of them, so any will do.
      const standIn = is_anonymous && pretending() ? `${id}@guest.homely.test` : null;
      return { id, email: email || standIn };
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
    paymentsReady: () => {
      try {
        return paystackSecret().length > 0;
      } catch {
        return false;
      }
    },
    createBooking: async (userId, input) => {
      const { data, error } = await admin.rpc('create_booking', {
        p_guest: userId,
        p_listing: input.listing_id,
        p_in: input.check_in,
        p_out: input.check_out,
        p_guests: input.guests,
      });
      if (error) throw refusalOr(error, 'create_booking');
      const hold = data as Hold | null;
      if (!hold?.id || !Number.isSafeInteger(hold.total_kobo)) throw new Error('create_booking odd reply');
      return { id: hold.id, hold_expires_at: hold.hold_expires_at, total_kobo: hold.total_kobo };
    },
    startPayment: async (bookingId, userId, reference) => {
      const { data, error } = await admin.rpc('start_payment', {
        p_booking: bookingId,
        p_guest: userId,
        p_reference: reference,
      });
      if (error) throw refusalOr(error, 'start_payment');
      if (typeof data !== 'number' || !Number.isSafeInteger(data)) throw new Error('start_payment odd reply');
      return data;
    },
    initialize: (input) => initialize(paystackDeps(), input),
    newReference: () => `homely-${crypto.randomUUID()}`,
    callbackUrl: (bookingId, web) =>
      `${functionsUrl}/payment-return?booking_id=${encodeURIComponent(bookingId)}${web ? '&from=web' : ''}`,
  })),
);
