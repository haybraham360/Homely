// The delete-account Edge Function: real connections for handler.ts.
// verify_jwt is off (supabase/config.jsonc); handler.ts checks the publishable key and reads
// the person from their session itself. The secret key never leaves the server.
import { createClient } from '@supabase/supabase-js';
import { keys } from '../_shared/supabase-keys.ts';
import { forWebApp } from '../_shared/web-app.ts';
import { createHandler, type RefusalCode } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const secretKey = keys(
  'SUPABASE_SECRET_KEYS',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
)[0];
const publishableKeys = keys(
  'SUPABASE_PUBLISHABLE_KEYS',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_ANON_KEY',
);
if (!url || !secretKey || publishableKeys.length === 0) {
  throw new Error('delete-account: Supabase URL and keys are missing');
}

const TIMEOUT_MS = 10_000;
const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

// Bypasses row level security. Used only for the steps below, for the person in the session.
const admin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: timedFetch },
});

const REFUSALS: readonly RefusalCode[] = ['has_upcoming_booking', 'host_contact_support'];

Deno.serve(
  forWebApp(createHandler({
    publishableKeys,
    readUser: async (token) => {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    deleteData: async (userId) => {
      const { error } = await admin.rpc('delete_account_data', { p_user: userId });
      if (!error) return null;
      const refusal = REFUSALS.find((r) => r === error.message);
      if (refusal) return refusal;
      throw new Error('delete_account_data failed');
    },
    signOutEverywhere: async (token) => {
      const { error } = await admin.auth.admin.signOut(token, 'global');
      return !error;
    },
    softDeleteSignIn: async (userId) => {
      const { error } = await admin.auth.admin.deleteUser(userId, true);
      return !error;
    },
    forgetSignIns: async (userId) => {
      const { error } = await admin.rpc('forget_sign_ins', { p_user: userId });
      return !error;
    },
  })),
);
