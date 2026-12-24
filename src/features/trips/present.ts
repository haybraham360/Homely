// Rules and wording for trips (docs/07 Trips and trip, docs/08 Cancelling and Refunds).
// Refund amounts are never worked out here: they come from cancel-booking and the refunds rows.
import type { IsoDate } from '@/lib/dates';
import { compareDates } from '@/lib/dates';
import { formatNaira } from '@/lib/money';

export type RefundStatus = 'requested' | 'processing' | 'needs_attention' | 'processed' | 'failed';

/** Only for a confirmed booking (docs/10): the database gives nothing otherwise. */
export type Arrival = {
  address: string;
  access_instructions: string;
  contact_phone: string;
  exact_lat: number | null;
  exact_lng: number | null;
};

export type Refund = { amount_kobo: number; status: RefundStatus };
export type Trip = {
  id: string;
  code: string;
  listing_id: string;
  check_in: IsoDate;
  check_out: IsoDate;
  guests: number;
  status: 'held' | 'confirmed' | 'completed' | 'expired' | 'cancelled';
  hold_expires_at: string;
  nightly_price_kobo: number;
  subtotal_kobo: number;
  cleaning_fee_kobo: number;
  service_fee_kobo: number;
  tax_kobo: number;
  total_kobo: number;
  /** A payment arrived. */
  paid: boolean;
  /** For this booking being cancelled or not given. */
  refunds: Refund[];
  /** For paying twice. The booking itself didn't change. */
  extra_refunds: Refund[];
  stay: {
    title: string;
    area: string;
    check_in_time: string;
    check_out_time: string;
    host_first_name: string;
  } | null;
  arrival: Arrival | null;
};

export type TripTab = 'upcoming' | 'past' | 'cancelled';

/** Which list a booking belongs in. Null: a hold that ended with nothing paid isn't a trip. */
export function tripTab(t: Trip, today: IsoDate, nowMs: number): TripTab | null {
  switch (t.status) {
    case 'held':
      return Date.parse(t.hold_expires_at) > nowMs ? 'upcoming' : t.paid ? 'cancelled' : null;
    case 'confirmed':
      return compareDates(t.check_out, today) >= 0 ? 'upcoming' : 'past';
    case 'completed':
      return 'past';
    case 'cancelled':
    case 'expired':
      return t.paid ? 'cancelled' : null;
  }
}

/** Upcoming: soonest first. Past and cancelled: latest first. */
export function tripsIn(trips: Trip[], tab: TripTab, today: IsoDate, nowMs: number): Trip[] {
  const way = tab === 'upcoming' ? 1 : -1;
  return trips
    .filter((t) => tripTab(t, today, nowMs) === tab)
    .sort((a, b) => way * compareDates(a.check_in, b.check_in));
}

/** The person's own unfinished booking, when that is what makes these dates look taken. */
export function ownHold(
  trips: Trip[],
  listingId: string,
  dates: { checkIn: IsoDate; checkOut: IsoDate },
  nowMs: number,
): Trip | undefined {
  return trips.find(
    (t) =>
      t.status === 'held' &&
      t.listing_id === listingId &&
      Date.parse(t.hold_expires_at) > nowMs &&
      compareDates(t.check_in, dates.checkOut) < 0 &&
      compareDates(t.check_out, dates.checkIn) > 0,
  );
}

export function guestsWords(guests: number): string {
  return guests === 1 ? '1 guest' : `${guests} guests`;
}

function refundTotal(refunds: Refund[]): string {
  return formatNaira(refunds.reduce((sum, r) => sum + r.amount_kobo, 0));
}

function refundIsLate(refunds: Refund[]): boolean {
  return refunds.some((r) => r.status === 'needs_attention' || r.status === 'failed');
}

/** One short line in the list. Null when the dates say enough. */
export function rowNote(t: Trip): string | null {
  if (t.status === 'held') return t.paid ? "We're sorting out your payment" : 'Not paid yet';
  if (!t.paid || (t.status !== 'cancelled' && t.status !== 'expired')) return null;
  const start = t.status === 'expired' ? 'Not booked. ' : '';
  if (t.refunds.length === 0) {
    return t.status === 'expired' ? `${start}We're sorting out your payment` : 'No refund';
  }
  const amount = refundTotal(t.refunds);
  if (refundIsLate(t.refunds)) return `${start}Refund of ${amount} is taking longer`;
  const done = t.refunds.every((r) => r.status === 'processed');
  return `${start}${done ? 'Refunded' : 'Refunding'} ${amount}`;
}

/** The trip once the server says it is cancelled, until the server's own version is read. */
export function asCancelled(t: Trip, refundKobo: number): Trip {
  return {
    ...t,
    status: 'cancelled',
    arrival: null,
    refunds: refundKobo > 0 ? [{ amount_kobo: refundKobo, status: 'requested' }] : [],
  };
}

const TAKES = 'It can take up to 10 business days to reach you.';

/** For someone who paid twice. Null for everyone else. */
export function extraWords(t: Trip): string | null {
  if (t.extra_refunds.length === 0) return null;
  const amount = refundTotal(t.extra_refunds);
  const stands = t.status === 'confirmed' ? ' Your booking still stands.' : '';
  if (refundIsLate(t.extra_refunds)) {
    return `You paid twice. Returning the extra ${amount} is taking longer than usual. We're sorting it out.${stands}`;
  }
  return t.extra_refunds.every((r) => r.status === 'processed')
    ? `You paid twice, so we returned the extra ${amount}. ${TAKES}${stands}`
    : `You paid twice, so we're returning the extra ${amount}. ${TAKES}${stands}`;
}

/** How a refund is going, or why there is none. Null when there is nothing to say. */
export function refundWords(t: Trip): string | null {
  if (!t.paid) return null;
  // A stay that is over can be refunded by our team; most aren't.
  const over = t.status === 'completed' && t.refunds.length > 0;
  if (!over && t.status !== 'cancelled' && t.status !== 'expired') return null;
  const lost =
    t.status === 'expired' ? "We couldn't book these dates by the time your payment arrived. " : '';
  if (t.refunds.length === 0) {
    return t.status === 'cancelled'
      ? 'There was no refund for this cancellation.'
      : "Your payment arrived, but this stay isn't booked. We're sorting it out.";
  }
  const amount = refundTotal(t.refunds);
  if (refundIsLate(t.refunds)) {
    return `${lost}Your refund of ${amount} is taking longer than usual. We're sorting it out.`;
  }
  return t.refunds.every((r) => r.status === 'processed')
    ? `${lost}We refunded ${amount}. ${TAKES}`
    : `${lost}We're refunding ${amount}. ${TAKES}`;
}

/** Opens in Google Maps, or the browser when it isn't installed. */
export function mapsUrl(a: Arrival): string {
  const place =
    a.exact_lat !== null && a.exact_lng !== null ? `${a.exact_lat},${a.exact_lng}` : a.address;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

export type CancelErrorCode =
  | 'cannot_cancel'
  | 'refund_changed'
  | 'booking_not_found'
  | 'rate_limited'
  | 'not_signed_in'
  | 'offline'
  | 'unavailable';

/** Guests can't cancel in the app from check-in day (docs/08). */
export function canCancel(t: Trip, today: IsoDate): boolean {
  return t.status === 'confirmed' && compareDates(t.check_in, today) > 0;
}

export const TOO_LATE = "It's too late to cancel in the app. Contact support for help.";

export function cancelOffer(
  refundKobo: number,
  totalKobo: number,
): { body: string; button: string } {
  if (refundKobo === 0) {
    return {
      body: `If you cancel now, you won't get any of the ${formatNaira(totalKobo)} back.`,
      button: 'Cancel without a refund',
    };
  }
  const amount = formatNaira(refundKobo);
  return {
    body:
      refundKobo === totalKobo
        ? `If you cancel now, you'll get all of your ${amount} back. ${TAKES}`
        : `If you cancel now, you'll get ${amount} of your ${formatNaira(totalKobo)} back. ${TAKES}`,
    button: `Cancel and get ${amount} back`,
  };
}

/** `cancelling` is false while only the refund was being looked up, when nothing can be cancelled. */
export function cancelErrorWords(code: CancelErrorCode, cancelling: boolean): string {
  // The request may have reached the server, whatever stopped the answer.
  if (cancelling && (code === 'offline' || code === 'unavailable')) {
    return "We don't know yet if this was cancelled. Check again when you're connected.";
  }
  switch (code) {
    case 'cannot_cancel':
      return 'This booking can no longer be cancelled in the app. Contact support for help.';
    case 'refund_changed':
      return 'The refund has changed. Check it before you cancel.';
    case 'booking_not_found':
      return "We couldn't find this booking.";
    case 'rate_limited':
      return 'You tried many times in a short time. Wait a while, then try again.';
    case 'not_signed_in':
      return 'Your sign-in has ended. Sign in again to cancel.';
    case 'offline':
      return "You're offline. Connect to the internet to cancel.";
    case 'unavailable':
      return "We couldn't check your refund. Nothing was cancelled. Try again.";
  }
}
