// Calls to Supabase Auth and the person's own profile. Errors are thrown as they come;
// the screen turns them into words with signInErrorCode().
import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

import { getEnv } from '@/lib/env';
import { leavePush } from '@/features/notifications/push';
import { AUTH_STORAGE_KEY, supabase } from '@/lib/supabase';
import { wholeFetch } from '@/lib/timed-fetch';

import type { DeleteErrorCode } from './account';

/** Emails a 6-digit code. Makes the account the first time, which starts with no name. */
export async function sendCode(email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });
  if (error) throw error;
}

/** Checks the code and starts the session. Returns the signed-in person's id. */
export async function verifyCode(email: string, token: string): Promise<string> {
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw error;
  if (!data.user) throw new Error('no_user');
  return data.user.id;
}

/** Only for the store reviewer's account (docs/13): nobody else has a password. */
export async function signInWithPassword(email: string, password: string): Promise<string> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user.id;
}

/** Only in the online demo: a new account with no email, so visitors never share one (docs/13). */
export async function signInAsGuest(): Promise<string> {
  const { data, error } = await supabase.auth.signInAnonymously({
    options: { data: { first_name: 'Guest' } },
  });
  if (error) throw error;
  if (!data.user) throw new Error('no_user');
  return data.user.id;
}

export async function fetchFirstName(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from('profiles')
    .select('first_name')
    .eq('id', userId)
    .single();
  if (error) throw error;
  return data.first_name;
}

export async function saveFirstName(userId: string, firstName: string): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ first_name: firstName })
    .eq('id', userId);
  if (error) throw error;
}

/**
 * Signs out on this phone only. Other phones stay signed in. Supabase removes the sign-in from
 * the phone first and tells the server second, so with no network it is an error that worked.
 */
export async function signOut(): Promise<void> {
  await leavePush();
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error && (await AsyncStorage.getItem(AUTH_STORAGE_KEY)) !== null) throw error;
}

export type Profile = { first_name: string; last_name: string; phone: string | null };

export async function fetchProfile(userId: string): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .select('first_name, last_name, phone')
    .eq('id', userId)
    .single();
  if (error) throw error;
  return data;
}

export async function saveName(userId: string, firstName: string, lastName: string): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ first_name: firstName, last_name: lastName })
    .eq('id', userId);
  if (error) throw error;
}

export class AccountError extends Error {
  constructor(readonly code: DeleteErrorCode) {
    super(code);
    this.name = 'AccountError';
  }
}

const TIMEOUT_MS = 20_000;
const REFUSALS = ['has_upcoming_booking', 'host_contact_support', 'not_signed_in'] as const;
const Reply = z.union([
  z.object({ deleted: z.literal(true) }),
  z.object({ error: z.object({ code: z.string() }) }),
]);

type Deps = { fetchFn?: typeof fetch; url?: string; publishableKey?: string };

/**
 * Deletes the signed-in person's account through the delete-account Edge Function (docs/10).
 * The function clears their data, signs them out everywhere and soft-deletes the sign-in.
 */
export async function deleteAccount(deps: Deps = {}): Promise<void> {
  const fetchFn = deps.fetchFn ?? wholeFetch;
  const env = deps.url && deps.publishableKey ? null : getEnv();
  const url = deps.url ?? env!.EXPO_PUBLIC_SUPABASE_URL;
  const key = deps.publishableKey ?? env!.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AccountError('not_signed_in');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchFn(`${url.replace(/\/$/, '')}/functions/v1/delete-account`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: key,
        authorization: `Bearer ${token}`,
      },
      body: '{}',
      signal: controller.signal,
    });
  } catch {
    throw new AccountError(controller.signal.aborted ? 'unavailable' : 'offline');
  } finally {
    clearTimeout(timer);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Read as unavailable below.
  }
  const parsed = Reply.safeParse(body);
  if (response.ok && parsed.success && 'deleted' in parsed.data) return;
  const code = parsed.success && 'error' in parsed.data ? parsed.data.error.code : null;
  const refusal = REFUSALS.find((r) => r === code);
  throw new AccountError(refusal ?? 'unavailable');
}
