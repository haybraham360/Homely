// Payment status (docs/07): checks for a minute, then ends in confirmed, not paid yet,
// hold ended or being refunded. The app never decides a payment happened; the server does.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useSession } from '../account/session';
import { checkPayment, fetchBooking, startBooking, type BookingView } from '../booking/api';
import { CHECK_FOR_MS, PaymentStatusScreen } from '../booking/payment-status-screen';

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-web-browser', () => ({
  ...jest.requireActual('expo-web-browser'),
  openAuthSessionAsync: jest.fn(),
}));
jest.mock('expo-linking', () => ({
  createURL: (path: string) => `homely://${path.replace(/^\//, '')}`,
}));
jest.mock('@/lib/dates', () => ({
  ...jest.requireActual('@/lib/dates'),
  todayInLagos: () => '2026-12-23',
}));
jest.mock('../account/session', () => ({ useSession: jest.fn() }));
jest.mock('../account/after-sign-in', () => ({ askToSignIn: jest.fn() }));
jest.mock('../booking/api', () => ({
  ...jest.requireActual('../booking/api'),
  fetchBooking: jest.fn(),
  checkPayment: jest.fn(),
  startBooking: jest.fn(),
}));

const ID = '0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

function booking(over: Partial<BookingView> = {}): BookingView {
  return {
    id: ID,
    code: 'A1B2C3D4',
    listing_id: 'stay-1',
    check_in: '2027-01-10',
    check_out: '2027-01-12',
    guests: 2,
    status: 'held',
    hold_expires_at: inMinutes(12),
    total_kobo: 31_350_000,
    listing: { title: 'Quiet flat in Lekki' },
    payments: [{ status: 'initialized' }],
    refunds: [],
    ...over,
  };
}

let client: QueryClient;
function wrap(children: ReactNode) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: ID, from: 'payment' });
  jest.mocked(useSession).mockReturnValue({
    ready: true,
    session: { user: { id: 'user-1' } },
  } as unknown as ReturnType<typeof useSession>);
  jest.mocked(checkPayment).mockResolvedValue(undefined);
  jest.mocked(fetchBooking).mockResolvedValue(booking());
});

afterEach(() => {
  jest.useRealTimers();
});

it('while waiting, says the payment is being checked and asks the server to check Paystack', async () => {
  await render(wrap(<PaymentStatusScreen />));
  expect(
    await screen.findByText(
      "We're checking your payment. This can take a minute. You can close the app.",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText(/holding these dates for you for 12 more minutes/)).toBeOnTheScreen();
  await waitFor(() => expect(checkPayment).toHaveBeenCalledWith(ID));
});

it('confirmed: says payment received, shows the booking code and goes to Trips', async () => {
  jest
    .mocked(fetchBooking)
    .mockResolvedValue(booking({ status: 'confirmed', payments: [{ status: 'succeeded' }] }));
  await render(wrap(<PaymentStatusScreen />));
  expect(await screen.findByText('Payment received')).toBeOnTheScreen();
  expect(screen.getByText('Booking code A1B2C3D4')).toBeOnTheScreen();
  expect(screen.getByText('Total ₦313,500')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'See your trips' }));
  expect(router.replace).toHaveBeenCalledWith('/trips');
});

it('confirmed: stops asking the server to check', async () => {
  jest.mocked(fetchBooking).mockResolvedValue(booking({ status: 'confirmed' }));
  await render(wrap(<PaymentStatusScreen />));
  await screen.findByText('Payment received');
  jest.mocked(checkPayment).mockClear();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(checkPayment).not.toHaveBeenCalled();
});

it('paid but the dates were taken: says how much is being refunded', async () => {
  jest.mocked(fetchBooking).mockResolvedValue(
    booking({
      status: 'expired',
      payments: [{ status: 'succeeded' }],
      refunds: [{ amount_kobo: 31_350_000 }],
    }),
  );
  await render(wrap(<PaymentStatusScreen />));
  expect(
    await screen.findByText(
      "We couldn't book these dates by the time your payment arrived. We're refunding ₦313,500 in full.",
    ),
  ).toBeOnTheScreen();
});

it('someone being refunded can reach support, once a number is set', async () => {
  jest.mocked(fetchBooking).mockResolvedValue(
    booking({
      status: 'expired',
      payments: [{ status: 'succeeded' }],
      refunds: [{ amount_kobo: 31_350_000 }],
    }),
  );
  process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP = '+234 801 234 5678';
  try {
    await render(wrap(<PaymentStatusScreen />));
    expect(await screen.findByRole('button', { name: 'Contact support' })).toBeOnTheScreen();
  } finally {
    delete process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP;
  }
});

it('hold ended with no payment started: says nothing was charged and goes back to the stay', async () => {
  jest.mocked(fetchBooking).mockResolvedValue(booking({ status: 'expired', payments: [] }));
  await render(wrap(<PaymentStatusScreen />));
  expect(await screen.findByText('Hold ended')).toBeOnTheScreen();
  expect(screen.getByText(/Nothing was charged/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to the stay' }));
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/stay/[id]', params: { id: 'stay-1' } });
});

it('hold ended while a payment was started: keeps asking Paystack, never says nothing was charged', async () => {
  jest
    .mocked(fetchBooking)
    .mockResolvedValue(booking({ status: 'expired', payments: [{ status: 'initialized' }] }));
  await render(wrap(<PaymentStatusScreen />));
  expect(await screen.findByText('Hold ended')).toBeOnTheScreen();
  expect(screen.queryByText(/Nothing was charged/)).toBeNull();
  expect(screen.getByText(/or refund you in full/)).toBeOnTheScreen();
  await waitFor(() => expect(checkPayment).toHaveBeenCalledWith(ID));
});

it('after a minute with nothing paid: safe to leave, with Try again while the hold lasts', async () => {
  jest.useFakeTimers();
  await render(wrap(<PaymentStatusScreen />));
  expect(await screen.findByText('Checking your payment')).toBeOnTheScreen();
  await act(async () => {
    jest.advanceTimersByTime(CHECK_FOR_MS);
  });
  expect(await screen.findByText('Not paid yet')).toBeOnTheScreen();
  expect(screen.getByText(/safe to leave/)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Check again' })).toBeOnTheScreen();
});

it('Try again pays for the same hold: same stay, dates, guests and total', async () => {
  jest.useFakeTimers();
  jest.mocked(startBooking).mockResolvedValue({
    booking_id: ID,
    hold_expires_at: inMinutes(10),
    total_kobo: 31_350_000,
    authorization_url: 'https://checkout.paystack.com/again',
  });
  jest
    .mocked(WebBrowser.openAuthSessionAsync)
    .mockResolvedValue({ type: WebBrowser.WebBrowserResultType.CANCEL });
  await render(wrap(<PaymentStatusScreen />));
  await screen.findByText('Checking your payment');
  await act(async () => {
    jest.advanceTimersByTime(CHECK_FOR_MS);
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
  await waitFor(() =>
    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(
      'https://checkout.paystack.com/again',
      'homely://trip',
    ),
  );
  expect(startBooking).toHaveBeenCalledWith({
    listing_id: 'stay-1',
    check_in: '2027-01-10',
    check_out: '2027-01-12',
    guests: 2,
    expected_total_kobo: 31_350_000,
  });
  expect(await screen.findByText('Checking your payment')).toBeOnTheScreen();
});

it('if Try again had to make a new booking, the screen follows the new one', async () => {
  jest.useFakeTimers();
  const NEW_ID = '9c0e1f22-1111-4c55-a1f0-5a7a1c0d2e44';
  jest.mocked(startBooking).mockResolvedValue({
    booking_id: NEW_ID,
    hold_expires_at: inMinutes(15),
    total_kobo: 31_350_000,
    authorization_url: 'https://checkout.paystack.com/new',
  });
  jest
    .mocked(WebBrowser.openAuthSessionAsync)
    .mockResolvedValue({ type: WebBrowser.WebBrowserResultType.CANCEL });
  await render(wrap(<PaymentStatusScreen />));
  await screen.findByText('Checking your payment');
  await act(async () => {
    jest.advanceTimersByTime(CHECK_FOR_MS);
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/trip/[id]',
      params: { id: NEW_ID, from: 'payment' },
    }),
  );
});

it('no Try again in the last minute of a hold', async () => {
  jest.useFakeTimers();
  jest.mocked(fetchBooking).mockResolvedValue(booking({ hold_expires_at: inMinutes(0.5) }));
  await render(wrap(<PaymentStatusScreen />));
  await screen.findByText('Checking your payment');
  await act(async () => {
    jest.advanceTimersByTime(CHECK_FOR_MS - 31_000);
  });
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

it('a failed refresh keeps the loaded booking on screen', async () => {
  await render(wrap(<PaymentStatusScreen />));
  await screen.findByText('Checking your payment');
  jest.mocked(fetchBooking).mockRejectedValue(new Error('blip'));
  await act(async () => {
    await client.refetchQueries();
  });
  expect(screen.getByText('Checking your payment')).toBeOnTheScreen();
  expect(screen.queryByText(/couldn't load your booking/)).toBeNull();
});

it('a booking that is not theirs or does not exist: not found', async () => {
  jest.mocked(fetchBooking).mockResolvedValue(null);
  await render(wrap(<PaymentStatusScreen />));
  expect(await screen.findByText('Booking not found')).toBeOnTheScreen();
});

it('if the booking cannot load, says the payment is safe and offers to try again', async () => {
  jest.mocked(fetchBooking).mockRejectedValue(new Error('down'));
  await render(wrap(<PaymentStatusScreen />));
  expect(await screen.findByText(/If you paid, your payment is safe/)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
});

it('signed out: asks to sign in, and reads nothing', async () => {
  jest
    .mocked(useSession)
    .mockReturnValue({ ready: true, session: null } as ReturnType<typeof useSession>);
  await render(wrap(<PaymentStatusScreen />));
  expect(screen.getByText('Sign in to see this booking')).toBeOnTheScreen();
  expect(fetchBooking).not.toHaveBeenCalled();
});
