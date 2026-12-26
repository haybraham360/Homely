import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';

import { leavePush, refreshPush, releasePhone, screenFor, silencePhone, turnOnPush } from './push';

const mockLib = {
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  unregisterForNotificationsAsync: jest.fn(),
  dismissAllNotificationsAsync: jest.fn(),
  setAutoServerRegistrationEnabledAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  AndroidImportance: { HIGH: 4 },
};
const mockPlace = { expoGo: false, projectId: 'project-1' as string | undefined };
jest.mock('expo-notifications', () => mockLib);
jest.mock('expo', () => ({ isRunningInExpoGo: () => mockPlace.expoGo }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { eas: { projectId: mockPlace.projectId } } };
    },
  },
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

const rpc = supabase.rpc as unknown as jest.Mock;
const called = () => rpc.mock.calls.map(([name, { p_token }]) => `${name} ${p_token}`);
const answers = (error: unknown) => ({ abortSignal: async () => ({ error }) });

beforeEach(async () => {
  rpc.mockReturnValue(answers(null));
  await silencePhone();
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Object.assign(mockPlace, { expoGo: false, projectId: 'project-1' });
  mockLib.getPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  mockLib.getExpoPushTokenAsync.mockResolvedValue({ data: 'token-1' });
});

it('registers this phone once, only with permission, and never shows the question itself', async () => {
  mockLib.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true });
  await refreshPush('u1');
  expect(rpc).not.toHaveBeenCalled();
  await refreshPush('u1');
  await refreshPush('u1');
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('register_push_token', { p_token: 'token-1' });
  expect(mockLib.requestPermissionsAsync).not.toHaveBeenCalled();
  await turnOnPush('u1');
  expect(mockLib.requestPermissionsAsync).toHaveBeenCalledTimes(1);
});

it('does nothing in Expo Go or before there is an Expo project', async () => {
  mockPlace.expoGo = true;
  await refreshPush('u1');
  mockPlace.expoGo = false;
  mockPlace.projectId = undefined;
  await refreshPush('u1');
  await turnOnPush('u1');
  expect(mockLib.getPermissionsAsync).not.toHaveBeenCalled();
  expect(mockLib.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('is not offered in the online demo, which has no push service to send with', async () => {
  process.env.EXPO_PUBLIC_ONLINE_DEMO = 'true';
  try {
    await refreshPush('u1');
    await expect(turnOnPush('u1')).resolves.toBe('unavailable');
  } finally {
    delete process.env.EXPO_PUBLIC_ONLINE_DEMO;
  }
  expect(mockLib.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('signing out removes this phone from the server and quietens it', async () => {
  await refreshPush('u1');
  await leavePush();
  await silencePhone();
  expect(called()).toEqual(['register_push_token token-1', 'release_push_token token-1']);
  expect(mockLib.unregisterForNotificationsAsync).toHaveBeenCalled();
  expect(mockLib.setAutoServerRegistrationEnabledAsync).toHaveBeenCalledWith(false);
  expect(mockLib.dismissAllNotificationsAsync).toHaveBeenCalled();
  // The next person's sign-in registers again.
  await refreshPush('u2');
  expect(called().at(-1)).toBe('register_push_token token-1');
});

it('signed out with no network, it keeps trying until the server has let go', async () => {
  await refreshPush('u1');
  rpc.mockReturnValue(answers(new Error('offline')));
  await leavePush();
  await silencePhone();
  await releasePhone();
  rpc.mockClear();
  rpc.mockReturnValue(answers(null));
  await releasePhone();
  await releasePhone();
  expect(called()).toEqual(['release_push_token token-1']);
});

it('the next person is not registered until the server has let go of the last', async () => {
  await refreshPush('u1');
  rpc.mockReturnValue(answers(new Error('offline')));
  await leavePush();
  await silencePhone();
  rpc.mockClear();
  await refreshPush('u2');
  expect(called()).toEqual(['release_push_token token-1']);
  rpc.mockReturnValue(answers(null));
  await refreshPush('u2');
  expect(called().slice(1)).toEqual(['release_push_token token-1', 'register_push_token token-1']);
});

it('a registration under way at sign-out is dropped, or undone if it was already sent', async () => {
  let token!: (t: { data: string }) => void;
  mockLib.getExpoPushTokenAsync.mockReturnValueOnce(new Promise((ok) => (token = ok)));
  const early = refreshPush('u1');
  while (mockLib.getExpoPushTokenAsync.mock.calls.length === 0) await Promise.resolve();
  const left = leavePush();
  token({ data: 'token-1' });
  await Promise.all([early, left]);
  expect(called()).toEqual([]);

  let saved!: (r: { error: null }) => void;
  rpc.mockReturnValueOnce({ abortSignal: () => new Promise((ok) => (saved = ok)) });
  const sent = refreshPush('u1');
  while (!saved) await Promise.resolve();
  const gone = leavePush();
  saved({ error: null });
  await Promise.all([sent, gone]);
  expect(called()).toEqual(['register_push_token token-1', 'release_push_token token-1']);
});

it('no network is quiet, and it tries again next time', async () => {
  mockLib.getExpoPushTokenAsync.mockRejectedValueOnce(new Error('offline'));
  await expect(refreshPush('u1')).resolves.toBeUndefined();
  await refreshPush('u1');
  expect(rpc).toHaveBeenCalledTimes(1);
});

it('a tap opens only a chat, a trip or hosting', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  expect(screenFor({ path: `/chat/${id}` })).toEqual({ screen: 'chat', id });
  expect(screenFor({ path: `/trip/${id}` })).toEqual({ screen: 'trip', id });
  expect(screenFor({ path: '/hosting' })).toEqual({ screen: 'hosting' });
  for (const path of [
    '/',
    '/hosting/x',
    '/account',
    `/chat/${id}/x`,
    'https://example.com',
    7,
    undefined,
  ]) {
    expect(screenFor({ path })).toBeNull();
  }
  expect(screenFor(null)).toBeNull();
});
