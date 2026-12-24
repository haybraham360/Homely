// Whose sign-in is kept on the phone when it can't be renewed (docs/07: trips open offline).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useSyncExternalStore } from 'react';

import { createSessionStore } from './session';

type Listener = (event: string, session: unknown) => void;
let mockListener: Listener;
jest.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'sb-test-auth-token',
  supabase: { auth: { onAuthStateChange: (l: Listener) => (mockListener = l) } },
}));

const KEPT = JSON.stringify({ access_token: 'old', user: { id: 'user-1' } });

async function start() {
  const store = createSessionStore();
  return renderHook(() => useSyncExternalStore(store.subscribe, store.snapshot));
}

beforeEach(() => AsyncStorage.clear());

it('knows whose phone copy to open before and after a renewal fails for want of a network', async () => {
  await AsyncStorage.setItem('sb-test-auth-token', KEPT);
  const { result } = await start();
  await waitFor(() => expect(result.current.keptUserId).toBe('user-1'));
  expect(result.current).toMatchObject({ ready: false, session: null });
  await act(async () => mockListener('INITIAL_SESSION', null));
  expect(result.current).toEqual({ ready: true, session: null, keptUserId: 'user-1' });
});

it('forgets the person at once when they sign out', async () => {
  await AsyncStorage.setItem('sb-test-auth-token', KEPT);
  const { result } = await start();
  await act(async () => mockListener('SIGNED_IN', { user: { id: 'user-1' } }));
  await act(async () => mockListener('SIGNED_OUT', null));
  expect(result.current).toEqual({ ready: true, session: null, keptUserId: null });
});

it('with no sign-in kept, there is nobody', async () => {
  const { result } = await start();
  await act(async () => mockListener('INITIAL_SESSION', null));
  expect(result.current).toEqual({ ready: true, session: null, keptUserId: null });
});
