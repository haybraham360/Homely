// Explore, Search and Results with a stand-in server. The key promise from BUILD_PLAN Phase 4:
// home rows and tapping a part never call Claude, so neither ever sends text.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ExploreScreen } from '../explore/explore-screen';
import type { SearchResult } from '../search/api';
import { ResultsScreen } from '../search/results-screen';
import { SearchScreen } from '../search/search-screen';
import { handOff } from '../search/handoff';
import { filters, listing, response } from '../search/test-data';

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));

type Body = { text: string | null; filters: unknown; offset: number };

const PLACES = [
  { slug: 'lagos', name: 'Lagos', kind: 'city', parent_slug: 'lagos-state' },
  { slug: 'abuja', name: 'Abuja', kind: 'city', parent_slug: 'fct' },
  { slug: 'lekki', name: 'Lekki', kind: 'area', parent_slug: 'lagos-island' },
];

const three = [listing({ id: 'a' }), listing({ id: 'b' }), listing({ id: 'c' })];

let searches: Body[] = [];
let answer: (body: Body) => SearchResult | { status: number } = () =>
  response({ total: 3, listings: three });

afterEach(() => onlineManager.setOnline(true));

beforeEach(async () => {
  searches = [];
  answer = () => response({ total: 3, listings: three });
  await AsyncStorage.clear();
  jest.mocked(router.push).mockClear();
  global.fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('/rest/v1/places')) {
      return new Response(JSON.stringify(PLACES), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const body = JSON.parse(String(init?.body)) as Body;
    searches.push(body);
    const out = answer(body);
    if ('status' in out)
      return new Response(JSON.stringify({ error: { code: 'x', message: 'x' } }), out);
    return new Response(JSON.stringify(out), { status: 200 });
  }) as typeof fetch;
});

function wrap(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return (
    <GestureHandlerRootView>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </GestureHandlerRootView>
  );
}

describe('Explore', () => {
  it('shows the search bar and rows, and rows never send text', async () => {
    await render(wrap(<ExploreScreen />));
    expect(await screen.findByText('Free this weekend in Lagos')).toBeOnTheScreen();
    await waitFor(() => expect(searches.length).toBe(5));
    expect(searches.every((s) => s.text === null)).toBe(true);
    expect(screen.getByRole('button', { name: /Where do you want to stay\?/ })).toBeOnTheScreen();
  });

  it('hides a row with fewer than three stays', async () => {
    answer = (body) =>
      (body.filters as { amenities: string[] }).amenities.includes('power_24_7')
        ? response({ total: 2, listings: three.slice(0, 2) })
        : response({ total: 3, listings: three });
    await render(wrap(<ExploreScreen />));
    expect(await screen.findByText('Room for the whole family')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByText('24-hour power under ₦80,000')).toBeNull());
  });

  it('says what went wrong when nothing can load', async () => {
    answer = () => ({ status: 500 });
    await render(wrap(<ExploreScreen />));
    expect(
      await screen.findByText('Search is not working right now. Try again in a moment.'),
    ).toBeOnTheScreen();
  });

  it('says offline, rather than loading forever, when there is no connection', async () => {
    onlineManager.setOnline(false);
    await render(wrap(<ExploreScreen />));
    expect(
      await screen.findByText("You're offline. We'll load this when you're back."),
    ).toBeOnTheScreen();
    // Still offline after trying again: it must not go blank.
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText("You're offline. We'll load this when you're back."),
    ).toBeOnTheScreen();
  });
});

describe('Search', () => {
  it('runs an example when tapped and remembers it', async () => {
    await render(wrap(<SearchScreen />));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Abeg, Yaba, constant light, no pass 50k' }),
    );
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/results',
      params: { s: expect.any(String) },
    });
    await waitFor(async () =>
      expect(await AsyncStorage.getItem('homely.recent-searches')).toContain('Yaba'),
    );
  });

  it('shows recent searches with a way to clear them', async () => {
    await AsyncStorage.setItem('homely.recent-searches', JSON.stringify(['studio in yaba']));
    await render(wrap(<SearchScreen />));
    expect(await screen.findByRole('button', { name: 'studio in yaba' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear recent searches' }));
    expect(screen.queryByRole('button', { name: 'studio in yaba' })).toBeNull();
  });
});

describe('Results', () => {
  const lekki = filters({ place_slugs: ['lekki'], nightly_max_kobo: 15_000_000 });
  const sentence: SearchResult['sentence'] = [
    { text: 'Stays', field: null },
    { text: ' in ', field: null },
    { text: 'Lekki', field: 'place' },
    { text: ', ', field: null },
    { text: 'under ₦150,000 a night', field: 'price' },
  ];

  function withText(text: string) {
    jest.mocked(useLocalSearchParams).mockReturnValue({ s: handOff(text) });
  }

  it('shows the same stays on the map, and Search this area sends bounds, never text', async () => {
    withText('lekki under 150k');
    answer = () => response({ filters: lekki, sentence, total: 3, listings: three });
    await render(wrap(<ResultsScreen />));
    expect(await screen.findByText('3 stays, best match first')).toBeOnTheScreen();
    const inList = screen.getAllByRole('button', {
      name: /Quiet two-bedroom off Admiralty Way/,
    }).length;
    expect(inList).toBe(3);

    await fireEvent.press(screen.getByRole('button', { name: 'Map' }));
    expect(screen.getByText('Locations are approximate until you book.')).toBeOnTheScreen();
    // The sheet draws its stays once it knows the screen size, which tests don't have.
    await fireEvent(screen.getByTestId('results-sheet-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } },
    });
    // At its lowest height the sheet hides its stays from screen readers on purpose.
    expect(
      screen.getAllByRole('button', {
        name: /Quiet two-bedroom off Admiralty Way/,
        includeHiddenElements: true,
      }),
    ).toHaveLength(inList);
    expect(screen.queryByRole('button', { name: /Search this area/ })).toBeNull();
    // No pin is chosen until someone taps one.
    expect(screen.queryByRole('button', { name: 'Show all stays' })).toBeNull();

    // The map first reports where it settled (wider than asked, to fit the screen):
    // that alone must not offer "Search this area".
    await fireEvent(
      screen.getByTestId('results-map', { includeHiddenElements: true }),
      'regionChangeComplete',
      {
        latitude: 6.44,
        longitude: 3.47,
        latitudeDelta: 0.08,
        longitudeDelta: 0.03,
      },
    );
    expect(screen.queryByRole('button', { name: /Search this area/ })).toBeNull();

    await fireEvent(
      screen.getByTestId('results-map', { includeHiddenElements: true }),
      'regionChangeComplete',
      {
        latitude: 6.6,
        longitude: 3.3,
        latitudeDelta: 0.1,
        longitudeDelta: 0.1,
      },
    );
    await fireEvent.press(screen.getByRole('button', { name: /Search this area/ }));
    await waitFor(() => expect(searches).toHaveLength(2));
    const last = searches[1]!;
    expect(last.text).toBeNull();
    expect(last.filters).toMatchObject({
      place_slugs: [],
      near_slug: null,
      bounds: { north: 6.65, south: 6.55, east: 3.35, west: 3.25 },
    });
    expect(screen.getByTestId('results-map', { includeHiddenElements: true })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'List' }));
    expect(screen.queryByTestId('results-map', { includeHiddenElements: true })).toBeNull();
  });

  it('on the map, a tapped pin shows its stay, and the notes still show', async () => {
    withText('lekki under 150k');
    answer = () =>
      response({
        filters: lekki,
        sentence,
        total: 3,
        listings: [
          listing({ id: 'a', public_lat: 6.4, public_lng: 3.3 }),
          listing({ id: 'b', title: 'Sunny studio in Yaba', public_lat: 6.6, public_lng: 3.6 }),
        ],
        loosened: ['Raised the price limit to ₦180,000'],
      });
    await render(wrap(<ResultsScreen />));
    await fireEvent.press(await screen.findByRole('button', { name: 'Map' }));
    await fireEvent(screen.getByTestId('results-sheet-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } },
    });
    expect(
      screen.getByText('Nothing matched exactly, so we raised the price limit to ₦180,000.', {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(/Sunny studio in Yaba, ₦135,000/, { includeHiddenElements: true }),
    );
    expect(await screen.findByRole('button', { name: 'Show all stays' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Show all stays' }));
    expect(screen.queryByRole('button', { name: 'Show all stays' })).toBeNull();
  });

  it('shows the count, the stays and the notes', async () => {
    withText('lekki under 150k');
    answer = () =>
      response({
        filters: lekki,
        sentence,
        total: 3,
        listings: three,
        used_fallback: true,
        loosened: ['Raised the price limit to ₦180,000'],
      });
    await render(wrap(<ResultsScreen />));
    expect(await screen.findByText('3 stays, best match first')).toBeOnTheScreen();
    expect(
      screen.getByText('Nothing matched exactly, so we raised the price limit to ₦180,000.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('We kept this search simple. Tap any part to correct it.'),
    ).toBeOnTheScreen();
    expect(searches[0]).toEqual({ text: 'lekki under 150k', filters: null, offset: 0 });
  });

  it('tapping a part and changing it sends filters only, never text', async () => {
    withText('lekki under 150k');
    answer = () => response({ filters: lekki, sentence, total: 3, listings: three });
    await render(wrap(<ResultsScreen />));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Price, under ₦150,000 a night' }),
    );
    expect(await screen.findByText('Price')).toBeOnTheScreen();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350));
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Show 3 stays' }));
    await waitFor(() => expect(searches.length).toBeGreaterThanOrEqual(3));
    expect(searches.slice(1).every((s) => s.text === null)).toBe(true);
  });

  it('removing a part runs the search without it', async () => {
    withText('lekki under 150k');
    answer = () => response({ filters: lekki, sentence, total: 3, listings: three });
    await render(wrap(<ResultsScreen />));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Price, under ₦150,000 a night' }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove price limit' }));
    await waitFor(() =>
      expect(
        searches.some(
          (s) => s.text === null && (s.filters as typeof lekki).nightly_max_kobo === null,
        ),
      ).toBe(true),
    );
  });

  const states: [string, Partial<SearchResult> | { status: number }, string][] = [
    [
      'nothing found',
      { outcome: 'nothing_found' },
      'No stay matches all of this. Change one of the yellow parts.',
    ],
    [
      'not a search',
      { outcome: 'not_a_search' },
      'Tell us about the stay you want, like "studio in Yaba for two nights".',
    ],
    [
      'place not covered',
      {
        outcome: 'place_not_covered',
        notes: ["We don't have stays in Owerri yet. Try one of these cities."],
      },
      "We don't have stays in Owerri yet. Try one of these cities.",
    ],
    [
      'limit reached',
      { status: 429 },
      "You've searched a lot in a short time. Try again in a few minutes.",
    ],
    ['server error', { status: 500 }, 'Search is not working right now. Try again in a moment.'],
  ];

  it.each(states)('shows the %s state', async (_name, reply, words) => {
    withText('anything');
    answer = () =>
      'status' in reply ? (reply as { status: number }) : response(reply as Partial<SearchResult>);
    await render(wrap(<ResultsScreen />));
    expect(await screen.findByText(words)).toBeOnTheScreen();
  });

  it('offers covered cities when a place is not covered, and searching one sends no text', async () => {
    withText('owerri');
    answer = (body) =>
      body.text
        ? response({
            outcome: 'place_not_covered',
            notes: ["We don't have stays in Owerri yet. Try one of these cities."],
          })
        : response({ total: 3, listings: three });
    await render(wrap(<ResultsScreen />));
    await fireEvent.press(await screen.findByRole('button', { name: 'Abuja' }));
    await waitFor(() => expect(searches.length).toBe(2));
    expect(searches[1]).toMatchObject({ text: null, filters: { place_slugs: ['abuja'] } });
  });

  it('says offline, rather than searching forever, when there is no connection', async () => {
    withText('lekki');
    onlineManager.setOnline(false);
    await render(wrap(<ResultsScreen />));
    expect(
      await screen.findByText("You're offline. We'll load this when you're back."),
    ).toBeOnTheScreen();
  });

  it('a change made offline says so, and keeps the words that were typed', async () => {
    withText('lekki under 150k');
    answer = () => response({ filters: lekki, sentence, total: 3, listings: three });
    await render(wrap(<ResultsScreen />));
    await screen.findByText('3 stays, best match first');
    await act(async () => onlineManager.setOnline(false));
    await fireEvent.press(screen.getByRole('button', { name: 'Search again by typing' }));
    await fireEvent.changeText(
      screen.getByLabelText('Change something in your search'),
      'add a gym',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Update search' }));
    expect(
      await screen.findByText("You're offline. We'll load this when you're back."),
    ).toBeOnTheScreen();
    expect(screen.getByText('gym', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('a change made offline after "Nothing found" shows the offline notice instead', async () => {
    withText('lekki under 150k');
    answer = () => response({ outcome: 'nothing_found', filters: lekki, sentence });
    await render(wrap(<ResultsScreen />));
    await screen.findByText('Nothing found');
    await act(async () => onlineManager.setOnline(false));
    await fireEvent.press(screen.getByRole('button', { name: 'Search again by typing' }));
    await fireEvent.changeText(screen.getByLabelText('Change something in your search'), 'yaba');
    await fireEvent.press(screen.getByRole('button', { name: 'Update search' }));
    expect(
      await screen.findByText("You're offline. We'll load this when you're back."),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Nothing found')).toBeNull();
  });

  it('a search changed offline keeps the map open', async () => {
    withText('lekki under 150k');
    answer = () => response({ filters: lekki, sentence, total: 3, listings: three });
    await render(wrap(<ResultsScreen />));
    await screen.findByText('3 stays, best match first');
    await fireEvent.press(screen.getByRole('button', { name: 'Map' }));
    await act(async () => onlineManager.setOnline(false));
    await fireEvent.press(screen.getByRole('button', { name: 'Search again by typing' }));
    await fireEvent.changeText(screen.getByLabelText('Change something in your search'), 'yaba');
    await fireEvent.press(screen.getByRole('button', { name: 'Update search' }));
    expect(screen.getByTestId('results-map', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText(/You're offline\. The map/)).toBeOnTheScreen();
  });

  it('reaching the end of the list offline says so', async () => {
    withText('lekki under 150k');
    const page = Array.from({ length: 20 }, (_, i) => listing({ id: `p${i}` }));
    answer = () => response({ filters: lekki, sentence, total: 40, listings: page });
    await render(wrap(<ResultsScreen />));
    await screen.findByText('40 stays, best match first');
    await act(async () => onlineManager.setOnline(false));
    await fireEvent(screen.getByTestId('results-list'), 'endReached');
    expect(
      await screen.findByText("You're offline. More stays load when you're back."),
    ).toBeOnTheScreen();
  });

  it('a next page that fails is said under the stays, and trying again never sends text', async () => {
    withText('lekki under 150k');
    // A full page, so there is another to ask for.
    const page = Array.from({ length: 20 }, (_, i) => listing({ id: `p${i}` }));
    answer = (body) =>
      body.offset
        ? { status: 500 }
        : response({ filters: lekki, sentence, total: 40, listings: page });
    await render(wrap(<ResultsScreen />));
    await screen.findByText('40 stays, best match first');
    await fireEvent(screen.getByTestId('results-list'), 'endReached');
    expect(await screen.findByText("We couldn't load more stays.")).toBeOnTheScreen();
    expect(screen.getByText('40 stays, best match first')).toBeOnTheScreen();
    const before = searches.length;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(searches.length).toBe(before + 1));
    expect(searches.at(-1)).toMatchObject({ text: null });
  });

  it('a follow-up is not saved as a recent search', async () => {
    withText('lekki under 150k');
    answer = () => response({ filters: lekki, sentence, total: 3, listings: three });
    await render(wrap(<ResultsScreen />));
    await screen.findByText('3 stays, best match first');
    await fireEvent.press(screen.getByRole('button', { name: 'Search again by typing' }));
    await fireEvent.changeText(
      screen.getByLabelText('Change something in your search'),
      'add a gym',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Update search' }));
    await waitFor(() => expect(searches.at(-1)).toMatchObject({ text: 'add a gym' }));
    expect(await AsyncStorage.getItem('homely.recent-searches')).toBeNull();
  });

  it('nothing found keeps the notes and offers Change search', async () => {
    withText('lekki under 150k');
    answer = () =>
      response({
        outcome: 'nothing_found',
        filters: lekki,
        sentence,
        notes: ['We searched for 2 nights.'],
      });
    await render(wrap(<ResultsScreen />));
    expect(await screen.findByText('We searched for 2 nights.')).toBeOnTheScreen();
    // One in the sentence bar, one under "Nothing found".
    expect(screen.getAllByRole('button', { name: 'Change search' })).toHaveLength(2);
  });

  it('keeps the last sentence when a change fails', async () => {
    withText('lekki under 150k');
    answer = (body) =>
      body.text
        ? response({ filters: lekki, sentence, total: 3, listings: three })
        : { status: 500 };
    await render(wrap(<ResultsScreen />));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Price, under ₦150,000 a night' }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove price limit' }));
    expect(
      await screen.findByText('Search is not working right now. Try again in a moment.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Place, Lekki' })).toBeOnTheScreen();
  });

  it('a link with text does not search until the person presses Search', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ text: 'villa in lekki' });
    await render(wrap(<ResultsScreen />));
    expect(searches).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/search',
      params: { text: 'villa in lekki' },
    });
  });
});
