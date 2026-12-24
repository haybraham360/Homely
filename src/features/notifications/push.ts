// Push notifications on this phone (docs/09). The server decides what to send; this asks for
// permission, tells the server which phone to reach, and lets go of the phone at sign-out.
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { z } from 'zod';

import { readStored, writeStored } from '@/lib/device-store';
import { supabase } from '@/lib/supabase';

type Library = typeof import('expo-notifications');

/**
 * `unavailable`: Expo Go, the web, or no Expo project id yet: nothing is offered.
 * `blocked`: only the phone's own settings can turn it on now.
 */
export type PushState = 'unknown' | 'unavailable' | 'ask' | 'on' | 'blocked';
type Now = { state: PushState; asked: boolean };

const ASKED_KEY = 'push.asked';
const LET_GO_MS = 5_000;

let now: Now = { state: 'unknown', asked: true };
const listeners = new Set<() => void>();
function show(next: Partial<Now>) {
  now = { ...now, ...next };
  listeners.forEach((l) => l());
}

function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/** Loaded only where it works: in Expo Go on Android even loading it is an error. */
export function pushLibrary(): Library | null {
  if (Platform.OS === 'web' || isRunningInExpoGo() || !projectId()) return null;
  return require('expo-notifications') as Library;
}

async function readState(lib: Library): Promise<PushState> {
  const { granted, canAskAgain } = await lib.getPermissionsAsync();
  return granted ? 'on' : canAskAgain ? 'ask' : 'blocked';
}

// Android shows no question, and no notification, until there is a channel.
async function makeChannel(lib: Library) {
  if (Platform.OS !== 'android') return;
  await lib.setNotificationChannelAsync('default', {
    name: 'Messages and bookings',
    importance: lib.AndroidImportance.HIGH,
  });
}

let registered: { userId: string; token: string } | null = null;
/** Goes up at each sign-out, so a registration already under way is dropped. */
let turn = 0;
let lettingGo: Promise<void> = Promise.resolve();

/** Reads the permission again and, if given, tells the server about this phone. */
export async function refreshPush(userId: string, changed = false): Promise<void> {
  const lib = pushLibrary();
  if (!lib) return show({ state: 'unavailable' });
  const mine = turn;
  try {
    const asked = (await readStored(ASKED_KEY, z.boolean())) ?? false;
    const state = await readState(lib);
    show({ state, asked });
    if (state !== 'on' || (!changed && registered?.userId === userId)) return;
    await lettingGo;
    await makeChannel(lib);
    const { data: token } = await lib.getExpoPushTokenAsync({ projectId: projectId() });
    if (turn !== mine) return;
    const { error } = await supabase.rpc('register_push_token', { p_token: token });
    if (!error && turn === mine) registered = { userId, token };
  } catch {
    // No network, or the phone's push service isn't answering: tried again when the app is next
    // opened. Nothing else waits for this.
  }
}

/** Shows the phone's own question. Only ever after the person pressed a button. */
export async function turnOnPush(userId: string): Promise<void> {
  const lib = pushLibrary();
  if (!lib) return;
  try {
    await makeChannel(lib);
    await lib.requestPermissionsAsync();
  } catch {
    // The state read next says how it went.
  }
  await dontAskAgain();
  await refreshPush(userId);
}

/** "Not now": the Account tab still offers it. */
export async function dontAskAgain(): Promise<void> {
  show({ asked: true });
  await writeStored(ASKED_KEY, true);
}

/** While still signed in: the server forgets this phone. Never holds up signing out for long. */
export async function leavePush(): Promise<void> {
  const token = registered?.token;
  turn += 1;
  registered = null;
  if (!token) return;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), LET_GO_MS);
  try {
    await supabase.from('push_tokens').delete().eq('token', token).abortSignal(stop.signal);
  } catch {
    // The phone itself also lets go, in silencePhone().
  } finally {
    clearTimeout(timer);
  }
}

/** However a sign-in ended, this phone shows nothing more of theirs. Works without the server. */
export function silencePhone(): Promise<void> {
  turn += 1;
  registered = null;
  const lib = pushLibrary();
  if (!lib) return Promise.resolve();
  lettingGo = Promise.allSettled([
    lib.unregisterForNotificationsAsync(),
    lib.dismissAllNotificationsAsync(),
  ]).then(() => {});
  return lettingGo;
}

const OPENS = /^\/(?:(chat|trip)\/([0-9a-f-]{36}))?$/i;
/** Which screen a tap opens. Only ones this app sends: anything else opens nothing. */
export function screenFor(data: unknown): { screen: 'chat' | 'trip'; id: string } | null {
  const path = (data as { path?: unknown } | null | undefined)?.path;
  const found = typeof path === 'string' ? OPENS.exec(path) : null;
  if (!found?.[1] || !found[2]) return null;
  return { screen: found[1].toLowerCase() as 'chat' | 'trip', id: found[2] };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function usePush(): Now {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => now,
  );
}
