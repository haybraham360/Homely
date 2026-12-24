// Reading the person's own trips, and cancelling through the cancel-booking Edge Function.
import { z } from 'zod';

import { getEnv } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { wholeFetch } from '@/lib/timed-fetch';

import type { CancelErrorCode, Refund, Trip } from './present';

const COLUMNS =
  'id, code, listing_id, check_in, check_out, guests, status, hold_expires_at, nightly_price_kobo, ' +
  'subtotal_kobo, cleaning_fee_kobo, service_fee_kobo, tax_kobo, total_kobo';

type BookingRow = Omit<Trip, 'paid' | 'refunds' | 'extra_refunds' | 'stay' | 'arrival'> & {
  confirmed_at: string | null;
  payments: { status: string; refunds: (Refund & { reason: string })[] }[];
};

/**
 * Every booking this person made as a guest. The exact address and phone are asked for only for
 * confirmed bookings, and row level security gives them only then (docs/10).
 */
export async function fetchTrips(userId: string): Promise<Trip[]> {
  const [bookings, stays] = await Promise.all([
    supabase
      .from('bookings')
      .select(`${COLUMNS}, confirmed_at, payments(status, refunds(amount_kobo, status, reason))`)
      // A host can also read bookings of their own stays: those aren't trips.
      .eq('guest_id', userId)
      .order('check_in', { ascending: false })
      .limit(200)
      .overrideTypes<BookingRow[], { merge: false }>(),
    supabase.rpc('my_booked_stays'),
  ]);
  if (bookings.error || stays.error) throw new Error('trips_unavailable');

  const confirmed = bookings.data.filter((b) => b.status === 'confirmed').map((b) => b.listing_id);
  const arrivals =
    confirmed.length === 0
      ? { data: [], error: null }
      : await supabase
          .from('listing_private')
          .select('listing_id, address, access_instructions, contact_phone, exact_lat, exact_lng')
          .in('listing_id', [...new Set(confirmed)]);
  if (arrivals.error) throw new Error('trips_unavailable');

  return bookings.data.map(({ payments, confirmed_at, ...b }) => {
    const refunds = payments.flatMap((p) => p.refunds);
    // The booking was given, so a payment that couldn't be used was a second one.
    const isExtra = (r: { reason: string }) =>
      confirmed_at !== null && r.reason === 'booking_not_available';
    const plain = ({ amount_kobo, status }: Refund): Refund => ({ amount_kobo, status });
    const stay = stays.data.find((s) => s.listing_id === b.listing_id);
    const place =
      b.status === 'confirmed' ? arrivals.data.find((a) => a.listing_id === b.listing_id) : null;
    return {
      ...b,
      paid: payments.some((p) => p.status === 'succeeded'),
      refunds: refunds.filter((r) => !isExtra(r)).map(plain),
      extra_refunds: refunds.filter(isExtra).map(plain),
      stay: stay
        ? {
            title: stay.title,
            area: stay.area,
            check_in_time: stay.check_in_time,
            check_out_time: stay.check_out_time,
            host_first_name: stay.host_first_name,
          }
        : null,
      arrival: place
        ? {
            address: place.address,
            access_instructions: place.access_instructions,
            contact_phone: place.contact_phone,
            exact_lat: place.exact_lat,
            exact_lng: place.exact_lng,
          }
        : null,
    };
  });
}

export class CancelError extends Error {
  constructor(readonly code: CancelErrorCode) {
    super(code);
    this.name = 'CancelError';
  }
}

const TIMEOUT_MS = 25_000;
const Ok = z.object({ refund_kobo: z.number().int().nonnegative(), status: z.string() });
const Refusal = z.object({ error: z.object({ code: z.string() }) });
const PASSED_ON: readonly CancelErrorCode[] = [
  'cannot_cancel',
  'refund_changed',
  'booking_not_found',
  'rate_limited',
  'not_signed_in',
];

type Deps = { fetchFn?: typeof fetch; url?: string; publishableKey?: string };

async function callCancel(body: object, deps: Deps): Promise<number> {
  const env = deps.url && deps.publishableKey ? null : getEnv();
  const url = deps.url ?? env!.EXPO_PUBLIC_SUPABASE_URL;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new CancelError('not_signed_in');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  let reply: unknown;
  try {
    response = await (deps.fetchFn ?? wholeFetch)(
      `${url.replace(/\/$/, '')}/functions/v1/cancel-booking`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          apikey: deps.publishableKey ?? env!.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );
    reply = await response.json().catch(() => null);
  } catch {
    throw new CancelError(controller.signal.aborted ? 'unavailable' : 'offline');
  } finally {
    clearTimeout(timer);
  }
  const ok = Ok.safeParse(reply);
  if (response.ok && ok.success) return ok.data.refund_kobo;
  const refusal = Refusal.safeParse(reply);
  const code = PASSED_ON.find((c) => refusal.success && c === refusal.data.error.code);
  throw new CancelError(code ?? 'unavailable');
}

/** The refund in kobo if this booking were cancelled now. Cancels nothing. */
export function previewCancel(bookingId: string, deps: Deps = {}): Promise<number> {
  return callCancel({ booking_id: bookingId, preview: true }, deps);
}

/** Cancels, only if the refund is still the one shown. Returns the refund in kobo. */
export function cancelBooking(
  bookingId: string,
  shownRefundKobo: number,
  deps: Deps = {},
): Promise<number> {
  return callCancel(
    { booking_id: bookingId, preview: false, expected_refund_kobo: shownRefundKobo },
    deps,
  );
}
