// Who is signed in, read from Supabase Auth. One listener for the whole app.
import type { Session } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';

import { supabase } from '@/lib/supabase';

export type SessionState = { ready: boolean; session: Session | null };

let state: SessionState = { ready: false, session: null };
const listeners = new Set<() => void>();
let started = false;

function start() {
  if (started) return;
  started = true;
  // Supabase sends INITIAL_SESSION first, then every sign-in, refresh and sign-out.
  // No Supabase calls inside this callback: the client warns they can lock up.
  supabase.auth.onAuthStateChange((_event, session) => {
    state = { ready: true, session };
    listeners.forEach((listener) => listener());
  });
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return state;
}

export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
