// jobs (docs/05): called by pg_cron through pg_net with { job } and the x-jobs-key header.
// verify_jwt is off: the key, kept in Supabase Vault and in this function's secrets, is the check.
// Every job is safe to run twice at once: the database decides who works on what.
// Logs carry only an event name and the job's name.
import { z } from 'zod';
import type { SettleResult } from '../_shared/settle.ts';

export const JOB_NAMES = ['expire-holds', 'reconcile-payments', 'send-refunds', 'send-notifications', 'complete-stays', 'clean-up'] as const;
export type JobName = typeof JOB_NAMES[number];

export type JobsDeps = {
  /** JOBS_SECRET, or null when it isn't set up. */
  secret: () => string | null;
  jobs: Record<JobName, () => Promise<unknown>>;
};

const MIN_SECRET_LENGTH = 32;
const Input = z.object({ job: z.enum(JOB_NAMES) });

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Constant-time comparison of two strings. */
function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function createHandler(deps: JobsDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return reply(405, { error: { code: 'invalid_request' } });
    const secret = deps.secret();
    const given = req.headers.get('x-jobs-key') ?? '';
    if (!secret || secret.length < MIN_SECRET_LENGTH || !same(given, secret)) {
      // No alert: anyone can send a wrong key. warn_operator() notices refunds that stop going out.
      if (given) console.error(JSON.stringify({ event: 'jobs_key_refused' }));
      return reply(401, { error: { code: 'invalid_request' } });
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await req.text());
    } catch {
      return reply(400, { error: { code: 'invalid_request' } });
    }
    const parsed = Input.safeParse(raw);
    if (!parsed.success) return reply(400, { error: { code: 'invalid_request' } });
    const job = parsed.data.job;
    try {
      return reply(200, { job, result: await deps.jobs[job]() });
    } catch {
      console.error(JSON.stringify({ event: 'job_failed', job }));
      return reply(500, { error: { code: 'unavailable' } });
    }
  };
}

// ───────────── reconcile-payments ─────────────

export type ReconcileDeps = {
  references: (limit: number) => Promise<string[]>;
  settle: (reference: string) => Promise<SettleResult>;
};

const RECONCILE_LIMIT = 80;
const RECONCILE_AT_ONCE = 5;

/** Reads unpaid payments back from Paystack, so a missed webhook still confirms (docs/08 step 4). */
export async function reconcilePayments(deps: ReconcileDeps) {
  const references = await deps.references(RECONCILE_LIMIT);
  let confirmed = 0;
  let errors = 0;
  const left = [...references];
  const worker = async () => {
    for (let reference = left.shift(); reference !== undefined; reference = left.shift()) {
      try {
        if ((await deps.settle(reference)) === 'confirmed') confirmed++;
      } catch {
        errors++;
      }
    }
  };
  await Promise.all(Array.from({ length: RECONCILE_AT_ONCE }, worker));
  return { checked: references.length, confirmed, errors };
}

// ───────────── refund messages that arrived before we could match them ─────────────

export type PendingEvent = { sha256: string; event: string; payload: unknown };
export type ReplayDeps = {
  pending: () => Promise<PendingEvent[]>;
  refundEvent: (data: Record<string, unknown>) => Promise<'updated' | 'unchanged' | 'unknown'>;
  markProcessed: (sha256: string) => Promise<void>;
};

export async function replayRefundEvents(deps: ReplayDeps) {
  const events = await deps.pending();
  let matched = 0;
  let errors = 0;
  for (const e of events) {
    const payload = e.payload !== null && typeof e.payload === 'object' ? (e.payload as Record<string, unknown>) : {};
    const data = payload.data !== null && typeof payload.data === 'object' && !Array.isArray(payload.data)
      ? (payload.data as Record<string, unknown>)
      : {};
    try {
      if ((await deps.refundEvent(data)) === 'unknown') continue;
      await deps.markProcessed(e.sha256);
      matched++;
    } catch {
      errors++; // the others, and sending refunds, still go ahead
    }
  }
  return { replayed: events.length, matched, errors };
}
