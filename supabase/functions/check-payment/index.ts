// The check-payment Edge Function: real connections for handler.ts.
// verify_jwt is off, as for create-booking: handler.ts checks the key and reads the session itself.
import { createClient } from '@supabase/supabase-js';
import { liveSettle } from '../_shared/settle-live.ts';
import { keys } from '../_shared/supabase-keys.ts';
import { forWebApp } from '../_shared/web-app.ts';
import { createHandler } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const secretKey = keys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')[0];
const publishableKeys = keys('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY');
if (!url || !secretKey || publishableKeys.length === 0) {
  throw new Error('check-payment: Supabase URL and keys are missing');
}

const TIMEOUT_MS = 10_000;
const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

const admin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: timedFetch },
});

/** Unpaid payments started in the last two days; older ones are the reconcile job's (Phase 8). */
const LOOK_BACK_MS = 2 * 24 * 60 * 60_000;
const MOST = 3;

Deno.serve(
  forWebApp(createHandler({
    publishableKeys,
    readUser: async (token) => {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    hitRateLimit: async (bucket, windowSeconds, max) => {
      const { data, error } = await admin.rpc('hit_rate_limit', {
        p_bucket: bucket,
        p_window_seconds: windowSeconds,
        p_max: max,
      });
      if (error) throw new Error('hit_rate_limit failed');
      return data === true;
    },
    unpaidReferences: async (bookingId, userId) => {
      const { data: booking, error } = await admin.from('bookings')
        .select('id').eq('id', bookingId).eq('guest_id', userId).maybeSingle();
      if (error) throw new Error('read booking failed');
      if (!booking) return null;
      const { data, error: payError } = await admin.from('payments')
        .select('reference')
        .eq('booking_id', bookingId)
        .eq('status', 'initialized')
        .gte('created_at', new Date(Date.now() - LOOK_BACK_MS).toISOString())
        .order('created_at', { ascending: false })
        .limit(MOST);
      if (payError) throw new Error('read payments failed');
      return (data ?? []).map((p: { reference: string }) => p.reference);
    },
    settle: liveSettle(admin),
  })),
);
