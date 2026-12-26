// Push notifications on this phone (docs/09). The server decides what to send; this asks for
// permission, tells the server which phone to reach, and lets go of the phone at sign-out.
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { z } from 'zod';

import { readStored, removeStored, writeStored } from '@/lib/device-store';
import { isOnlineDemo } from '@/lib/online-demo';
import { supabase } from '@/lib/supabase';

type Library = typeof import('expo-notifications');

/**
 * `unavailable`: Expo Go, the web, the online demo, or no Expo project id yet: nothing is offered.
 * `blocked`: only the phone's own settings can turn it on now.
 */
export type PushState = 'unknown' | 'unavailable' | 'ask' | 'on' | 'blocked';
/** `failed`: allowed on the phone, but the server doesn't know this phone yet. */
type Now = { state: PushState; asked: boolean; failed: boolean };

const ASKED_KEY = 'push.asked';
const PHONE_KEY = 'push.phone';
/** The phone the server may know, and whose it is there. */
const Phone = z.object({ token: z.string(), userId: z.string() });
const LET_GO_MS = 5_000;
const ANSWER_MS = 10_000;

let now: Now = { state: 'unknown', asked: true, failed: false };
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
  if (Platform.OS === 'web' || isRunningInExpoGo() || isOnlineDemo() || !projectId()) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- only here, never at the start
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

/** One thing at a time: a phone is never let go after the next person registered it. */
let lane: Promise<unknown> = Promise.resolve();
function inLane(work: () => Promise<void>): Promise<void> {
  const run = lane.then(work);
  lane = run.catch(() => {});
  return run;
}

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new Error('timed out')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function ask(name: 'register_push_token' | 'release_push_token', token: string) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    const { error } = await supabase.rpc(name, { p_token: token }).abortSignal(stop.signal);
    return !error;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Written down until the server says it has forgotten it. */
async function letGo(token: string): Promise<boolean> {
  const done = await ask('release_push_token', token);
  if (done) await removeStored(PHONE_KEY);
  return done;
}

/** Reads the permission again and, if given, tells the server about this phone. */
export function refreshPush(userId: string, changed = false): Promise<void> {
  const mine = turn;
  return inLane(async () => {
    const lib = pushLibrary();
    if (!lib) return show({ state: 'unavailable' });
    if (turn !== mine) return;
    try {
      // Someone else's first. Until the server has let go of it, theirs could still arrive here.
      const kept = await readStored(PHONE_KEY, Phone);
      if (kept && kept.userId !== userId && !(await letGo(kept.token))) return;
      const asked = (await readStored(ASKED_KEY, z.boolean())) ?? false;
      const state = await readState(lib);
      show({ state, asked });
      if (state !== 'on' || (!changed && registered?.userId === userId)) return;
      await makeChannel(lib);
      const { data: token } = await within(
        ANSWER_MS,
        lib.getExpoPushTokenAsync({ projectId: projectId() }),
      );
      if (turn !== mine) return;
      // The phone's token changed: the old one goes first.
      if (kept?.userId === userId && kept.token !== token && !(await letGo(kept.token))) return;
      // Written down first: from here the server may know this phone.
      await writeStored(PHONE_KEY, { token, userId });
      const done = await ask('register_push_token', token);
      if (turn !== mine) return;
      if (done) registered = { userId, token };
      show({ failed: !done });
    } catch {
      // No network, or the phone's push service isn't answering: tried again when the app is next
      // opened. Nothing else waits for this.
      if (turn === mine) show({ failed: true });
    }
  });
}

/**
 * Has the server forget this phone. Until it says it has, the phone stays written down, and this
 * is tried again each time the app is open with nobody signed in.
 */
export function releasePhone(): Promise<void> {
  return inLane(async () => {
    const kept = await readStored(PHONE_KEY, Phone);
    if (kept) await letGo(kept.token);
  });
}

/** Shows the phone's own question. Only ever after the person pressed a button. */
export async function turnOnPush(userId: string): Promise<PushState> {
  const lib = pushLibrary();
  if (!lib) return 'unavailable';
  try {
    await makeChannel(lib);
    await lib.requestPermissionsAsync();
  } catch {
    // The state read next says how it went.
  }
  await dontAskAgain();
  await refreshPush(userId);
  return now.state;
}

/** "Not now": the Account tab still offers it. */
export async function dontAskAgain(): Promise<void> {
  show({ asked: true });
  await writeStored(ASKED_KEY, true);
}

/** Before signing out. Never holds it up for long: releasePhone() carries on by itself. */
export async function leavePush(): Promise<void> {
  turn += 1;
  registered = null;
  await within(LET_GO_MS, releasePhone()).catch(() => {});
}

/** However a sign-in ended, this phone shows nothing more of theirs. */
export function silencePhone(): Promise<void> {
  turn += 1;
  registered = null;
  show({ failed: false });
  void inLane(async () => {
    const lib = pushLibrary();
    if (!lib) return;
    await within(
      ANSWER_MS,
      Promise.allSettled([
        lib.unregisterForNotificationsAsync(),
        // Or the library signs the phone up again the next time the app opens.
        lib.setAutoServerRegistrationEnabledAsync(false),
        lib.dismissAllNotificationsAsync(),
      ]),
    );
  }).catch(() => {});
  return releasePhone();
}

const OPENS = /^\/(chat|trip)\/([0-9a-f-]{36})$/i;
export type PushTarget = { screen: 'chat' | 'trip'; id: string } | { screen: 'hosting' };
/** Which screen a tap opens. Only ones this app sends: anything else opens nothing. */
export function screenFor(data: unknown): PushTarget | null {
  const path = (data as { path?: unknown } | null | undefined)?.path;
  if (path === '/hosting') return { screen: 'hosting' };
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
