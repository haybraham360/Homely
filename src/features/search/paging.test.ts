import { nextPage, PAGE_SIZE } from './paging';
import { filters, listing, response } from './test-data';

const page = (n: number) => Array.from({ length: n }, (_, i) => listing({ id: `id-${i}` }));

describe('nextPage', () => {
  it('asks for the next 20 with the first answer’s filters and never the text', () => {
    const lekki = filters({ place_slugs: ['lekki'] });
    const first = response({ filters: lekki, total: 45, listings: page(PAGE_SIZE) });
    expect(nextPage([first])).toEqual({ offset: 20, filters: lekki });
    const second = response({ filters: lekki, total: 45, listings: page(PAGE_SIZE) });
    expect(nextPage([first, second])).toEqual({ offset: 40, filters: lekki });
  });

  it('stops at the end', () => {
    expect(nextPage([response({ total: 3, listings: page(3) })])).toBeUndefined();
    expect(nextPage([response({ total: 20, listings: page(20) })])).toBeUndefined();
    expect(nextPage([])).toBeUndefined();
  });
});
