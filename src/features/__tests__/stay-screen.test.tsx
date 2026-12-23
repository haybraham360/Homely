// The stay page with a stand-in server. Key promises from BUILD_PLAN Phase 5: the price is the
// one quote_booking() gives, and the page never asks for the exact address or host phone.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';

import { withFilters } from '../search/filters';
import { StayScreen } from '../stay/stay-screen';
import { stayHref } from '../stay/stay-params';

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: jest.fn(() => ({})),
}));

// Dates are fixed so the wording doesn't change with the day the tests run.
jest.mock('@/lib/dates', () => ({
  ...jest.requireActual('@/lib/dates'),
  todayInLagos: () => '2026-12-23',
}));

const LISTING = {
  id: 'stay-1',
  title: 'Quiet two-bedroom off Admiralty Way',
  description: 'A calm second-floor flat on a side street.',
  property_type: 'apartment',
  area_slug: 'lekki-phase-1',
  public_lat: 6.4471,
  public_lng: 3.473,
  max_guests: 4,
  bedrooms: 2,
  beds: 2,
  bathrooms: 2,
  nightly_price_kobo: 13_500_000,
  cleaning_fee_kobo: 1_500_000,
  tags: ['wifi', 'pool', 'kitchen', 'smart_tv', 'security', 'power_24_7', 'parking', 'quiet'],
  pets_allowed: false,
  events_allowed: false,
  smoking_allowed: false,
  check_in_time: '14:00:00',
  check_out_time: '11:00:00',
  min_nights: 1,
  max_nights: 28,
  is_sample: false,
  host_id: 'host-1',
};

const TAGS = [
  ['power_24_7', '24-hour power', 'amenity'],
  ['wifi', 'Wi-Fi', 'amenity'],
  ['pool', 'Swimming pool', 'amenity'],
  ['kitchen', 'Kitchen', 'amenity'],
  ['smart_tv', 'Smart TV', 'amenity'],
  ['security', '24-hour security', 'amenity'],
  ['parking', 'Parking', 'amenity'],
  ['quiet', 'Quiet', 'vibe'],
].map(([slug, label, kind]) => ({ slug, label, kind }));

const PLACES = [
  { slug: 'lekki-phase-1', name: 'Lekki Phase 1', kind: 'area', parent_slug: 'lekki' },
  { slug: 'lekki', name: 'Lekki', kind: 'zone', parent_slug: 'lagos' },
  { slug: 'lagos', name: 'Lagos', kind: 'city', parent_slug: null },
];

const QUOTE = {
  nights: 2,
  nightly_price_kobo: 13_500_000,
  subtotal_kobo: 27_000_000,
  cleaning_fee_kobo: 1_500_000,
  service_fee_kobo: 2_850_000,
  tax_kobo: 0,
  total_kobo: 31_350_000,
};

let listing: typeof LISTING | null = LISTING;
let taken: string[] = [];
let quote: () => Response = () => json([QUOTE]);
let urls: string[] = [];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  listing = LISTING;
  taken = [];
  quote = () => json([QUOTE]);
  urls = [];
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'stay-1' });
  global.fetch = jest.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url);
    if (url.includes('/rest/v1/listings?')) return json(listing ? [listing] : []);
    if (url.includes('/rest/v1/listing_photos'))
      return json([{ path: 'x/1.jpg', alt: 'Living room' }]);
    if (url.includes('/rest/v1/public_profiles'))
      return json([{ first_name: 'Tola', avatar_path: null }]);
    if (url.includes('/rest/v1/places')) return json(PLACES);
    if (url.includes('/rest/v1/tags')) return json(TAGS);
    if (url.includes('/rpc/unavailable_nights')) return json(taken.map((night) => ({ night })));
    if (url.includes('/rpc/is_available')) return json(true);
    if (url.includes('/rpc/quote_booking')) return quote();
    if (url.includes('/rpc/refund_rules'))
      return json([{ full_refund_days: 5, partial_refund_days: 2, partial_refund_bps: 5000 }]);
    return json({ message: 'not found' }, 404);
  }) as typeof fetch;
});

afterEach(() => onlineManager.setOnline(true));

function wrap(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function openWith(filters: Parameters<typeof withFilters>[0]) {
  jest
    .mocked(useLocalSearchParams)
    .mockReturnValue(stayHref('stay-1', withFilters(filters)).params);
}

describe('Stay', () => {
  it('shows the stay with no search: nightly price, Choose dates and the general rules', async () => {
    await render(wrap(<StayScreen />));
    expect(await screen.findByText('Quiet two-bedroom off Admiralty Way')).toBeOnTheScreen();
    expect(screen.getByText('4 guests · 2 bedrooms · 2 beds · 2 bathrooms')).toBeOnTheScreen();
    expect(screen.getByText('Apartment in Lekki Phase 1, Lagos')).toBeOnTheScreen();
    expect(screen.getByText('Hosted by Tola')).toBeOnTheScreen();
    expect(screen.queryByText('Matches your search')).toBeNull();
    expect(screen.getByText('₦135,000')).toBeOnTheScreen();
    expect(screen.getByText('a night')).toBeOnTheScreen();
    expect(
      await screen.findByText('Cancel 5 or more days before check-in for a full refund.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Check in after 2 pm')).toBeOnTheScreen();
    expect(screen.getByText('Locations are approximate until you book.')).toBeOnTheScreen();
    expect(urls.some((u) => u.includes('quote_booking'))).toBe(false);
  });

  it('puts power and security first, shows four, then all', async () => {
    await render(wrap(<StayScreen />));
    const all = await screen.findByRole('button', { name: 'Show all 7 features' });
    const shown = ['24-hour power', '24-hour security', 'Wi-Fi', 'Swimming pool'];
    for (const f of shown) expect(screen.getByText(f)).toBeOnTheScreen();
    expect(screen.queryByText('Parking')).toBeNull();
    await fireEvent.press(all);
    expect(screen.getByText('Parking')).toBeOnTheScreen();
  });

  it('follows the search: matches, the quote_booking() total and Book with the dates', async () => {
    openWith({
      place_slugs: ['lekki'],
      check_in: '2026-12-25',
      check_out: '2026-12-27',
      guests: 2,
      amenities: ['pool'],
    });
    await render(wrap(<StayScreen />));
    expect(await screen.findByText('Matches your search')).toBeOnTheScreen();
    expect(screen.getByText('In Lekki Phase 1')).toBeOnTheScreen();
    expect(await screen.findByText('Free 25–27 Dec')).toBeOnTheScreen();
    expect(screen.getByText('Room for 2 guests')).toBeOnTheScreen();
    expect(await screen.findByText('₦313,500')).toBeOnTheScreen();
    expect(screen.getByText('2 nights, all fees included')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /Book 25–27 Dec/ })).toBeOnTheScreen();
    expect(screen.getByText('Half of the total back if you cancel by 23 Dec.')).toBeOnTheScreen();
    const quoteCall = urls.find((u) => u.includes('quote_booking'));
    expect(quoteCall).toBeDefined();
  });

  it('says when the chosen dates are taken, without asking for a price', async () => {
    taken = ['2026-12-26'];
    openWith({ check_in: '2026-12-25', check_out: '2026-12-27' });
    await render(wrap(<StayScreen />));
    expect(
      await screen.findByText('Someone just booked these dates. Pick other dates to continue.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('₦135,000')).toBeOnTheScreen();
    expect(urls.some((u) => u.includes('quote_booking'))).toBe(false);
  });

  it('says what to change when quote_booking() refuses the dates', async () => {
    quote = () => json({ code: 'P0001', message: 'invalid_nights' }, 400);
    openWith({ check_in: '2026-12-25', check_out: '2026-12-27' });
    await render(wrap(<StayScreen />));
    expect(
      await screen.findByText('This stay takes up to 28 nights. Choose other dates.'),
    ).toBeOnTheScreen();
  });

  it('offers Try again when the price fails, and nothing to tap when there are too many guests', async () => {
    quote = () => json({ message: 'boom' }, 500);
    openWith({ check_in: '2026-12-25', check_out: '2026-12-27' });
    const first = await render(wrap(<StayScreen />));
    // The price is retried twice (about 3 seconds) before it gives up.
    expect(
      await screen.findByRole('button', { name: 'Try again' }, { timeout: 6000 }),
    ).toBeOnTheScreen();
    await first.unmount();

    quote = () => json({ code: 'P0001', message: 'too_many_guests' }, 400);
    openWith({ check_in: '2026-12-25', check_out: '2026-12-27', guests: 9 });
    await render(wrap(<StayScreen />));
    expect(
      await screen.findByText(
        'This stay has room for up to 4 guests. Go back and search for fewer guests.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /Book 25–27 Dec/ })).toBeDisabled();
  }, 10_000);

  it('shows the chosen dates and the line under the title', async () => {
    openWith({ check_in: '2026-12-25', check_out: '2026-12-27' });
    await render(wrap(<StayScreen />));
    expect(await screen.findByText('25–27 Dec · 2 nights')).toBeOnTheScreen();
    expect(screen.getByText('Apartment in Lekki Phase 1, Lagos')).toBeOnTheScreen();
  });

  it('says a paused or missing stay is not available', async () => {
    listing = null;
    await render(wrap(<StayScreen />));
    expect(await screen.findByText("This stay isn't available")).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Go back' })).toBeOnTheScreen();
  });

  it('labels a sample stay', async () => {
    listing = { ...LISTING, is_sample: true };
    await render(wrap(<StayScreen />));
    expect(await screen.findByText('Sample stay')).toBeOnTheScreen();
  });

  it('shows the offline state when there is no connection', async () => {
    onlineManager.setOnline(false);
    await render(wrap(<StayScreen />));
    expect(await screen.findByText('No connection')).toBeOnTheScreen();
  });

  it('asks only for public columns, never the address or host phone', async () => {
    await render(wrap(<StayScreen />));
    await screen.findByText('Quiet two-bedroom off Admiralty Way');
    await waitFor(() => expect(urls.some((u) => u.includes('/rest/v1/listings?'))).toBe(true));
    const asked = urls.filter((u) => u.includes('/rest/v1/'));
    expect(
      asked.some((u) => /address|phone|private|access_instructions/i.test(decodeURIComponent(u))),
    ).toBe(false);
    expect(asked.some((u) => decodeURIComponent(u).includes('select=*'))).toBe(false);
  });
});
