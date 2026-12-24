// Hosting (docs/07): bookings, money, and blocking and opening nights.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking } from 'react-native';

import { useSession } from '../account/session';
import {
  ChangeError,
  changeNights,
  fetchHosting,
  fetchIsHost,
  fetchNights,
  type HostingHome,
} from '../hosting/api';
import { CalendarScreen } from '../hosting/calendar-screen';
import { HostingLink } from '../hosting/hosting-link';
import { HostingScreen } from '../hosting/hosting-screen';
import { booking } from '../hosting/test-data';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    back: jest.fn(),
    replace: jest.fn(),
    dismissTo: jest.fn(),
    canGoBack: () => true,
  },
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}));
jest.mock('@/lib/dates', () => ({
  ...jest.requireActual('@/lib/dates'),
  todayInLagos: (ms?: number) =>
    ms === undefined ? '2026-12-24' : jest.requireActual('@/lib/dates').todayInLagos(ms),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('../account/session', () => ({ useSession: jest.fn() }));
jest.mock('../account/after-sign-in', () => ({ askToSignIn: jest.fn() }));
jest.mock('../hosting/api', () => ({
  ...jest.requireActual('../hosting/api'),
  fetchHosting: jest.fn(),
  fetchIsHost: jest.fn(),
  fetchNights: jest.fn(),
  changeNights: jest.fn(),
}));

const home = (over: Partial<HostingHome> = {}): HostingHome => ({
  bookings: [booking()],
  stays: [{ id: 'stay-1', title: 'Quiet flat in Lekki', status: 'published', area: 'Lekki' }],
  money: { due_kobo: 11_000_000, paid_kobo: 5_000_000 },
  ...over,
});
const as = (state: object) =>
  jest.mocked(useSession).mockReturnValue({
    ready: true,
    session: null,
    keptUserId: null,
    ...state,
  } as ReturnType<typeof useSession>);

let client: QueryClient;
const wrap = (children: ReactNode) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const button = (name: string | RegExp) => screen.findByRole('button', { name });

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  onlineManager.setOnline(true);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  as({ session: { user: { id: 'host-1' } }, keptUserId: 'host-1' });
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'stay-1' });
  jest.mocked(fetchHosting).mockResolvedValue(home());
  jest.mocked(fetchNights).mockResolvedValue({
    blocked: new Set(['2026-12-28']),
    booked: new Set(['2026-12-30']),
  });
  jest.mocked(changeNights).mockResolvedValue(undefined);
});
afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
});

it('a host still finds the way in when the check fails, and nobody else does', async () => {
  jest.mocked(fetchIsHost).mockRejectedValue(new Error('down'));
  await AsyncStorage.setItem('homely.host', JSON.stringify('host-1'));
  const { unmount } = await render(wrap(<HostingLink userId="host-1" />));
  expect(await button('Hosting')).toBeOnTheScreen();
  await unmount();
  await render(wrap(<HostingLink userId="guest" />));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByRole('button')).toBeNull();
});

it('Account links to hosting only for hosts', async () => {
  jest.mocked(fetchIsHost).mockResolvedValue(false);
  const { unmount } = await render(wrap(<HostingLink userId="guest" />));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByRole('button')).toBeNull();
  await unmount();
  jest.mocked(fetchIsHost).mockResolvedValue(true);
  await render(wrap(<HostingLink userId="host-1" />));
  await fireEvent.press(await button('Hosting'));
  expect(router.push).toHaveBeenCalledWith('/hosting');
});

describe('hosting', () => {
  it('shows who is coming, the money, and the way to messages', async () => {
    await render(wrap(<HostingScreen />));
    expect(await screen.findByText('Ada, 2 guests')).toBeOnTheScreen();
    expect(screen.getByText('10–12 Jan 2027')).toBeOnTheScreen();
    expect(screen.getByText('Need a change? Contact us.')).toBeOnTheScreen();
    await fireEvent.press(await button('Messages'));
    expect(router.dismissTo).toHaveBeenCalledWith('/messages');
    await fireEvent.press(screen.getByRole('radio', { name: 'Money' }));
    expect(await screen.findByText('₦50,000')).toBeOnTheScreen();
    expect(screen.getByText('₦110,000 to be paid after check-in')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Calendar' }));
    await fireEvent.press(await button('Quiet flat in Lekki, Lekki'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/hosting/[id]',
      params: { id: 'stay-1' },
    });
  });

  it('calls a guest, and shows the number when the phone cannot call', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined);
    await render(wrap(<HostingScreen />));
    const call = await button('Call Ada');
    expect(call.props.accessibilityHint).toBe('Quiet flat in Lekki, 10–12 Jan 2027');
    // Inside an `accessible` group a screen reader couldn't reach it.
    for (let up = call.parent; up; up = up.parent) expect(up.props.accessible).not.toBe(true);
    await fireEvent.press(call);
    expect(openURL).toHaveBeenCalledWith('tel:+2348030000000');
    openURL.mockRejectedValueOnce(new Error('no phone'));
    await fireEvent.press(await button('Call Ada'));
    expect(
      await screen.findByText("We couldn't start a call. The number is +2348030000000."),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Money' }));
    expect(screen.queryByRole('button', { name: /^Call/ })).toBeNull();
    openURL.mockRestore();
  });

  it('has no Call button without a number', async () => {
    jest
      .mocked(fetchHosting)
      .mockResolvedValue(home({ bookings: [booking({ guest_phone: null })] }));
    await render(wrap(<HostingScreen />));
    expect(await screen.findByText('Ada, 2 guests')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Call/ })).toBeNull();
  });

  it('says so when there is nothing, when it fails, when offline and when signed out', async () => {
    jest.mocked(fetchHosting).mockRejectedValueOnce(new Error('down'));
    const failing = await render(wrap(<HostingScreen />));
    jest.mocked(fetchHosting).mockResolvedValue(home({ bookings: [] }));
    await fireEvent.press(await button('Try again'));
    expect(await screen.findByText('No upcoming bookings')).toBeOnTheScreen();
    await failing.unmount();

    client.clear();
    onlineManager.setOnline(false);
    const offline = await render(wrap(<HostingScreen />));
    expect(await screen.findByText('No connection')).toBeOnTheScreen();
    await offline.unmount();

    as({});
    await render(wrap(<HostingScreen />));
    expect(await button('Sign in')).toBeOnTheScreen();
  });
});

describe('the calendar', () => {
  it('blocks the nights chosen, and booked ones cannot be', async () => {
    await render(wrap(<CalendarScreen />));
    expect(await button(/30 December.*booked/)).toBeDisabled();
    await fireEvent.press(await button(/25 December/));
    await fireEvent.press(await button(/27 December/));
    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
    await fireEvent.press(await button('Block 2 nights'));
    await waitFor(() =>
      expect(changeNights).toHaveBeenCalledWith('stay-1', {
        kind: 'block',
        from: '2026-12-25',
        to: '2026-12-27',
      }),
    );
    expect(await screen.findByText('Blocked 25–27 Dec.')).toBeOnTheScreen();
    await waitFor(() => expect(fetchNights).toHaveBeenCalledTimes(2));
  });

  it('says what to tap next, and why a choice across a booking starts again', async () => {
    await render(wrap(<CalendarScreen />));
    await fireEvent.press(await button(/27 December/));
    expect(
      screen.getByText('From 27 Dec. Now tap the day guests can stay again.'),
    ).toBeOnTheScreen();
    await fireEvent.press(await button(/31 December/));
    expect(
      screen.getByText(/can't choose across a booking. Starting again from 31 Dec/),
    ).toBeOnTheScreen();
  });

  it('opens blocked nights, and says why when a change is refused', async () => {
    jest.mocked(changeNights).mockRejectedValue(new ChangeError('dates_booked'));
    await render(wrap(<CalendarScreen />));
    await fireEvent.press(await button(/28 December.*blocked/));
    await fireEvent.press(await button(/29 December/));
    await fireEvent.press(await button('Open 1 night'));
    expect(await screen.findByText(/A guest has just booked/)).toBeOnTheScreen();
  });

  it("another host's stay is not found", async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'theirs' });
    await render(wrap(<CalendarScreen />));
    expect(await screen.findByText('Stay not found')).toBeOnTheScreen();
    expect(fetchNights).not.toHaveBeenCalled();
  });
});
