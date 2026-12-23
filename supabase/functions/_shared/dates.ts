// Stay dates are plain 'YYYY-MM-DD' strings in Africa/Lagos time.
// Nothing here reads the phone's time zone: arithmetic uses Date.UTC and
// getUTC* only, and Lagos is always UTC+1 (no daylight saving).

export type IsoDate = string;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

type Parts = { y: number; m: number; d: number };

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function tryParse(value: string): Parts | null {
  const match = ISO.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

function parse(value: string): Parts {
  const parts = tryParse(value);
  if (!parts) throw new RangeError('Expected a real date written as YYYY-MM-DD');
  return parts;
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function fromUtcMs(ms: number): IsoDate {
  const date = new Date(ms);
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function toUtcMs(value: string): number {
  const { y, m, d } = parse(value);
  return Date.UTC(y, m - 1, d);
}

export function isIsoDate(value: string): boolean {
  return tryParse(value) !== null;
}

/** Today's date in Lagos. Pass a time in milliseconds to test. */
export function todayInLagos(nowMs: number = Date.now()): IsoDate {
  return fromUtcMs(nowMs + LAGOS_OFFSET_MS);
}

export function addDays(value: IsoDate, days: number): IsoDate {
  return fromUtcMs(toUtcMs(value) + days * DAY_MS);
}

export function nightsBetween(checkIn: IsoDate, checkOut: IsoDate): number {
  return Math.round((toUtcMs(checkOut) - toUtcMs(checkIn)) / DAY_MS);
}

export function compareDates(a: IsoDate, b: IsoDate): number {
  return toUtcMs(a) - toUtcMs(b);
}

/** '25 Dec', or '2 Jan 2027' when it isn't this year. */
export function formatDate(value: IsoDate, today: IsoDate): string {
  const { y, m, d } = parse(value);
  const sameYear = y === parse(today).y;
  return `${d} ${MONTHS_SHORT[m - 1]}${sameYear ? '' : ` ${y}`}`;
}

/** '25–27 Dec', '29 Nov – 2 Dec', '3–6 Apr 2027', '30 Dec 2026 – 2 Jan 2027'. */
export function formatDateRange(checkIn: IsoDate, checkOut: IsoDate, today: IsoDate): string {
  const a = parse(checkIn);
  const b = parse(checkOut);
  const thisYear = parse(today).y;

  if (a.y !== b.y) {
    return `${a.d} ${MONTHS_SHORT[a.m - 1]} ${a.y} – ${b.d} ${MONTHS_SHORT[b.m - 1]} ${b.y}`;
  }
  const year = a.y === thisYear ? '' : ` ${a.y}`;
  if (a.m === b.m) {
    return `${a.d}–${b.d} ${MONTHS_SHORT[a.m - 1]}${year}`;
  }
  return `${a.d} ${MONTHS_SHORT[a.m - 1]} – ${b.d} ${MONTHS_SHORT[b.m - 1]}${year}`;
}

/**
 * "This weekend": the first Friday on or after today, to Sunday (docs/reference/search-parser-prompt.md).
 * On a Saturday or Sunday that is the next Friday (owner decision, docs/13).
 */
export function thisWeekend(today: IsoDate): { check_in: IsoDate; check_out: IsoDate } {
  const day = new Date(toUtcMs(today)).getUTCDay();
  const checkIn = addDays(today, (5 - day + 7) % 7);
  return { check_in: checkIn, check_out: addDays(checkIn, 2) };
}

/** 'Friday'. */
export function weekdayLong(value: IsoDate): string {
  const { y, m, d } = parse(value);
  return WEEKDAYS_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
}

/** 'Friday 25 December 2026', for screen readers. */
export function formatDayLong(value: IsoDate): string {
  const { y, m, d } = parse(value);
  return `${weekdayLong(value)} ${d} ${MONTHS_LONG[m - 1]} ${y}`;
}

/** 'December 2026'. Month is 1 to 12. */
export function formatMonth(year: number, month: number): string {
  return `${MONTHS_LONG[month - 1]} ${year}`;
}

/** Weeks of a month, Monday first. Empty cells are null. Month is 1 to 12. */
export function monthGrid(year: number, month: number): (IsoDate | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 = Sunday
  const leading = (first + 6) % 7;
  const cells: (IsoDate | null)[] = Array.from({ length: leading }, () => null);
  const total = daysInMonth(year, month);
  for (let d = 1; d <= total; d += 1) {
    cells.push(`${pad(year, 4)}-${pad(month)}-${pad(d)}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (IsoDate | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
