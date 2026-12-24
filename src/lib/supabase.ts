// The Supabase client, set up as Supabase's Expo guide says (docs/02: don't invent a session store).
// Only the publishable key is here.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import type { Database } from './database.types';
import { getEnv } from './env';
import { timedFetch } from './timed-fetch';

const env = getEnv();

// When the web version is drawn on the server there is no browser or phone storage, so no
// session is kept there. Phones and browsers keep the session in AsyncStorage as usual.
const onServer = Platform.OS === 'web' && typeof window === 'undefined';

/** Where the sign-in is kept on this phone. The same name Supabase picks by default. */
export const AUTH_STORAGE_KEY = `sb-${new URL(env.EXPO_PUBLIC_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

export const supabase = createClient<Database>(
  env.EXPO_PUBLIC_SUPABASE_URL,
  env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  {
    global: { fetch: timedFetch() },
    // TanStack Query tries a failed read once more. Trying here as well made people wait.
    db: { retry: false },
    auth: {
      ...(onServer ? {} : { storage: AsyncStorage }),
      storageKey: AUTH_STORAGE_KEY,
      autoRefreshToken: !onServer,
      persistSession: !onServer,
      detectSessionInUrl: false,
    },
  },
);

// Supabase's Expo guide: refresh the session only while the app is in front, so a phone
// that wakes the app later gets a fresh session straight away.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (next) => {
    if (next === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
