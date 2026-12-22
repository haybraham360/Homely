import { formatNaira, formatNairaShort } from './money';

describe('formatNaira', () => {
  it('shows whole naira with commas', () => {
    expect(formatNaira(13_500_000)).toBe('₦135,000');
    expect(formatNaira(31_350_000)).toBe('₦313,500');
    expect(formatNaira(110_000_000)).toBe('₦1,100,000');
  });

  it('shows small amounts and zero', () => {
    expect(formatNaira(0)).toBe('₦0');
    expect(formatNaira(100)).toBe('₦1');
    expect(formatNaira(99_900)).toBe('₦999');
    expect(formatNaira(100_000)).toBe('₦1,000');
  });

  it('shows kobo only when there are some', () => {
    expect(formatNaira(2_850_050)).toBe('₦28,500.50');
    expect(formatNaira(1)).toBe('₦0.01');
    expect(formatNaira(2_850_000)).toBe('₦28,500');
  });

  it('puts the minus sign before the naira sign', () => {
    expect(formatNaira(-500_000)).toBe('-₦5,000');
    expect(formatNaira(-50)).toBe('-₦0.50');
  });

  it('refuses anything that is not a whole number of kobo', () => {
    expect(() => formatNaira(10.5)).toThrow(RangeError);
    expect(() => formatNaira(Number.NaN)).toThrow(RangeError);
    expect(() => formatNaira(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => formatNaira(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });

  it('handles the largest safe amount exactly', () => {
    expect(formatNaira(Number.MAX_SAFE_INTEGER)).toBe('₦90,071,992,547,409.91');
  });
});

describe('formatNairaShort (map pins only)', () => {
  it('shows thousands as k, rounded to the nearest thousand', () => {
    expect(formatNairaShort(13_500_000)).toBe('₦135k');
    expect(formatNairaShort(14_849_900)).toBe('₦148k');
    expect(formatNairaShort(14_850_000)).toBe('₦149k');
    expect(formatNairaShort(100_000)).toBe('₦1k');
  });

  it('shows amounts under a thousand naira in full', () => {
    expect(formatNairaShort(95_000)).toBe('₦950');
    expect(formatNairaShort(0)).toBe('₦0');
  });

  it('shows millions as m with at most one decimal', () => {
    expect(formatNairaShort(110_000_000)).toBe('₦1.1m');
    expect(formatNairaShort(100_000_000)).toBe('₦1m');
    expect(formatNairaShort(99_960_000)).toBe('₦1m');
    expect(formatNairaShort(254_000_000)).toBe('₦2.5m');
  });

  it('refuses bad input', () => {
    expect(() => formatNairaShort(1.5)).toThrow(RangeError);
    expect(() => formatNairaShort(-100)).toThrow(RangeError);
  });
});
