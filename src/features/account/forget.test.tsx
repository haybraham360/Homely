// The phone is cleared however a sign-in ends (docs/10).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react-native';

import { clearRecent } from '@/features/search/recent';
import { keepTrips, keptTrips } from '@/features/trips/stored';
import { trip } from '@/features/trips/test-data';

import { signOut } from './api';
import { ForgetOnSignOut } from './forget';
import { useSession } from './session';

const mockSignOut = jest.fn();
jest.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'sb-test-auth-token',
  supabase: { auth: { signOut: () => mockSignOut() } },
}));
jest.mock('./session', () => ({ useSession: jest.fn() }));
jest.mock('@/features/search/recent', () => ({ clearRecent: jest.fn(async () => {}) }));
jest.mock('@/lib/dates', () => ({
  ...jest.requireActual('@/lib/dates'),
  todayInLagos: () => '2026-12-24',
}));

const client = new QueryClient();
const app = () => (
  <QueryClientProvider client={client}>
    <ForgetOnSignOut />
  </QueryClientProvider>
);
const person = (keptUserId: string | null, ready = true) =>
  jest.mocked(useSession).mockReturnValue({ ready, session: null, keptUserId });

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  await keepTrips('user-1', [trip()]);
  client.setQueryData(['trips', 'user-1', 'list'], [trip()]);
});
afterEach(() => client.clear());

it.each([null, 'user-2'])('clears trips and searches when the person becomes %s', async (next) => {
  person('user-1');
  const view = await render(app());
  person(next);
  await view.rerender(app());
  await waitFor(async () => expect(await AsyncStorage.getAllKeys()).toEqual([]));
  expect(clearRecent).toHaveBeenCalled();
  expect(client.getQueryData(['trips', 'user-1', 'list'])).toBeUndefined();
});

it('keeps everything while it is not yet known who is signed in, or the network is gone', async () => {
  person(null, false);
  const view = await render(app());
  person('user-1', false);
  await view.rerender(app());
  person('user-1');
  await view.rerender(app());
  expect(await keptTrips('user-1')).toHaveLength(1);
  expect(clearRecent).not.toHaveBeenCalled();
});

it('opened with nobody signed in, removes an address left behind but not their searches', async () => {
  person(null);
  await render(app());
  await waitFor(async () => expect(await AsyncStorage.getAllKeys()).toEqual([]));
  expect(clearRecent).not.toHaveBeenCalled();
});

it('signing out with no network counts once the sign-in is gone from the phone', async () => {
  mockSignOut.mockResolvedValue({ error: new Error('network') });
  await expect(signOut()).resolves.toBeUndefined();
  await AsyncStorage.setItem('sb-test-auth-token', '{}');
  await expect(signOut()).rejects.toThrow('network');
});
