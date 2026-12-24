// Calls for booking and paying (docs/05 create-booking, docs/08 Paying).
// The app sends the total it showed; the server holds the dates and charges what the database says.
import { Platform } from 'react-native';
import { z } from 'zod';

import type { IsoDate } from '@/lib/dates';
import { getEnv } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { wholeFetch } from '@/lib/timed-fetch';

import type { BookErrorCode, BookingSnapshot } from './present';

const TIMEOUT_MS = 25_000;

export class BookError extends Error {
  constructor(
    readonly code: BookErrorCode,
    readonly newTotalKobo?: number,
  ) {
    super(code);
    this.name = 'BookError';
  }
}

export type BookInput = {
  listing_id: string;
  check_in: IsoDate;
  check_out: IsoDate;
  guests: number;
  expected_total_kobo: number;
};

export type Started = {
  booking_id: string;
  hold_expires_at: string;
  total_kobo: number;
  authorization_url: string;
};

const Ok = z.object({
  booking_id: z.uuid(),
  hold_expires_at: z.string(),
  total_kobo: z.number().int().positive(),
  authorization_url: z.url(),
});
const Refusal = z.object({
  error: z.object({ code: z.string(), total_kobo: z.number().int().positive().optional() }),
});

const PASSED_ON: readonly BookErrorCode[] = [
  'dates_unavailable',
  'price_changed',
  'invalid_dates',
  'invalid_nights',
  'too_many_guests',
  'own_listing',
  'listing_unavailable',
  'bookings_paused',
  'payment_unavailable',
  'rate_limited',
  'not_signed_in',
];

/**
 * Paystack's page is always https. In development only, `npm run demo` shows its own page from the
 * computer the app already talks to. `__DEV__` is false in every release build.
 */
export function isPayPage(page: string, server: string, dev = __DEV__): boolean {
  const { protocol, hostname } = new URL(page);
  if (protocol === 'https:') return true;
  return dev && protocol === 'http:' && hostname === new URL(server).hostname;
}

type Deps = { fetchFn?: typeof fetch; url?: string; publishableKey?: string };

/** Holds the dates and starts the payment. Returns the Paystack page to open. */
export async function startBooking(input: BookInput, deps: Deps = {}): Promise<Started> {
  const fetchFn = deps.fetchFn ?? wholeFetch;
  const env = deps.url && deps.publishableKey ? null : getEnv();
  const url = deps.url ?? env!.EXPO_PUBLIC_SUPABASE_URL;
  const key = deps.publishableKey ?? env!.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new BookError('not_signed_in');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchFn(`${url.replace(/\/$/, '')}/functions/v1/create-booking`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: key,
        authorization: `Bearer ${token}`,
      },
      // Paid in a browser: go back to the browser afterwards, not to the phone app.
      body: JSON.stringify(Platform.OS === 'web' ? { ...input, web: true } : input),
      signal: controller.signal,
    });
  } catch {
    // A timeout may have held the dates; paying again finds the same hold (create_booking()).
    throw new BookError(controller.signal.aborted ? 'payment_unavailable' : 'offline');
  } finally {
    clearTimeout(timer);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Read as unavailable below.
  }
  const ok = Ok.safeParse(body);
  if (response.ok && ok.success && isPayPage(ok.data.authorization_url, url)) return ok.data;
  const refusal = Refusal.safeParse(body);
  const code = PASSED_ON.find((c) => refusal.success && c === refusal.data.error.code);
  if (!code) throw new BookError('payment_unavailable');
  throw new BookError(code, refusal.success ? refusal.data.error.total_kobo : undefined);
}

export async function savePhone(userId: string, phone: string): Promise<void> {
  const { error } = await supabase.from('profiles').update({ phone }).eq('id', userId);
  if (error) throw new BookError('phone_not_saved');
}

export type BookingView = BookingSnapshot & {
  id: string;
  code: string;
  listing_id: string;
  check_in: IsoDate;
  check_out: IsoDate;
  guests: number;
  listing: { title: string } | null;
};

/** The guest's own booking, its payments and any refunds. Row level security limits it to them. */
export async function fetchBooking(id: string): Promise<BookingView | null> {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      'id, code, listing_id, check_in, check_out, guests, status, hold_expires_at, total_kobo, listing:listings(title), payments(status, refunds(amount_kobo))',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error('booking_unavailable');
  if (!data) return null;
  const payments = data.payments ?? [];
  return {
    id: data.id,
    code: data.code,
    listing_id: data.listing_id,
    check_in: data.check_in,
    check_out: data.check_out,
    guests: data.guests,
    status: data.status,
    hold_expires_at: data.hold_expires_at,
    total_kobo: data.total_kobo,
    listing: data.listing ?? null,
    payments: payments.map((p) => ({ status: p.status })),
    refunds: payments.flatMap((p) => p.refunds ?? []),
  };
}

/**
 * Asks the server to read this booking's unpaid payments back from Paystack (check-payment).
 * Only a nudge: the screen reads the booking itself, so a failure here is ignored.
 */
export async function checkPayment(bookingId: string, deps: Deps = {}): Promise<void> {
  const fetchFn = deps.fetchFn ?? wholeFetch;
  const env = deps.url && deps.publishableKey ? null : getEnv();
  const url = deps.url ?? env!.EXPO_PUBLIC_SUPABASE_URL;
  const key = deps.publishableKey ?? env!.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await fetchFn(`${url.replace(/\/$/, '')}/functions/v1/check-payment`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: key,
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ booking_id: bookingId }),
      signal: controller.signal,
    });
  } catch {
    // Offline or slow: the next check tries again.
  } finally {
    clearTimeout(timer);
  }
}
