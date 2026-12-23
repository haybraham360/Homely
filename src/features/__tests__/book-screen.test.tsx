// Check and pay (docs/07): breakdown, refund dates, phone at first booking, one pay button.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { askToSignIn } from '../account/after-sign-in';
import { fetchProfile } from '../account/api';
import { useSession } from '../account/session';
import { BookError, savePhone, startBooking } from '../booking/api';
import { BookScreen } from '../booking/book-screen';
import { fetchQuote, fetchRefundRules, fetchStay, StayError } from '../stay/api';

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
jest.mock('../account/api', () => ({
  ...jest.requireActual('../account/api'),
  fetchProfile: jest.fn(),
}));
jest.mock('../stay/api', () => ({
  ...jest.requireActual('../stay/api'),
  fetchStay: jest.fn(),
  fetchQuote: jest.fn(),
  fetchRefundRules: jest.fn(),
}));
jest.mock('../booking/api', () => ({
  ...jest.requireActual('../booking/api'),
  savePhone: jest.fn(),
  startBooking: jest.fn(),
}));

const QUOTE = {
  nights: 2,
  nightly_price_kobo: 13_500_000,
  subtotal_kobo: 27_000_000,
  cleaning_fee_kobo: 1_500_000,
  service_fee_kobo: 2_850_000,
  tax_kobo: 0,
  total_kobo: 31_350_000,
};
const PARAMS = { id: 'stay-1', check_in: '2027-01-10', check_out: '2027-01-12', guests: '2' };
const BOOKING_ID = '0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';

let client: QueryClient;
function wrap(children: ReactNode) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  jest.mocked(useLocalSearchParams).mockReturnValue(PARAMS);
  jest.mocked(useSession).mockReturnValue({
    ready: true,
    session: { user: { id: 'user-1' } },
  } as unknown as ReturnType<typeof useSession>);
  jest.mocked(fetchStay).mockResolvedValue({ id: 'stay-1', title: 'Quiet flat in Lekki' } as never);
  jest.mocked(fetchQuote).mockResolvedValue(QUOTE);
  jest.mocked(fetchRefundRules).mockResolvedValue({
    full_refund_days: 5,
    partial_refund_days: 2,
    partial_refund_bps: 5000,
  });
  jest.mocked(fetchProfile).mockResolvedValue({ first_name: 'Ada', last_name: '', phone: null });
  jest.mocked(savePhone).mockResolvedValue(undefined);
  jest.mocked(startBooking).mockResolvedValue({
    booking_id: BOOKING_ID,
    hold_expires_at: '2026-12-23T10:15:00Z',
    total_kobo: 31_350_000,
    authorization_url: 'https://checkout.paystack.com/abc',
  });
  jest
    .mocked(WebBrowser.openAuthSessionAsync)
    .mockResolvedValue({ type: WebBrowser.WebBrowserResultType.CANCEL });
});

const payButton = () => screen.findByRole('button', { name: /Pay ₦313,500 with Paystack/ });

it('shows the stay, dates, guests, the breakdown and the refund dates', async () => {
  await render(wrap(<BookScreen />));
  expect(await payButton()).toBeOnTheScreen();
  expect(screen.getByText('Quiet flat in Lekki')).toBeOnTheScreen();
  expect(screen.getByText(/10–12 Jan 2027 · 2 guests/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Cleaning fee, ₦15,000')).toBeOnTheScreen();
  expect(screen.getByLabelText('Total, ₦313,500')).toBeOnTheScreen();
  expect(screen.getByText(/Full refund if you cancel by/)).toBeOnTheScreen();
});

it('asks for a phone number at first booking, and says why', async () => {
  await render(wrap(<BookScreen />));
  await payButton();
  expect(screen.getByLabelText(/^Phone number/)).toBeOnTheScreen();
  expect(screen.getByText(/Your host uses this if you can't find the place\./)).toBeOnTheScreen();
});

it('does not ask again once a phone number is saved', async () => {
  jest
    .mocked(fetchProfile)
    .mockResolvedValue({ first_name: 'Ada', last_name: '', phone: '+2348031234567' });
  await render(wrap(<BookScreen />));
  await payButton();
  expect(screen.queryByLabelText(/^Phone number/)).toBeNull();
});

it('refuses a phone number that is not one, and holds nothing', async () => {
  await render(wrap(<BookScreen />));
  const pay = await payButton();
  await fireEvent.changeText(screen.getByLabelText(/^Phone number/), '12345');
  await fireEvent.press(pay);
  expect(await screen.findByText(/Enter a phone number/)).toBeOnTheScreen();
  expect(savePhone).not.toHaveBeenCalled();
  expect(startBooking).not.toHaveBeenCalled();
});

it('saves the phone, holds and pays with the total shown, then opens the status screen', async () => {
  await render(wrap(<BookScreen />));
  const pay = await payButton();
  await fireEvent.changeText(screen.getByLabelText(/^Phone number/), '0803 123 4567');
  await fireEvent.press(pay);
  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/trip/[id]',
      params: { id: BOOKING_ID, from: 'payment' },
    }),
  );
  expect(savePhone).toHaveBeenCalledWith('user-1', '+2348031234567');
  expect(startBooking).toHaveBeenCalledWith({
    listing_id: 'stay-1',
    check_in: '2027-01-10',
    check_out: '2027-01-12',
    guests: 2,
    expected_total_kobo: 31_350_000,
  });
  expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(
    'https://checkout.paystack.com/abc',
    'homely://trip',
  );
});

it('shows a new price and loads it before paying again', async () => {
  jest
    .mocked(fetchProfile)
    .mockResolvedValue({ first_name: 'Ada', last_name: '', phone: '+2348031234567' });
  jest.mocked(startBooking).mockRejectedValueOnce(new BookError('price_changed', 32_000_000));
  await render(wrap(<BookScreen />));
  jest.mocked(fetchQuote).mockResolvedValue({ ...QUOTE, total_kobo: 32_000_000 });
  await fireEvent.press(await payButton());
  expect(
    await screen.findByText('The price is now ₦320,000. Check it before you pay.'),
  ).toBeOnTheScreen();
  expect(
    await screen.findByRole('button', { name: /Pay ₦320,000 with Paystack/ }),
  ).toBeOnTheScreen();
  expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
});

it('when the dates were just taken, says so and offers other dates instead of paying', async () => {
  jest
    .mocked(fetchProfile)
    .mockResolvedValue({ first_name: 'Ada', last_name: '', phone: '+2348031234567' });
  jest.mocked(startBooking).mockRejectedValueOnce(new BookError('dates_unavailable'));
  await render(wrap(<BookScreen />));
  await fireEvent.press(await payButton());
  expect(
    await screen.findByText('Someone just booked these dates. Pick other dates to continue.'),
  ).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Choose other dates' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /Pay ₦/ })).toBeNull();
});

it('a hold already made at another price: pays that held total next time', async () => {
  jest
    .mocked(fetchProfile)
    .mockResolvedValue({ first_name: 'Ada', last_name: '', phone: '+2348031234567' });
  jest.mocked(startBooking).mockRejectedValueOnce(new BookError('price_changed', 30_000_000));
  await render(wrap(<BookScreen />));
  await fireEvent.press(await payButton());
  const again = await screen.findByRole('button', { name: /Pay ₦300,000 with Paystack/ });
  await fireEvent.press(again);
  await waitFor(() => expect(startBooking).toHaveBeenCalledTimes(2));
  expect(jest.mocked(startBooking).mock.calls[1]?.[0].expected_total_kobo).toBe(30_000_000);
});

it('own stay: no pay button, and a way back', async () => {
  jest
    .mocked(fetchProfile)
    .mockResolvedValue({ first_name: 'Ada', last_name: '', phone: '+2348031234567' });
  jest.mocked(startBooking).mockRejectedValueOnce(new BookError('own_listing'));
  await render(wrap(<BookScreen />));
  await fireEvent.press(await payButton());
  expect(await screen.findByText(/your own stay/)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Go back' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /Pay ₦/ })).toBeNull();
});

it('a stay that is gone says so, instead of blaming the connection', async () => {
  jest.mocked(fetchStay).mockRejectedValue(new StayError('not_found'));
  await render(wrap(<BookScreen />));
  expect(await screen.findByText("This stay isn't available any more.")).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Go back' })).toBeOnTheScreen();
});

it('when payment cannot start, says nothing was charged', async () => {
  jest
    .mocked(fetchProfile)
    .mockResolvedValue({ first_name: 'Ada', last_name: '', phone: '+2348031234567' });
  jest.mocked(startBooking).mockRejectedValueOnce(new BookError('payment_unavailable'));
  await render(wrap(<BookScreen />));
  await fireEvent.press(await payButton());
  expect(await screen.findByText(/Nothing was charged/)).toBeOnTheScreen();
  expect(router.replace).not.toHaveBeenCalled();
});

it('when the price cannot load, offers to try again', async () => {
  jest.mocked(fetchQuote).mockRejectedValue(new Error('down'));
  await render(wrap(<BookScreen />));
  expect(await screen.findByText(/couldn't load the price/)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
});

it('signed out: asks to sign in', async () => {
  jest
    .mocked(useSession)
    .mockReturnValue({ ready: true, session: null } as ReturnType<typeof useSession>);
  await render(wrap(<BookScreen />));
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  expect(askToSignIn).toHaveBeenCalled();
});

it('with dates that do not parse, holds nothing and says to go back', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ ...PARAMS, check_in: '10/01/2027' });
  await render(wrap(<BookScreen />));
  expect(screen.getByText('Nothing to pay for')).toBeOnTheScreen();
  expect(fetchQuote).not.toHaveBeenCalled();
});
