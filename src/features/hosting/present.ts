// How a host's bookings, nights and money are shown. Amounts come from the database; this only
// formats them.
import {
  addDays,
  compareDates,
  formatDate,
  formatDateRange,
  todayInLagos,
  type IsoDate,
} from '@/lib/dates';
import { formatNaira } from '@/lib/money';

export type Booking = {
  id: string;
  code: string;
  listing_id: string;
  listing_title: string;
  check_in: IsoDate;
  check_out: IsoDate;
  guests: number;
  status: 'held' | 'confirmed' | 'completed' | 'cancelled' | 'expired';
  /** Null once the guest has deleted their account. */
  guest_first_name: string | null;
  /** Only for a paid booking, until the stay ends. The database decides. */
  guest_phone: string | null;
  payout_kobo: number;
  payout_status: 'due' | 'paid' | 'withheld';
  payout_paid_at: string | null;
};
export type Stay = {
  id: string;
  title: string;
  status: 'draft' | 'published' | 'paused';
  area: string | null;
};
export type Money = { due_kobo: number; paid_kobo: number };
export type Nights = { blocked: ReadonlySet<IsoDate>; booked: ReadonlySet<IsoDate> };

/** Soonest first. A stay ends at check-out, when the server marks it completed. */
export function upcoming(bookings: Booking[], today: IsoDate): Booking[] {
  return bookings
    .filter((b) => b.status === 'confirmed' && compareDates(b.check_out, today) >= 0)
    .sort((a, b) => compareDates(a.check_in, b.check_in) || a.id.localeCompare(b.id));
}

export function guestWords(b: Booking): string {
  return `${b.guest_first_name?.trim() || 'Guest'}, ${b.guests} ${b.guests === 1 ? 'guest' : 'guests'}`;
}

export function whenWords(b: Booking, today: IsoDate): string {
  const dates = formatDateRange(b.check_in, b.check_out, today);
  if (b.status !== 'confirmed') return dates;
  if (b.check_in === today) return `${dates}. Arrives today`;
  if (b.check_out === today) return `${dates}. Leaves today`;
  if (b.check_in === addDays(today, 1)) return `${dates}. Arrives tomorrow`;
  if (compareDates(b.check_in, today) < 0) return `${dates}. Staying now`;
  return dates;
}

export function moneyWords(b: Booking, today: IsoDate): string {
  const amount = formatNaira(b.payout_kobo);
  if (b.payout_status === 'paid') {
    const on = b.payout_paid_at ? todayInLagos(Date.parse(b.payout_paid_at)) : null;
    return on ? `${amount} paid on ${formatDate(on, today)}` : `${amount} paid`;
  }
  if (b.payout_status === 'withheld') {
    return b.status === 'cancelled'
      ? "Cancelled. We'll contact you if any money is due."
      : "On hold. We'll contact you about this booking.";
  }
  return b.status !== 'cancelled' && compareDates(b.check_in, today) > 0
    ? `${amount} to be paid after check-in`
    : `${amount} to be paid`;
}

export function statusWords(s: Stay): string | null {
  switch (s.status) {
    case 'draft':
      return 'Not listed yet';
    case 'paused':
      return "Paused. Guests can't book it";
    default:
      return null;
  }
}

/** The nights in a Postgres date range such as "[2026-12-24,2026-12-27)", within the calendar. */
export function nightsIn(range: string, from: IsoDate, to: IsoDate): IsoDate[] {
  const found = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/.exec(range);
  if (!found) return [];
  const nights: IsoDate[] = [];
  const end = compareDates(found[2]!, to) < 0 ? found[2]! : to;
  let night = compareDates(found[1]!, from) > 0 ? found[1]! : from;
  for (; compareDates(night, end) < 0; night = addDays(night, 1)) nights.push(night);
  return nights;
}

/** How many of the chosen nights are blocked now, and how many are open. */
export function chosenNights(from: IsoDate, to: IsoDate, blocked: ReadonlySet<IsoDate>) {
  const nights = nightsIn(`[${from},${to})`, from, to);
  const shut = nights.filter((n) => blocked.has(n)).length;
  return { blocked: shut, open: nights.length - shut };
}

export function nightsWords(n: number): string {
  return `${n} ${n === 1 ? 'night' : 'nights'}`;
}

export function changeErrorWords(code: string): string {
  switch (code) {
    case 'dates_booked':
      return 'A guest has just booked some of these nights, or is paying for them now. Choose other nights.';
    case 'offline':
      return "You're offline. Connect to the internet, then try again.";
    default:
      return "Your calendar didn't change. Try again in a minute.";
  }
}
