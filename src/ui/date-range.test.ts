import { dayState, pickDate, type DateRange } from './date-range';

const today = '2026-12-22';
// Nights that can't be booked: someone is staying the nights of 28 and 29 Dec.
const unavailable = new Set(['2026-12-28', '2026-12-29']);
const ctx = { today, unavailable, maxNights: 90 };
const empty: DateRange = {};

describe('pickDate', () => {
  it('first tap picks check-in, second picks check-out', () => {
    const a = pickDate(empty, '2026-12-25', ctx);
    expect(a).toEqual({ checkIn: '2026-12-25' });
    expect(pickDate(a, '2026-12-27', ctx)).toEqual({
      checkIn: '2026-12-25',
      checkOut: '2026-12-27',
    });
  });

  it('a tap on or before check-in starts again from that day', () => {
    const a = { checkIn: '2026-12-25' };
    expect(pickDate(a, '2026-12-24', ctx)).toEqual({ checkIn: '2026-12-24' });
    expect(pickDate(a, '2026-12-25', ctx)).toEqual({ checkIn: '2026-12-25' });
  });

  it('a tap after a full range starts a new one', () => {
    const full = { checkIn: '2026-12-23', checkOut: '2026-12-25' };
    expect(pickDate(full, '2026-12-26', ctx)).toEqual({ checkIn: '2026-12-26' });
  });

  it('allows checking out on the morning a booked night starts', () => {
    expect(pickDate({ checkIn: '2026-12-26' }, '2026-12-28', ctx)).toEqual({
      checkIn: '2026-12-26',
      checkOut: '2026-12-28',
    });
  });

  it('never makes a range across nights that are taken', () => {
    // 26 to 30 would include the nights of 28 and 29, so 30 becomes a new check-in.
    expect(pickDate({ checkIn: '2026-12-26' }, '2026-12-30', ctx)).toEqual({
      checkIn: '2026-12-30',
    });
  });

  it('ignores past days and taken nights as check-in', () => {
    expect(pickDate(empty, '2026-12-21', ctx)).toBe(empty);
    expect(pickDate(empty, '2026-12-28', ctx)).toBe(empty);
  });

  it('starts again when the stay would be longer than the limit', () => {
    const r = pickDate({ checkIn: '2027-01-01' }, '2027-04-02', ctx); // 91 nights
    expect(r).toEqual({ checkIn: '2027-04-02' });
  });

  it('lets today be the check-in', () => {
    expect(pickDate(empty, today, ctx)).toEqual({ checkIn: today });
  });
});

describe('dayState', () => {
  it('marks past days and taken nights', () => {
    expect(dayState('2026-12-21', empty, ctx)).toMatchObject({ disabled: true, past: true });
    expect(dayState('2026-12-28', empty, ctx)).toMatchObject({ disabled: true, unavailable: true });
  });

  it('enables a taken night as check-out when the nights before it are free', () => {
    expect(dayState('2026-12-28', { checkIn: '2026-12-26' }, ctx)).toMatchObject({
      disabled: false,
      unavailable: true,
    });
  });

  it('marks the start, end and days between', () => {
    const r = { checkIn: '2026-12-23', checkOut: '2026-12-26' };
    expect(dayState('2026-12-23', r, ctx)).toMatchObject({ start: true, inRange: false });
    expect(dayState('2026-12-24', r, ctx)).toMatchObject({ inRange: true });
    expect(dayState('2026-12-26', r, ctx)).toMatchObject({ end: true });
    expect(dayState('2026-12-27', r, ctx)).toMatchObject({ inRange: false, end: false });
  });
});

describe('minimum stay', () => {
  const ctx = { today: '2026-12-23', unavailable: new Set<string>(), maxNights: 28, minNights: 2 };
  it('does not end a stay before the minimum, and starts again instead', () => {
    expect(pickDate({ checkIn: '2026-12-25' }, '2026-12-26', ctx)).toEqual({
      checkIn: '2026-12-26',
    });
    expect(pickDate({ checkIn: '2026-12-25' }, '2026-12-27', ctx)).toEqual({
      checkIn: '2026-12-25',
      checkOut: '2026-12-27',
    });
  });
});
