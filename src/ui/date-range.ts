// Rules for picking stay dates in the calendar. Pure functions, all on
// 'YYYY-MM-DD' strings. A date in `unavailable` is a night that can't be booked.
import { addDays, compareDates, nightsBetween, type IsoDate } from '@/lib/dates';

export type DateRange = { checkIn?: IsoDate; checkOut?: IsoDate };

export type PickContext = {
  today: IsoDate;
  unavailable: ReadonlySet<IsoDate>;
  maxNights: number;
  /** The stay's shortest booking. 1 when left out. */
  minNights?: number;
};

function nightsFree(from: IsoDate, to: IsoDate, unavailable: ReadonlySet<IsoDate>): boolean {
  for (let night = from; compareDates(night, to) < 0; night = addDays(night, 1)) {
    if (unavailable.has(night)) return false;
  }
  return true;
}

function canCheckIn(date: IsoDate, ctx: PickContext): boolean {
  return compareDates(date, ctx.today) >= 0 && !ctx.unavailable.has(date);
}

function canCheckOut(checkIn: IsoDate, date: IsoDate, ctx: PickContext): boolean {
  const nights = nightsBetween(checkIn, date);
  return (
    nights >= (ctx.minNights ?? 1) &&
    nights <= ctx.maxNights &&
    nightsFree(checkIn, date, ctx.unavailable)
  );
}

/** What a tap on `date` does to the range. Returns the same object when the tap does nothing. */
export function pickDate(range: DateRange, date: IsoDate, ctx: PickContext): DateRange {
  if (range.checkIn && !range.checkOut && canCheckOut(range.checkIn, date, ctx)) {
    return { checkIn: range.checkIn, checkOut: date };
  }
  if (canCheckIn(date, ctx)) return { checkIn: date };
  return range;
}

export type DayState = {
  disabled: boolean;
  past: boolean;
  unavailable: boolean;
  start: boolean;
  end: boolean;
  inRange: boolean;
  today: boolean;
};

export function dayState(date: IsoDate, range: DateRange, ctx: PickContext): DayState {
  const past = compareDates(date, ctx.today) < 0;
  const unavailable = ctx.unavailable.has(date);
  const pendingCheckOut =
    range.checkIn !== undefined &&
    range.checkOut === undefined &&
    canCheckOut(range.checkIn, date, ctx);
  const start = range.checkIn === date;
  const end = range.checkOut === date;
  const inRange =
    range.checkIn !== undefined &&
    range.checkOut !== undefined &&
    compareDates(date, range.checkIn) > 0 &&
    compareDates(date, range.checkOut) < 0;

  return {
    disabled: past || (unavailable && !pendingCheckOut && !end),
    past,
    unavailable,
    start,
    end,
    inRange,
    today: date === ctx.today,
  };
}
