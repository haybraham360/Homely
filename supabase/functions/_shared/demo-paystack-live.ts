// The online demo's tables, for demo-paystack.ts. Loaded only by functions that take payments.
// A database error throws, which the caller reads as "Paystack didn't answer": never as "not paid".
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { DemoBooks } from './demo-paystack.ts';
import { keys } from './supabase-keys.ts';

const TIMEOUT_MS = 10_000;
const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

type RefundRow = { id: number; reference: string; amount_kobo: number; note: string };
const refund = (r: RefundRow) => ({ id: r.id, reference: r.reference, amountKobo: r.amount_kobo, note: r.note });
const COLUMNS = 'id, reference, amount_kobo, note';

/** True for the database saying no on purpose; any other error throws. */
function refused(error: { message: string } | null): boolean {
  if (!error) return false;
  if (error.message === 'demo_refused') return true;
  throw new Error('demo payments failed');
}

export function demoDatabase(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = keys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')[0];
  if (!url || !key) throw new Error('demo payments: Supabase URL and keys are missing');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: timedFetch },
  });
}

export function demoBooks(db: SupabaseClient = demoDatabase()): DemoBooks {
  return {
    start: async (reference, amountKobo, callbackUrl) => {
      const { error } = await db.rpc('start_demo_payment', {
        p_reference: reference,
        p_amount_kobo: amountKobo,
        p_callback_url: callbackUrl,
      });
      return !refused(error);
    },
    payment: async (reference) => {
      const { data, error } = await db.from('demo_payments')
        .select('id, status, amount_kobo').eq('reference', reference).maybeSingle();
      if (error) throw new Error('demo payments failed');
      return data && { id: data.id, status: data.status, amountKobo: data.amount_kobo };
    },
    refund: async (reference, amountKobo, note) => {
      const { data, error } = await db.rpc('refund_demo_payment', {
        p_reference: reference,
        p_amount_kobo: amountKobo,
        p_note: note,
      });
      return refused(error) ? null : (data as number);
    },
    refundById: async (id) => {
      const { data, error } = await db.from('demo_refunds').select(COLUMNS).eq('id', id).maybeSingle();
      if (error) throw new Error('demo payments failed');
      return data && refund(data as RefundRow);
    },
    refundsSince: async (since, page, perPage) => {
      const { data, count, error } = await db.from('demo_refunds')
        .select(COLUMNS, { count: 'exact' })
        .gte('created_at', since)
        .order('id')
        .range((page - 1) * perPage, page * perPage - 1);
      if (error || count === null) throw new Error('demo payments failed');
      return { refunds: (data as RefundRow[]).map(refund), pageCount: Math.max(1, Math.ceil(count / perPage)) };
    },
  };
}
