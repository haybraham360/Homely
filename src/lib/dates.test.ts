import {
  thisWeekend,
  addDays,
  compareDates,
  formatDate,
  formatDateRange,
  formatDayLong,
  weekdayLong,
  formatMonth,
  isIsoDate,
  monthGrid,
  nightsBetween,
  todayInLagos,
} from './dates';

const TODAY = '2026-12-22';

describe('isIsoDate', () => {
  it('accepts real calendar dates', () => {
    expect(isIsoDate('2026-12-25')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
  });

  it('rejects anything else', () => {
    for (const bad of [
      '2026-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-12-32',
      '26-12-25',
      '2026-1-5',
      '2026-12-25T00:00',
      '',
      'tomorrow',
    ]) {
      expect(isIsoDate(bad)).toBe(false);
    }
  });
});

describe('todayInLagos', () => {
  it('uses Lagos time (UTC+1), whatever the phone is set to', () => {
    // 23:30 UTC on 22 Dec is already 00:30 on 23 Dec in Lagos.
    expect(todayInLagos(Date.UTC(2026, 11, 22, 23, 30))).toBe('2026-12-23');
    // 22:59 UTC is still 23:59 on the same day in Lagos.
    expect(todayInLagos(Date.UTC(2026, 11, 22, 22, 59))).toBe('2026-12-22');
    expect(todayInLagos(Date.UTC(2026, 11, 31, 23, 0))).toBe('2027-01-01');
  });
});

describe('date arithmetic', () => {
  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-22', 0)).toBe('2026-12-22');
  });

  it('counts nights', () => {
    expect(nightsBetween('2026-12-25', '2026-12-27')).toBe(2);
    expect(nightsBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(nightsBetween('2026-12-27', '2026-12-25')).toBe(-2);
  });

  it('compares', () => {
    expect(compareDates('2026-12-25', '2026-12-27')).toBeLessThan(0);
    expect(compareDates('2027-01-01', '2026-12-31')).toBeGreaterThan(0);
    expect(compareDates('2026-12-25', '2026-12-25')).toBe(0);
  });

  it('refuses dates that are not plain YYYY-MM-DD', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
    expect(() => nightsBetween('2026-12-25', 'soon')).toThrow(RangeError);
  });
});

describe('formatDate', () => {
  it('leaves out the year when it is this year', () => {
    expect(formatDate('2026-12-25', TODAY)).toBe('25 Dec');
    expect(formatDate('2026-01-05', TODAY)).toBe('5 Jan');
  });

  it('adds the year when it is not this year', () => {
    expect(formatDate('2027-01-02', TODAY)).toBe('2 Jan 2027');
  });
});

describe('formatDateRange', () => {
  it('shares the month when both dates are in it', () => {
    expect(formatDateRange('2026-12-25', '2026-12-27', TODAY)).toBe('25–27 Dec');
  });

  it('names both months when they differ', () => {
    expect(formatDateRange('2026-11-29', '2026-12-02', TODAY)).toBe('29 Nov – 2 Dec');
  });

  it('adds the year once when the stay is in another year', () => {
    expect(formatDateRange('2027-04-03', '2027-04-06', TODAY)).toBe('3–6 Apr 2027');
    expect(formatDateRange('2027-04-29', '2027-05-02', TODAY)).toBe('29 Apr – 2 May 2027');
  });

  it('adds both years when the stay crosses into a new year', () => {
    expect(formatDateRange('2026-12-30', '2027-01-02', TODAY)).toBe('30 Dec 2026 – 2 Jan 2027');
  });
});

describe('formatDayLong', () => {
  it('gives the weekday and full date', () => {
    expect(formatDayLong('2026-12-25')).toBe('Friday 25 December 2026');
    expect(formatDayLong('2027-01-04')).toBe('Monday 4 January 2027');
  });
});

describe('weekdayLong', () => {
  it('names the day of the week in Lagos, whatever the phone says', () => {
    expect(weekdayLong('2026-12-25')).toBe('Friday');
    expect(weekdayLong('2026-12-27')).toBe('Sunday');
    expect(weekdayLong('2027-01-04')).toBe('Monday');
  });
});

describe('formatMonth', () => {
  it('names the month and year', () => {
    expect(formatMonth(2026, 12)).toBe('December 2026');
    expect(formatMonth(2027, 1)).toBe('January 2027');
  });
});

describe('monthGrid', () => {
  it('lays out weeks starting on Monday, with blanks before the 1st', () => {
    // 1 December 2026 is a Tuesday.
    const weeks = monthGrid(2026, 12);
    expect(weeks[0]).toEqual([
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(weeks.at(-1)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      null,
      null,
      null,
    ]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it('handles February in a leap year', () => {
    expect(monthGrid(2028, 2).flat().filter(Boolean)).toHaveLength(29);
  });
});

describe('thisWeekend', () => {
  it('is the first Friday on or after today, to Sunday', () => {
    expect(thisWeekend('2026-12-22')).toEqual({ check_in: '2026-12-25', check_out: '2026-12-27' }); // Tuesday
    expect(thisWeekend('2026-12-25')).toEqual({ check_in: '2026-12-25', check_out: '2026-12-27' }); // Friday
    expect(thisWeekend('2026-12-26')).toEqual({ check_in: '2027-01-01', check_out: '2027-01-03' }); // Saturday
    expect(thisWeekend('2026-12-27')).toEqual({ check_in: '2027-01-01', check_out: '2027-01-03' }); // Sunday
  });
});
