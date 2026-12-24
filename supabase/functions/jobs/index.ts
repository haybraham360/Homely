// The jobs Edge Function: real connections for handler.ts.
// verify_jwt is off: the scheduler sends the x-jobs-key kept in Supabase Vault (docs/05).
import { createClient } from '@supabase/supabase-js';
import { liveRefundEvent, liveSendRefunds } from '../_shared/refunds-live.ts';
import { liveSendNotifications } from '../_shared/notifications-live.ts';
import { liveSettle } from '../_shared/settle-live.ts';
import { keys } from '../_shared/supabase-keys.ts';
import { createHandler, type PendingEvent, reconcilePayments, replayRefundEvents } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const secretKey = keys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')[0];
if (!url || !secretKey) throw new Error('jobs: Supabase URL and key are missing');

const TIMEOUT_MS = 10_000;
const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

const admin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: timedFetch },
});

async function sql(fn: 'expire_holds' | 'complete_stays' | 'clean_up'): Promise<unknown> {
  const { data, error } = await admin.rpc(fn);
  if (error) throw new Error(`${fn} failed`);
  return data;
}

/** Refund messages older than this are left for an operator. */
const REPLAY_DAYS_MS = 7 * 24 * 60 * 60_000;

const replay = () =>
  replayRefundEvents({
    pending: async () => {
      const { data, error } = await admin.from('payment_events')
        .select('body_sha256, event, payload')
        .is('processed_at', null).like('event', 'refund.%')
        .gte('created_at', new Date(Date.now() - REPLAY_DAYS_MS).toISOString())
        .order('created_at').limit(50);
      if (error) throw new Error('read refund messages failed');
      return (data ?? []).map((r: { body_sha256: string; event: string; payload: unknown }): PendingEvent => ({
        sha256: r.body_sha256,
        event: r.event,
        payload: r.payload,
      }));
    },
    refundEvent: liveRefundEvent(admin),
    markProcessed: async (sha256) => {
      const { error } = await admin.from('payment_events')
        .update({ processed_at: new Date().toISOString() }).eq('body_sha256', sha256).is('processed_at', null);
      if (error) throw new Error('mark event failed');
    },
  });

Deno.serve(
  createHandler({
    secret: () => Deno.env.get('JOBS_SECRET') ?? null,
    jobs: {
      'expire-holds': () => sql('expire_holds'),
      'complete-stays': () => sql('complete_stays'),
      'clean-up': () => sql('clean_up'),
      'reconcile-payments': () =>
        reconcilePayments({
          references: async (limit) => {
            const { data, error } = await admin.rpc('payments_to_reconcile', { p_limit: limit });
            if (error || !Array.isArray(data)) throw new Error('payments_to_reconcile failed');
            return data as string[];
          },
          settle: liveSettle(admin),
        }),
      'send-notifications': liveSendNotifications(admin),
      // Match waiting refund messages first, then send, look up and check refunds.
      'send-refunds': async () => ({ messages: await replay(), refunds: await liveSendRefunds(admin)() }),
    },
  }),
);
