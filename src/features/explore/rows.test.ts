import { homeRows, rowRequest, visibleRows } from './rows';

const lagos = { slug: 'lagos', name: 'Lagos' };

describe('homeRows', () => {
  const rows = homeRows(lagos, '2026-12-22');

  it('are the five rows from docs/07, in the chosen city', () => {
    expect(rows.map((r) => r.title)).toEqual([
      'Free this weekend in Lagos',
      'Room for the whole family',
      '24-hour power under ₦80,000',
      'Good for work trips',
      'Close to the water',
    ]);
    for (const row of rows) expect(row.filters.place_slugs).toEqual(['lagos']);
  });

  it('use the coming Friday to Sunday, and say which dates the totals are for', () => {
    expect([rows[0]!.filters.check_in, rows[0]!.filters.check_out]).toEqual(['2026-12-25', '2026-12-27']);
    expect(rows[0]!.caption).toBe('Totals for 25–27 Dec');
    expect(rows[1]!.caption).toBeNull();
  });

  it('keep money in kobo', () => {
    expect(rows[2]!.filters.nightly_max_kobo).toBe(8_000_000);
    expect(rows[2]!.filters.amenities).toEqual(['power_24_7']);
  });

  it('never send text, so they never call Claude', () => {
    for (const row of rows) {
      const request = rowRequest(row);
      expect(request.text).toBeNull();
      expect(request.filters).toBe(row.filters);
    }
  });
});

describe('visibleRows', () => {
  it('hides a row with fewer than three stays', () => {
    const rows = homeRows(lagos, '2026-12-22');
    const counts = new Map([
      ['weekend', 3],
      ['family', 2],
      ['power', 0],
      ['work', 7],
    ]);
    // "water" is still loading, so it stays until its count is known.
    expect(visibleRows(rows, (r) => counts.get(r.id)).map((r) => r.id)).toEqual(['weekend', 'work', 'water']);
  });
});
