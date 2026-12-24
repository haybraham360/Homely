// Trips and one trip (docs/07): lists, offline copy, address, and the refund shown before cancelling.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';

import { useSession } from '../account/session';
import { cancelBooking, CancelError, fetchTrips, previewCancel } from '../trips/api';
import { forgetTrips, keepTrips, keptTrips } from '../trips/stored';
import { trip } from '../trips/test-data';
import { TripScreen } from '../trips/trip-screen';
import { TripsScreen } from '../trips/trips-screen';

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}));
jest.mock('expo-linking', () => ({
  openURL: jest.fn(),
  createURL: (p: string) => `homely://${p}`,
}));
jest.mock('@/lib/dates', () => ({
  ...jest.requireActual('@/lib/dates'),
  todayInLagos: () => '2026-12-24',
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
  },
}));
jest.mock('../account/session', () => ({ useSession: jest.fn() }));
jest.mock('../account/after-sign-in', () => ({ askToSignIn: jest.fn() }));
jest.mock('../booking/payment-status-screen', () => {
  const { Text } = jest.requireActual('react-native');
  return { PaymentStatusScreen: () => <Text>payment status</Text> };
});
jest.mock('../trips/api', () => ({
  ...jest.requireActual('../trips/api'),
  fetchTrips: jest.fn(),
  previewCancel: jest.fn(),
  cancelBooking: jest.fn(),
}));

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
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'trip-1' });
  jest.mocked(useSession).mockReturnValue({
    ready: true,
    session: { user: { id: 'user-1' } },
    keptUserId: 'user-1',
  } as unknown as ReturnType<typeof useSession>);
  jest.mocked(fetchTrips).mockResolvedValue([trip()]);
  jest.mocked(Linking.openURL).mockResolvedValue(true);
});
afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
});

describe('the list', () => {
  it('shows upcoming, past and cancelled trips under their own tabs, and opens one', async () => {
    jest
      .mocked(fetchTrips)
      .mockResolvedValue([
        trip(),
        trip({ id: 't2', status: 'completed', stay: { ...trip().stay!, title: 'Old stay' } }),
        trip({ id: 't3', status: 'cancelled', stay: { ...trip().stay!, title: 'Dropped stay' } }),
      ]);
    await render(wrap(<TripsScreen />));
    await fireEvent.press(
      await button(/Quiet flat in Lekki, Lekki Phase 1, 10–12 Jan 2027 · 2 guests/),
    );
    expect(router.push).toHaveBeenCalledWith({ pathname: '/trip/[id]', params: { id: 'trip-1' } });
    expect(screen.queryByText('Old stay')).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Past' }));
    expect(await screen.findByText('Old stay')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Cancelled' }));
    expect(await screen.findByText('Dropped stay')).toBeOnTheScreen();
  });

  it('says so when there are no trips', async () => {
    jest.mocked(fetchTrips).mockResolvedValue([]);
    await render(wrap(<TripsScreen />));
    expect(await screen.findByRole('header', { name: 'No trips yet' })).toBeOnTheScreen();
  });

  it('a failed load can be tried again', async () => {
    jest.mocked(fetchTrips).mockRejectedValueOnce(new Error('down'));
    await render(wrap(<TripsScreen />));
    await fireEvent.press(await button('Try again'));
    expect(await screen.findByText('Quiet flat in Lekki')).toBeOnTheScreen();
  });

  it('a hold not paid for yet says so', async () => {
    const soon = new Date(Date.now() + 600_000).toISOString();
    jest
      .mocked(fetchTrips)
      .mockResolvedValue([trip({ status: 'held', paid: false, hold_expires_at: soon })]);
    await render(wrap(<TripsScreen />));
    expect(await screen.findByText('Not paid yet')).toBeOnTheScreen();
  });
});

describe('with no network', () => {
  it('a confirmed trip kept on the phone still shows its address, but cannot be cancelled', async () => {
    await keepTrips('user-1', [trip()]);
    onlineManager.setOnline(false);
    await render(wrap(<TripScreen />));
    expect(await screen.findByText('12 Admiralty Way, Lekki')).toBeOnTheScreen();
    expect(screen.getByText('Ask for Musa at the gate.')).toBeOnTheScreen();
    expect(screen.getByText(/details saved on this phone/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
    expect(fetchTrips).not.toHaveBeenCalled();
  });

  it('with nothing kept, it says there is no connection', async () => {
    onlineManager.setOnline(false);
    await render(wrap(<TripsScreen />));
    expect(await screen.findByRole('header', { name: 'No connection' })).toBeOnTheScreen();
  });

  it('keeps only confirmed trips that have not ended, only for that person', async () => {
    await keepTrips('user-1', [
      trip(),
      trip({ id: 'c', status: 'cancelled' }),
      trip({ id: 'p', check_in: '2026-12-01', check_out: '2026-12-03' }),
    ]);
    expect((await keptTrips('user-1'))?.map((t) => t.id)).toEqual(['trip-1']);
    expect(await keptTrips('someone-else')).toBeNull();
    await forgetTrips();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it('a trip cancelled since is dropped from the phone at the next load', async () => {
    await keepTrips('user-1', [trip()]);
    jest.mocked(fetchTrips).mockResolvedValue([trip({ status: 'cancelled', arrival: null })]);
    await render(wrap(<TripsScreen />));
    await waitFor(async () => expect(await keptTrips('user-1')).toEqual([]));
  });
});

describe('one trip', () => {
  it('shows how to get there, and opens Maps and the phone', async () => {
    await render(wrap(<TripScreen />));
    expect(await screen.findByText('12 Admiralty Way, Lekki')).toBeOnTheScreen();
    expect(screen.getByText('Booking code A1B2C3D4')).toBeOnTheScreen();
    expect(screen.getByText('Check in after 2 pm. Check out by 11 am.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Total, ₦313,500')).toBeOnTheScreen();
    await fireEvent.press(await button('Open in Maps'));
    expect(Linking.openURL).toHaveBeenLastCalledWith(expect.stringContaining('google.com/maps'));
    await fireEvent.press(await button('Call Ngozi'));
    expect(Linking.openURL).toHaveBeenLastCalledWith('tel:+2348030000000');
  });

  it('after Paystack, or for an unpaid hold, it is the payment status screen', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'trip-1', from: 'payment' });
    const view = await render(wrap(<TripScreen />));
    expect(screen.getByText('payment status')).toBeOnTheScreen();
    await view.unmount();
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'trip-1' });
    jest.mocked(fetchTrips).mockResolvedValue([trip({ status: 'held', paid: false })]);
    await render(wrap(<TripScreen />));
    expect(await screen.findByText('payment status')).toBeOnTheScreen();
  });

  it("someone else's or an unknown trip is not found", async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'other' });
    await render(wrap(<TripScreen />));
    expect(await screen.findByRole('header', { name: 'Trip not found' })).toBeOnTheScreen();
  });

  it('from check-in day, it says to contact support instead of offering to cancel', async () => {
    jest
      .mocked(fetchTrips)
      .mockResolvedValue([trip({ check_in: '2026-12-24', check_out: '2026-12-26' })]);
    await render(wrap(<TripScreen />));
    expect(await screen.findByText(/too late to cancel in the app/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
  });
});

describe('cancelling', () => {
  it('shows the exact refund first, cancels only on the second tap, then shows the refund', async () => {
    jest.mocked(previewCancel).mockResolvedValue(15_675_000);
    jest.mocked(cancelBooking).mockResolvedValue(15_675_000);
    await render(wrap(<TripScreen />));
    await fireEvent.press(await button('Cancel booking'));
    expect(await screen.findByText(/you'll get ₦156,750 of your ₦313,500 back/)).toBeOnTheScreen();
    expect(cancelBooking).not.toHaveBeenCalled();
    jest.mocked(fetchTrips).mockResolvedValue([
      trip({
        status: 'cancelled',
        arrival: null,
        refunds: [{ amount_kobo: 15_675_000, status: 'requested' }],
      }),
    ]);
    await fireEvent.press(await button('Cancel and get ₦156,750 back'));
    expect(cancelBooking).toHaveBeenCalledWith('trip-1', 15_675_000);
    expect(await screen.findByText(/We're refunding ₦156,750/)).toBeOnTheScreen();
    expect(screen.queryByText('12 Admiralty Way, Lekki')).toBeNull();
  });

  it('keeping the booking cancels nothing', async () => {
    jest.mocked(previewCancel).mockResolvedValue(0);
    await render(wrap(<TripScreen />));
    await fireEvent.press(await button('Cancel booking'));
    expect(await button('Cancel without a refund')).toBeOnTheScreen();
    await fireEvent.press(await button('Keep my booking'));
    expect(await button('Cancel booking')).toBeOnTheScreen();
    expect(cancelBooking).not.toHaveBeenCalled();
  });

  it('if the refund changed meanwhile, it shows the new one and asks again', async () => {
    jest.mocked(previewCancel).mockResolvedValueOnce(31_350_000).mockResolvedValue(15_675_000);
    jest.mocked(cancelBooking).mockRejectedValue(new CancelError('refund_changed'));
    await render(wrap(<TripScreen />));
    await fireEvent.press(await button('Cancel booking'));
    await fireEvent.press(await button('Cancel and get ₦313,500 back'));
    expect(await button('Cancel and get ₦156,750 back')).toBeOnTheScreen();
    expect(
      screen.getByText('The refund has changed. Check it before you cancel.'),
    ).toBeOnTheScreen();
    expect(cancelBooking).toHaveBeenCalledTimes(1);
  });

  it('when the answer is lost, it reads the trip again rather than guessing', async () => {
    jest.mocked(previewCancel).mockResolvedValue(31_350_000);
    jest.mocked(cancelBooking).mockRejectedValue(new CancelError('unavailable'));
    await render(wrap(<TripScreen />));
    await fireEvent.press(await button('Cancel booking'));
    jest.mocked(fetchTrips).mockResolvedValue([trip({ status: 'cancelled', arrival: null })]);
    await fireEvent.press(await button('Cancel and get ₦313,500 back'));
    expect(await screen.findByText('Booking cancelled')).toBeOnTheScreen();
  });
});

const never = () => new Promise<never>(() => {});
const noSession = (over: object) =>
  jest.mocked(useSession).mockReturnValue({
    ready: true,
    session: null,
    keptUserId: null,
    ...over,
  } as ReturnType<typeof useSession>);

describe('when the network is bad', () => {
  async function cancelIt() {
    await fireEvent.press(await button('Cancel booking'));
    await fireEvent.press(await button('Cancel and get ₦313,500 back'));
  }

  it('a cancel that worked shows as cancelled even if the trip cannot be read again', async () => {
    jest.mocked(previewCancel).mockResolvedValue(31_350_000);
    jest.mocked(cancelBooking).mockResolvedValue(31_350_000);
    await render(wrap(<TripScreen />));
    await button('Cancel booking');
    jest.mocked(fetchTrips).mockRejectedValue(new Error('down'));
    await cancelIt();
    expect(await screen.findByText('Booking cancelled')).toBeOnTheScreen();
    expect(screen.getByText(/We're refunding ₦313,500/)).toBeOnTheScreen();
    expect(screen.queryByText('12 Admiralty Way, Lekki')).toBeNull();
    await waitFor(async () => expect(await keptTrips('user-1')).toEqual([]));
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      expect.stringMatching(/^Booking cancelled\. We're refunding ₦313,500/),
    );
  });

  it('a lost answer never says nothing was cancelled, and can be checked again', async () => {
    jest.mocked(previewCancel).mockResolvedValue(31_350_000);
    jest.mocked(cancelBooking).mockRejectedValue(new CancelError('offline'));
    await render(wrap(<TripScreen />));
    await button('Cancel booking');
    jest.mocked(fetchTrips).mockRejectedValue(new Error('down'));
    await cancelIt();
    expect(await screen.findByText(/We don't know yet if this was cancelled/)).toBeOnTheScreen();
    expect(await screen.findByText(/connect to the internet\./)).toBeOnTheScreen();
    jest.mocked(fetchTrips).mockResolvedValue([trip()]);
    await fireEvent.press(await button('Check again'));
    expect(await button('Cancel booking')).toBeOnTheScreen();
    expect(screen.queryByText(/We don't know yet/)).toBeNull();
  });

  it('a refund that could not be looked up says nothing was cancelled', async () => {
    jest.mocked(previewCancel).mockRejectedValue(new CancelError('unavailable'));
    await render(wrap(<TripScreen />));
    await fireEvent.press(await button('Cancel booking'));
    expect(await screen.findByText(/Nothing was cancelled/)).toBeOnTheScreen();
  });

  it('while trips load, it does not say a trip or the list is missing', async () => {
    await keepTrips('user-1', []);
    jest.mocked(fetchTrips).mockImplementation(never);
    const view = await render(wrap(<TripScreen />));
    expect(await screen.findByLabelText('Loading your trip')).toBeOnTheScreen();
    expect(screen.queryByText('Trip not found')).toBeNull();
    await view.unmount();
    await render(wrap(<TripsScreen />));
    // The placeholder is drawn again once the phone's own copy is read.
    await waitFor(() => expect(screen.getByLabelText('Loading your trips')).toBeOnTheScreen());
    expect(screen.queryByText('No trips yet')).toBeNull();
  });

  it('offline, it does not claim there are no past or cancelled trips', async () => {
    await keepTrips('user-1', [trip()]);
    onlineManager.setOnline(false);
    await render(wrap(<TripsScreen />));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cancelled' }));
    expect(await screen.findByText(/see your cancelled trips/)).toBeOnTheScreen();
    expect(screen.queryByText('No cancelled trips')).toBeNull();
  });
});

describe('a sign-in that cannot be renewed with no network', () => {
  it.each([true, false])('still opens the trips kept on the phone (ready: %s)', async (ready) => {
    await keepTrips('user-1', [trip()]);
    noSession({ ready, keptUserId: 'user-1' });
    await render(wrap(<TripScreen />));
    expect(await screen.findByText('12 Admiralty Way, Lekki')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
    expect(fetchTrips).not.toHaveBeenCalled();
  });

  it('signed out, or signed in as someone else, shows nothing kept', async () => {
    await keepTrips('user-1', [trip()]);
    noSession({});
    const view = await render(wrap(<TripScreen />));
    expect(await screen.findByText('Sign in to see this trip')).toBeOnTheScreen();
    await view.unmount();
    noSession({ keptUserId: 'user-2' });
    await render(wrap(<TripScreen />));
    expect(await screen.findByText('No connection')).toBeOnTheScreen();
    expect(screen.queryByText('12 Admiralty Way, Lekki')).toBeNull();
  });
});

it('the list says how a refund is going, and the trip page says it is booked', async () => {
  jest.mocked(fetchTrips).mockResolvedValue([
    trip(),
    trip({
      id: 'c',
      status: 'cancelled',
      refunds: [{ amount_kobo: 100_00, status: 'requested' }],
    }),
  ]);
  const view = await render(wrap(<TripScreen />));
  expect(await screen.findByLabelText('Booked')).toBeOnTheScreen();
  await view.unmount();
  await render(wrap(<TripsScreen />));
  await fireEvent.press(await screen.findByRole('radio', { name: 'Cancelled' }));
  expect(await screen.findByText('Refunding ₦100')).toBeOnTheScreen();
});
