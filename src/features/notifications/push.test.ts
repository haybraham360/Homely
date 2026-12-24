import { supabase } from '@/lib/supabase';

import { dontAskAgain, leavePush, refreshPush, screenFor, silencePhone, turnOnPush } from './push';

const mockLib = {
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  unregisterForNotificationsAsync: jest.fn(),
  dismissAllNotificationsAsync: jest.fn(),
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
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

const rpc = supabase.rpc as unknown as jest.Mock;
const from = supabase.from as unknown as jest.Mock;
const dropped: string[] = [];

beforeEach(async () => {
  await silencePhone();
  jest.clearAllMocks();
  dropped.length = 0;
  Object.assign(mockPlace, { expoGo: false, projectId: 'project-1' });
  mockLib.getPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  mockLib.getExpoPushTokenAsync.mockResolvedValue({ data: 'token-1' });
  rpc.mockResolvedValue({ error: null });
  from.mockReturnValue({
    delete: () => ({
      eq: (_c: string, token: string) => ({
        abortSignal: async () => {
          dropped.push(token);
          return { error: null };
        },
      }),
    }),
  });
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

it('signing out removes this phone from the server and quietens it', async () => {
  await refreshPush('u1');
  await leavePush();
  await silencePhone();
  expect(dropped).toEqual(['token-1']);
  expect(mockLib.unregisterForNotificationsAsync).toHaveBeenCalled();
  expect(mockLib.dismissAllNotificationsAsync).toHaveBeenCalled();
  // The next person's sign-in registers again.
  await refreshPush('u2');
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('a registration still under way at sign-out is dropped', async () => {
  let answer!: (t: { data: string }) => void;
  mockLib.getExpoPushTokenAsync.mockReturnValueOnce(new Promise((ok) => (answer = ok)));
  const under = refreshPush('u1');
  while (mockLib.getExpoPushTokenAsync.mock.calls.length === 0) await Promise.resolve();
  await leavePush();
  answer({ data: 'token-1' });
  await under;
  expect(rpc).not.toHaveBeenCalled();
});

it('no network is quiet, and it tries again next time', async () => {
  mockLib.getExpoPushTokenAsync.mockRejectedValueOnce(new Error('offline'));
  await expect(refreshPush('u1')).resolves.toBeUndefined();
  await refreshPush('u1');
  expect(rpc).toHaveBeenCalledTimes(1);
  await dontAskAgain();
});

it('a tap opens only a chat or a trip', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  expect(screenFor({ path: `/chat/${id}` })).toEqual({ screen: 'chat', id });
  expect(screenFor({ path: `/trip/${id}` })).toEqual({ screen: 'trip', id });
  for (const path of ['/', '/account', `/chat/${id}/x`, 'https://example.com', 7, undefined]) {
    expect(screenFor({ path })).toBeNull();
  }
  expect(screenFor(null)).toBeNull();
});
