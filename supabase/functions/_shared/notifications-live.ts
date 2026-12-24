// The notifications job with its real connections: the queue, Expo and Resend.
import type { SupabaseClient } from '@supabase/supabase-js';
import { todayInLagos } from './dates.ts';
import { emailSender } from './email.ts';
import { pushReceipts, sendPushes } from './expo-push.ts';
import { type Notification, sendNotifications } from './notifications.ts';

const RECEIPT_AFTER_MS = 15 * 60_000;

function must(what: string, error: unknown) {
  if (error) throw new Error(`${what} failed`);
}

export function liveSendNotifications(admin: SupabaseClient) {
  return () => {
    const expo = { fetchFn: fetch, accessToken: Deno.env.get('EXPO_ACCESS_TOKEN') || null };
    return sendNotifications({
      claim: async (limit) => {
        const { data, error } = await admin.rpc('claim_notifications', { p_limit: limit });
        must('claim_notifications', error);
        return data as Notification[];
      },
      finish: async (id, status) => {
        const { error } = await admin.rpc('finish_notification', { p_id: id, p_status: status });
        must('finish_notification', error);
      },
      push: (messages) => sendPushes(expo, messages),
      email: emailSender({
        fetchFn: fetch,
        key: Deno.env.get('RESEND_API_KEY') || null,
        from: Deno.env.get('EMAIL_FROM') || null,
      }),
      dropToken: async (token, sentAt) => {
        let query = admin.from('push_tokens').delete().eq('token', token);
        // A phone that signed in again since then is not gone.
        if (sentAt) query = query.lt('updated_at', sentAt);
        const { error } = await query;
        must('drop token', error);
      },
      keepTickets: async (tickets) => {
        const { error } = await admin.from('push_tickets').upsert(tickets);
        must('keep tickets', error);
      },
      oldTickets: async () => {
        const { data, error } = await admin.from('push_tickets').select('id, token, created_at')
          .lt('created_at', new Date(Date.now() - RECEIPT_AFTER_MS).toISOString())
          .order('created_at').limit(300);
        must('read tickets', error);
        return data ?? [];
      },
      receipts: (ids) => pushReceipts(expo, ids),
      forgetTickets: async (ids) => {
        // In parts: the ids travel in the web address, which has a length limit.
        for (let i = 0; i < ids.length; i += 100) {
          const { error } = await admin.from('push_tickets').delete().in('id', ids.slice(i, i + 100));
          must('forget tickets', error);
        }
      },
      today: () => todayInLagos(),
    });
  };
}
