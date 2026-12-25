// The online demo's pretend payment page (docs/13), with a stand-in server.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { goBackToApp } from '../booking/go-back-to-app';
import { askPretendPayment } from '../booking/pretend-payment';
import { PretendPaymentScreen } from '../booking/pretend-payment-screen';

let mockRef: string | undefined;
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  useLocalSearchParams: () => ({ ref: mockRef }),
}));
jest.mock('@/lib/env', () => ({
  getEnv: () => ({
    EXPO_PUBLIC_SUPABASE_URL: 'https://x.test',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'pk',
  }),
}));
jest.mock('../booking/go-back-to-app', () => ({ goBackToApp: jest.fn() }));

const REF = 'homely-0b8f5a8e-55a4-4c55-a1f0-5a7a1c0d2e33';
const BACK = 'https://x.test/functions/v1/payment-return?booking_id=b';
const page = (status: string) => ({ status, amount_kobo: 13_500_000, callback_url: BACK });
const mockFetch = jest.fn();
jest.mock('@/lib/timed-fetch', () => ({ wholeFetch: (...a: unknown[]) => mockFetch(...a) }));
const answer = (status: number, body: unknown) =>
  mockFetch.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <QueryClientProvider client={client}>
      <PretendPaymentScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockReset();
  mockRef = REF;
});

it('shows the amount, says it is pretend, and goes back once paid', async () => {
  answer(200, page('abandoned'));
  await open();
  const pay = await screen.findByRole('button', { name: 'Pay ₦135,000 (pretend)' });
  expect(screen.getByText(/No real money moves/)).toBeTruthy();
  answer(200, page('success'));
  await fireEvent.press(pay);
  await waitFor(() => expect(goBackToApp).toHaveBeenCalledWith(BACK));
  expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({ reference: REF, answer: 'yes' });
});

it('a refused card stays here, to try again', async () => {
  answer(200, page('abandoned'));
  await open();
  answer(200, page('failed'));
  await fireEvent.press(await screen.findByRole('button', { name: 'Pretend the card is refused' }));
  expect(await screen.findByText(/was refused. Nothing was paid/)).toBeTruthy();
  expect(goBackToApp).not.toHaveBeenCalled();
});

it('no payment, or one nobody knows, offers a way out', async () => {
  mockRef = undefined;
  await open();
  expect(screen.getByText('Nothing to pay here')).toBeTruthy();
  expect(mockFetch).not.toHaveBeenCalled();
});

it('where the demo is off there is nothing to pay', async () => {
  answer(404, { error: { code: 'demo_off' } });
  await open();
  expect(await screen.findByText('Nothing to pay here')).toBeTruthy();
});

it('a payment that has gone by the time it is answered offers a way out too', async () => {
  answer(200, page('abandoned'));
  await open();
  answer(404, { error: { code: 'not_found' } });
  await fireEvent.press(await screen.findByRole('button', { name: /^Pay / }));
  expect(await screen.findByRole('button', { name: 'Go to Trips' })).toBeTruthy();
});

it('a server fault can be tried again', async () => {
  answer(503, {});
  await open();
  answer(200, page('abandoned'));
  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('button', { name: /^Pay / })).toBeTruthy();
});

it('says offline when the connection went, not that the page is broken', async () => {
  mockFetch.mockRejectedValueOnce(new Error('Failed to fetch'));
  await expect(askPretendPayment(REF)).rejects.toMatchObject({ code: 'offline' });
});
