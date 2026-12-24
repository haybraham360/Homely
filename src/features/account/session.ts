// Who is signed in, read from Supabase Auth. One listener for the whole app.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

import { AUTH_STORAGE_KEY, supabase } from '@/lib/supabase';

export type SessionState = {
  ready: boolean;
  session: Session | null;
  /**
   * Whose sign-in is kept on this phone, even while it can't be renewed. With no network and a
   * sign-in over an hour old, Supabase spends up to 30 seconds trying, then says there is no
   * session, but keeps the sign-in. Null after signing out or when the server ends the sign-in,
   * because Supabase then deletes it. Only for reading what this phone keeps for that person:
   * it is not proof of being signed in, and the server never sees it.
   */
  keptUserId: string | null;
};

const Kept = z.object({ user: z.object({ id: z.string().min(1) }) });

export function createSessionStore() {
  let state: SessionState = { ready: false, session: null, keptUserId: null };
  const listeners = new Set<() => void>();
  let started = false;
  // Goes up with every auth event, so a slow read of the phone can't undo a later sign-out.
  let turn = 0;

  function set(next: SessionState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  // Supabase keeps this itself, so it is read from where Supabase puts it.
  async function keptSignIn() {
    try {
      const raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
      return raw === null ? null : (Kept.safeParse(JSON.parse(raw)).data ?? null);
    } catch {
      return null;
    }
  }

  // `ready` only once the phone has answered, so nobody is taken for signed out too early.
  async function lookOnPhone(ready: boolean) {
    const mine = turn;
    const kept = await keptSignIn();
    if (mine === turn) set({ ready, session: null, keptUserId: kept?.user.id ?? null });
  }

  function start() {
    if (started) return;
    started = true;
    // Supabase sends INITIAL_SESSION first, then every sign-in, refresh and sign-out.
    // No Supabase calls inside this callback: the client warns they can lock up.
    supabase.auth.onAuthStateChange((event, session) => {
      turn += 1;
      if (session) set({ ready: true, session, keptUserId: session.user.id });
      else if (event === 'SIGNED_OUT') set({ ready: true, session: null, keptUserId: null });
      // No session, but nobody signed out: the phone says whether the sign-in is still kept.
      else void lookOnPhone(true);
    });
    if (turn === 0) void lookOnPhone(false);
  }

  return {
    subscribe(listener: () => void) {
      start();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => state,
  };
}

const store = createSessionStore();

export function useSession(): SessionState {
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}
