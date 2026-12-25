// Rules and wording for check-and-pay and payment status (docs/07, docs/08; words from docs/06).
// Money is only shown here, never worked out: totals come from quote_booking() and the booking row.
import { formatNaira } from '@/lib/money';
import { isOnlineDemo } from '@/lib/online-demo';

import { TAKEN_NOTE } from '../stay/present';

type Checked = { ok: true; value: string } | { ok: false; error: string };

export function payLabel(totalKobo: number): string {
  return `Pay ${formatNaira(totalKobo)} ${isOnlineDemo() ? '(pretend)' : 'with Paystack'}`;
}

/** What screen readers say the pay button does. */
export function payHint(): string {
  return isOnlineDemo() ? 'Opens a pretend payment page' : 'Opens Paystack to pay';
}

/**
 * A phone number as the database keeps it (+ and 8 to 15 digits). Nigerian numbers may be
 * typed the usual way, 0803 123 4567, and become +2348031234567.
 */
export function checkPhone(text: string): Checked {
  const typed = text.trim().replace(/[\s()-]/g, '');
  const error = 'Enter a phone number, like 0803 123 4567.';
  if (/^0\d{10}$/.test(typed)) return { ok: true, value: `+234${typed.slice(1)}` };
  if (/^234\d{10}$/.test(typed)) return { ok: true, value: `+${typed}` };
  if (/^\+[1-9]\d{7,14}$/.test(typed)) return { ok: true, value: typed };
  return { ok: false, error };
}

export const PHONE_WHY = "Your host uses this if you can't find the place.";

export const PHONE_IN_DEMO = 'This is a demo, so a made-up number is fine, such as 0801 234 5678.';

export type BookingSnapshot = {
  status: 'held' | 'confirmed' | 'completed' | 'expired' | 'cancelled';
  hold_expires_at: string;
  total_kobo: number;
  payments: { status: 'initialized' | 'succeeded' | 'failed' }[];
  refunds: { amount_kobo: number }[];
};

export type PaymentState = 'waiting' | 'confirmed' | 'refunding' | 'hold_ended' | 'cancelled';

/** Where a booking stands after paying (docs/07, Payment status). */
export function paymentState(b: BookingSnapshot, nowMs: number): PaymentState {
  if (b.status === 'confirmed' || b.status === 'completed') return 'confirmed';
  // Cancelling and its refunds are Phase 8's trip page; never call those "refunded in full".
  if (b.status === 'cancelled') return 'cancelled';
  // Money arrived for a hold that wasn't confirmed: confirm_payment() refunds it in full.
  if (b.payments.some((p) => p.status === 'succeeded')) return 'refunding';
  if (b.status === 'held' && holdMinutesLeft(b.hold_expires_at, nowMs) > 0) return 'waiting';
  return 'hold_ended';
}

/** Whole minutes left on a hold, rounded up. */
export function holdMinutesLeft(holdExpiresAt: string, nowMs: number): number {
  const ends = Date.parse(holdExpiresAt);
  if (Number.isNaN(ends)) return 0;
  return Math.max(0, Math.ceil((ends - nowMs) / 60_000));
}

export function holdLine(minutes: number): string {
  return minutes === 1
    ? 'We are holding these dates for you for 1 more minute.'
    : `We are holding these dates for you for ${minutes} more minutes.`;
}

export function statusWords(
  state: PaymentState,
  o: { totalKobo: number; refundKobo: number; stillChecking: boolean; paymentStarted?: boolean },
): { title: string; body: string } {
  switch (state) {
    case 'confirmed':
      return { title: 'Payment received', body: 'Your stay is booked. You can see it in Trips.' };
    case 'refunding': {
      const amount = formatNaira(o.refundKobo > 0 ? o.refundKobo : o.totalKobo);
      return {
        title: 'Being refunded',
        body: `We couldn't book these dates by the time your payment arrived. We're refunding ${amount} in full.`,
      };
    }
    case 'hold_ended':
      // A payment may still be on its way: only say nothing was charged if none was started.
      return o.paymentStarted
        ? {
            title: 'Hold ended',
            body: "We held these dates for a short time and your payment hadn't arrived. If you did pay, we'll book the stay if the dates are still free, or refund you in full.",
          }
        : {
            title: 'Hold ended',
            body: 'We held these dates for a short time and no payment arrived. Nothing was charged. Go back to the stay to try again.',
          };
    case 'cancelled':
      return {
        title: 'Booking cancelled',
        body: 'This booking was cancelled. You can see it, and any refund, in Trips.',
      };
    case 'waiting':
      return o.stillChecking
        ? {
            title: 'Checking your payment',
            body: "We're checking your payment. This can take a minute. You can close the app.",
          }
        : {
            title: 'Not paid yet',
            body: "We haven't received your payment yet. If you paid, it's safe to leave: we'll confirm it here when it arrives. If you didn't finish, try again while we hold your dates.",
          };
  }
}

export type BookErrorCode =
  | 'dates_unavailable'
  | 'price_changed'
  | 'invalid_dates'
  | 'invalid_nights'
  | 'too_many_guests'
  | 'own_listing'
  | 'listing_unavailable'
  | 'bookings_paused'
  | 'payment_unavailable'
  | 'rate_limited'
  | 'not_signed_in'
  | 'offline'
  | 'phone_not_saved';

/** Every create-booking error in one place (docs/05). */
export function bookErrorWords(code: BookErrorCode, newTotalKobo?: number): string {
  switch (code) {
    case 'dates_unavailable':
      return TAKEN_NOTE;
    case 'price_changed':
      return newTotalKobo != null
        ? `The price is now ${formatNaira(newTotalKobo)}. Check it before you pay.`
        : 'The price has changed. Check it before you pay.';
    case 'invalid_dates':
    case 'invalid_nights':
    case 'too_many_guests':
      return "These dates or guests don't fit this stay's rules. Go back and change them.";
    case 'own_listing':
      return "This is your own stay, so you can't book it.";
    case 'listing_unavailable':
      return "This stay isn't taking bookings right now.";
    case 'bookings_paused':
      return 'Booking is paused for a short while. Try again later.';
    case 'rate_limited':
      return 'You tried to pay many times in a short time. Wait a while, then try again.';
    case 'not_signed_in':
      return 'Your sign-in has ended. Sign in again to book.';
    case 'offline':
      return "You're offline. Connect to the internet to pay.";
    case 'phone_not_saved':
      return "We couldn't save your phone number. Check your connection and try again.";
    case 'payment_unavailable':
      return "We couldn't start the payment. Nothing was charged. Try again in a minute.";
  }
}

type QuoteLines = {
  nights: number;
  nightly_price_kobo: number;
  subtotal_kobo: number;
  cleaning_fee_kobo: number;
  service_fee_kobo: number;
  tax_kobo: number;
};

/** The breakdown from quote_booking(), line by line. Nothing is added up here. */
export function priceLines(q: QuoteLines): { label: string; amountKobo: number }[] {
  const nights = q.nights === 1 ? '1 night' : `${q.nights} nights`;
  const lines = [
    { label: `${formatNaira(q.nightly_price_kobo)} × ${nights}`, amountKobo: q.subtotal_kobo },
  ];
  if (q.cleaning_fee_kobo > 0)
    lines.push({ label: 'Cleaning fee', amountKobo: q.cleaning_fee_kobo });
  if (q.service_fee_kobo > 0) lines.push({ label: 'Service fee', amountKobo: q.service_fee_kobo });
  if (q.tax_kobo > 0) lines.push({ label: 'Tax', amountKobo: q.tax_kobo });
  return lines;
}
