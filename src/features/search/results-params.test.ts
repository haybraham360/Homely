import { handOff } from './handoff';
import { requestFromParams } from './results-params';

describe('requestFromParams', () => {
  it('runs text only when it was typed in the app', () => {
    const id = handOff('villa in lekki');
    expect(requestFromParams({ s: id })).toEqual({ text: 'villa in lekki', filters: null, id: 0 });
  });

  it('never runs text that came in a link', () => {
    expect(requestFromParams({ text: 'villa in lekki' })).toBeNull();
    expect(requestFromParams({ s: 'guess' })).toBeNull();
  });

  it('runs filters from a link or a home row, which never reach Claude', () => {
    const filters = JSON.stringify({
      place_slugs: ['lekki'],
      excluded_place_slugs: [],
      near_slug: null,
      check_in: null,
      check_out: null,
      window_from: null,
      window_to: null,
      nights: null,
      guests: null,
      bedrooms_min: null,
      beds_min: null,
      bathrooms_min: null,
      property_types: [],
      amenities: [],
      vibes: [],
      nightly_min_kobo: null,
      nightly_max_kobo: null,
      total_max_kobo: null,
      bounds: null,
      pets: false,
      events: false,
      smoking: false,
      sort: 'relevance',
      keywords: null,
    });
    expect(requestFromParams({ filters })?.text).toBeNull();
    expect(requestFromParams({ filters: '{bad json' })).toBeNull();
  });
});
