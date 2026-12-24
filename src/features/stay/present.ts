// How a stay is shown: facts, "Matches your search", features, house rules, refund dates and
// the booking bar (docs/07, Stay). Prices come from the database; this file only formats them.
import { addDays, formatDate, formatDateRange, nightsBetween, type IsoDate } from '@/lib/dates';
import type { Tables } from '@/lib/database.types';
import { formatNaira } from '@/lib/money';
import type { ResolvedFilters } from '@/lib/search-contract';
import { TYPE_WORDS } from '@/lib/search-words';
import type { IconName } from '@/ui/icon';

export type StayFacts = Pick<
  Tables<'listings'>,
  | 'property_type'
  | 'max_guests'
  | 'bedrooms'
  | 'beds'
  | 'bathrooms'
  | 'tags'
  | 'nightly_price_kobo'
  | 'pets_allowed'
  | 'events_allowed'
  | 'smoking_allowed'
  | 'check_in_time'
  | 'check_out_time'
  | 'min_nights'
  | 'max_nights'
>;

export type RefundRules = {
  full_refund_days: number;
  partial_refund_days: number;
  partial_refund_bps: number;
};

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "4 guests · 2 bedrooms · 2 beds · 2 bathrooms". */
export function factsLine(stay: StayFacts): string {
  return [
    count(stay.max_guests, 'guest'),
    stay.bedrooms === 0 ? 'Studio' : count(stay.bedrooms, 'bedroom'),
    count(stay.beds, 'bed'),
    count(stay.bathrooms, 'bathroom'),
  ].join(' · ');
}

export type MatchContext = {
  /** The place name when the stay's area is inside a searched place, else null. */
  placeName: string | null;
  /** is_available() for the searched dates, or null when not known. */
  available: boolean | null;
  /** quote_booking() total for the searched dates, or null. */
  totalKobo: number | null;
  /** Tag labels from the tags table. */
  labels: Record<string, string>;
  today: IsoDate;
};

/**
 * Only facts from the database that match the current filters (docs/07, Stay 3).
 * Empty when there is no search, and the section is then hidden.
 */
export function matchesSearch(
  stay: StayFacts,
  filters: ResolvedFilters | null,
  ctx: MatchContext,
): string[] {
  if (!filters) return [];
  const out: string[] = [];
  const tags = new Set(stay.tags);

  if (filters.place_slugs.length > 0 && ctx.placeName) out.push(`In ${ctx.placeName}`);
  if (filters.check_in && filters.check_out && ctx.available === true) {
    out.push(`Free ${formatDateRange(filters.check_in, filters.check_out, ctx.today)}`);
  }
  if (filters.guests !== null && stay.max_guests >= filters.guests) {
    out.push(`Room for ${count(filters.guests, 'guest')}`);
  }
  if (
    filters.bedrooms_min !== null &&
    filters.bedrooms_min > 0 &&
    stay.bedrooms >= filters.bedrooms_min
  ) {
    out.push(count(stay.bedrooms, 'bedroom'));
  }
  if (filters.beds_min !== null && stay.beds >= filters.beds_min) out.push(count(stay.beds, 'bed'));
  if (filters.bathrooms_min !== null && stay.bathrooms >= filters.bathrooms_min) {
    out.push(count(stay.bathrooms, 'bathroom'));
  }
  if (filters.property_types.includes(stay.property_type)) {
    out.push(capitalise(TYPE_WORDS[stay.property_type]));
  }
  const asked = [...filters.amenities].sort((a, b) => featureRank(a, []) - featureRank(b, []));
  for (const slug of [...asked, ...filters.vibes]) {
    if (tags.has(slug) && ctx.labels[slug]) out.push(ctx.labels[slug]);
  }
  const hasNightly = filters.nightly_min_kobo !== null || filters.nightly_max_kobo !== null;
  if (
    hasNightly &&
    (filters.nightly_min_kobo === null || stay.nightly_price_kobo >= filters.nightly_min_kobo) &&
    (filters.nightly_max_kobo === null || stay.nightly_price_kobo <= filters.nightly_max_kobo)
  ) {
    out.push(`${formatNaira(stay.nightly_price_kobo)} a night, within your budget`);
  }
  if (
    filters.total_max_kobo !== null &&
    ctx.totalKobo !== null &&
    ctx.totalKobo <= filters.total_max_kobo
  ) {
    out.push(`${formatNaira(ctx.totalKobo)} in total, within your budget`);
  }
  if (filters.pets && stay.pets_allowed) out.push('Pets allowed');
  if (filters.events && stay.events_allowed) out.push('Celebrations allowed');
  if (filters.smoking && stay.smoking_allowed) out.push('Smoking allowed');
  return out;
}

const POWER = ['power_24_7', 'generator', 'inverter_solar'];
const SECURITY = ['security', 'gated_estate'];

const FEATURE_ICONS: Record<string, IconName> = {
  power_24_7: 'zap',
  generator: 'zap',
  inverter_solar: 'sun',
  security: 'shield',
  gated_estate: 'lock',
  wifi: 'wifi',
  air_conditioning: 'wind',
  pool: 'droplet',
  gym: 'activity',
  kitchen: 'coffee',
  washing_machine: 'refresh-cw',
  parking: 'truck',
  elevator: 'arrow-up',
  ground_floor: 'layers',
  smart_tv: 'tv',
  workspace: 'monitor',
  hot_water: 'thermometer',
  balcony: 'sun',
  private_garden: 'feather',
  snooker_games: 'target',
};

function featureRank(slug: string, asked: readonly string[]): number {
  const p = POWER.indexOf(slug);
  if (p >= 0) return p;
  const s = SECURITY.indexOf(slug);
  if (s >= 0) return 10 + s;
  if (asked.includes(slug)) return 20;
  return 30;
}

export type Feature = { slug: string; label: string; icon: IconName };

/** "What you'll have": power, then security, then what was asked for, then the rest. Amenities only. */
export function orderFeatures(
  tags: readonly string[],
  asked: readonly string[],
  labels: Record<string, string>,
  amenitySlugs: ReadonlySet<string>,
): Feature[] {
  const have = tags.filter((t) => amenitySlugs.has(t) && labels[t]);
  const rank = (slug: string) => featureRank(slug, asked);
  return have
    .map((slug, i) => ({ slug, i }))
    .sort((a, b) => rank(a.slug) - rank(b.slug) || a.i - b.i)
    .map(({ slug }) => ({
      slug,
      label: labels[slug] ?? slug,
      icon: FEATURE_ICONS[slug] ?? 'check',
    }));
}

/** "14:00:00" → "2 pm", "11:30:00" → "11:30 am". */
export function clock(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  const half = h < 12 ? 'am' : 'pm';
  return m === 0 ? `${hour} ${half}` : `${hour}:${String(m).padStart(2, '0')} ${half}`;
}

/** The database default; a shorter limit is worth telling the guest. */
const DEFAULT_MAX_NIGHTS = 28;

export function houseRules(stay: StayFacts): string[] {
  const rules = [
    `Check in after ${clock(stay.check_in_time)}`,
    `Check out by ${clock(stay.check_out_time)}`,
    stay.pets_allowed ? 'Pets allowed' : 'No pets',
    stay.events_allowed ? 'Celebrations allowed' : 'No parties or celebrations',
    stay.smoking_allowed ? 'Smoking allowed' : 'No smoking',
  ];
  if (stay.min_nights > 1) rules.push(`Stay at least ${count(stay.min_nights, 'night')}`);
  if (stay.max_nights < DEFAULT_MAX_NIGHTS)
    rules.push(`Stay at most ${count(stay.max_nights, 'night')}`);
  return rules;
}

/**
 * The last day to cancel for each refund. Counted like cancel_booking(): days = check-in minus
 * today in Lagos, full refund when days >= full_refund_days, part when days >= partial_refund_days.
 */
export function refundCutoffs(
  checkIn: IsoDate,
  today: IsoDate,
  rules: RefundRules,
): { fullBy: IsoDate | null; halfBy: IsoDate | null } {
  const days = nightsBetween(today, checkIn);
  return {
    fullBy: days >= rules.full_refund_days ? addDays(checkIn, -rules.full_refund_days) : null,
    halfBy: days >= rules.partial_refund_days ? addDays(checkIn, -rules.partial_refund_days) : null,
  };
}

function share(bps: number): string {
  return bps === 5000 ? 'half' : `${bps / 100}%`;
}

/** Cancellation rules for the chosen dates, or the general rule with no dates (docs/08). */
export function refundLines(checkIn: IsoDate | null, today: IsoDate, rules: RefundRules): string[] {
  const part = share(rules.partial_refund_bps);
  const after = 'After that, there is no refund.';
  if (!checkIn) {
    const last = rules.full_refund_days - 1;
    const span =
      last === rules.partial_refund_days
        ? `${rules.partial_refund_days} days`
        : `${rules.partial_refund_days} to ${last} days`;
    return [
      `Cancel ${rules.full_refund_days} or more days before check-in for a full refund.`,
      `Cancel ${span} before for ${part} of the total back.`,
      after,
    ];
  }
  const { fullBy, halfBy } = refundCutoffs(checkIn, today, rules);
  if (!fullBy && !halfBy)
    return ['These dates are too close to check-in for a refund if you cancel.'];
  const lines: string[] = [];
  if (fullBy) lines.push(`Full refund if you cancel by ${formatDate(fullBy, today)}.`);
  if (halfBy)
    lines.push(
      `${capitalise(part)} of the total back if you cancel by ${formatDate(halfBy, today)}.`,
    );
  lines.push(after);
  return lines;
}

export type ChosenDates = { checkIn: IsoDate; checkOut: IsoDate };

/** The fixed bar: the quote_booking() total and "Book 25–27 Dec", or the nightly price and "Choose dates". */
export function bookingBar(
  stay: StayFacts,
  dates: ChosenDates | null,
  quote: { nights: number; total_kobo: number } | null,
  today: IsoDate,
): { price: string; caption: string; actionLabel: string; canBook: boolean } {
  if (!dates) {
    return {
      price: formatNaira(stay.nightly_price_kobo),
      caption: 'a night',
      actionLabel: 'Choose dates',
      canBook: false,
    };
  }
  const actionLabel = `Book ${formatDateRange(dates.checkIn, dates.checkOut, today)}`;
  if (!quote) {
    return {
      price: formatNaira(stay.nightly_price_kobo),
      caption: 'a night',
      actionLabel,
      canBook: false,
    };
  }
  return {
    price: formatNaira(quote.total_kobo),
    caption: `${count(quote.nights, 'night')}, all fees included`,
    actionLabel,
    canBook: true,
  };
}

/** What to do when quote_booking() refuses. Codes come from api.ts; wording lives here only. */
export function quoteNote(
  code:
    'listing_unavailable' | 'invalid_dates' | 'invalid_nights' | 'too_many_guests' | 'unavailable',
  stay: StayFacts,
): string {
  switch (code) {
    case 'invalid_nights':
      return stay.min_nights > 1
        ? `This stay takes ${stay.min_nights} to ${stay.max_nights} nights. Choose other dates.`
        : `This stay takes up to ${count(stay.max_nights, 'night')}. Choose other dates.`;
    case 'too_many_guests':
      return `This stay has room for up to ${count(stay.max_guests, 'guest')}. Go back and search for fewer guests.`;
    case 'invalid_dates':
      return 'Choose dates from today onwards.';
    case 'listing_unavailable':
      return "This stay isn't taking bookings right now.";
    case 'unavailable':
      return "We couldn't get the price right now. Try again in a moment.";
  }
}

/** True when any night from check-in up to (not including) check-out is taken. */
export function datesTaken(dates: ChosenDates, taken: ReadonlySet<IsoDate>): boolean {
  for (let d = dates.checkIn; d < dates.checkOut; d = addDays(d, 1)) {
    if (taken.has(d)) return true;
  }
  return false;
}

/** docs/06 wording for dates that were free when found but are taken now. */
export const OWN_HOLD_NOTE = 'We are holding these dates for you. Pay to book them.';
export const TAKEN_NOTE = 'Someone just booked these dates. Pick other dates to continue.';

export type PlaceStep = { slug: string; name: string; kind: string };

/** "Apartment in Lekki Phase 1, Lagos": the type, the area and its city. */
export function whereLine(type: StayFacts['property_type'], chain: readonly PlaceStep[]): string {
  const what = capitalise(TYPE_WORDS[type]);
  const area = chain[0];
  if (!area) return what;
  const city = chain.find((p) => p.kind === 'city');
  const where = city && city !== area ? `${area.name}, ${city.name}` : area.name;
  return `${what} in ${where}`;
}

/** Power comes first on every stay page, so say when none is listed (docs/06). */
export function noPowerLine(tags: readonly string[]): string | null {
  return tags.some((t) => POWER.includes(t)) ? null : 'No backup power listed';
}

export function chosenDatesLine(dates: ChosenDates | null, today: IsoDate): string {
  if (!dates) return 'No dates chosen yet';
  const nights = nightsBetween(dates.checkIn, dates.checkOut);
  return `${formatDateRange(dates.checkIn, dates.checkOut, today)} · ${count(nights, 'night')}`;
}

/** Above the calendar: what to tap next, the shortest stay, and why a choice started again. */
export function calendarWords(
  draft: { checkIn?: IsoDate; checkOut?: IsoDate },
  restarted: boolean,
  stay: { min_nights: number; max_nights: number },
  today: IsoDate,
): string {
  const shortest =
    stay.min_nights > 1 ? ` The shortest stay is ${count(stay.min_nights, 'night')}.` : '';
  if (!draft.checkIn || draft.checkOut) return `Crossed-out nights are taken.${shortest}`;
  const day = formatDate(draft.checkIn, today);
  return restarted
    ? `Those dates can't be booked together, so check-in is now ${day}. Choose check-out.${shortest}`
    : `Check-in ${day}. Now choose check-out.${shortest}`;
}
