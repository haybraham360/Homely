import { EMPTY_FILTERS, withFilters } from '@/features/search/filters';

import { filtersFromParam, stayHref } from './stay-params';

describe('stay params', () => {
  it('round-trips the filters a stay was found with', () => {
    const filters = withFilters({ guests: 2, check_in: '2026-12-25', check_out: '2026-12-27' });
    const href = stayHref('abc', filters);
    expect(filtersFromParam(href.params.filters)).toEqual(filters);
  });

  it('ignores missing or broken filters', () => {
    expect(filtersFromParam(undefined)).toBeNull();
    expect(filtersFromParam('{not json')).toBeNull();
    expect(filtersFromParam(JSON.stringify({ guests: 'many' }))).toBeNull();
    expect(stayHref('abc', null).params).toEqual({ id: 'abc' });
    expect(filtersFromParam(JSON.stringify(EMPTY_FILTERS))).toEqual(EMPTY_FILTERS);
  });
});
