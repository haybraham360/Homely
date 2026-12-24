// Reading and writing chats. Row level security decides who may; this only asks.
import { supabase } from '@/lib/supabase';

import type { Conversation, Message, Problem, StartErrorCode, Unsent } from './present';

const COLUMNS = 'id, conversation_id, sender_id, body, created_at';
export const PAGE = 40;
const SEND_TIMEOUT_MS = 20_000;

export async function fetchConversations(): Promise<Conversation[]> {
  const { data, error } = await supabase.rpc('my_conversations');
  if (error) throw new Error('messages_unavailable');
  return data as Conversation[];
}

/** One chat's stay and person. Null when it isn't theirs or doesn't exist. */
export async function fetchConversation(id: string): Promise<Conversation | null> {
  const { data, error } = await supabase.rpc('my_conversations', { p_conversation: id });
  // Not an id at all, such as from a broken link.
  if (error?.code === '22P02') return null;
  if (error) throw new Error('messages_unavailable');
  return (data[0] as Conversation | undefined) ?? null;
}

/** Newest first. `before` is the oldest message already shown. */
export async function fetchMessages(
  conversationId: string,
  before: Pick<Message, 'created_at' | 'id'> | null,
): Promise<Message[]> {
  let query = supabase.from('messages').select(COLUMNS).eq('conversation_id', conversationId);
  if (before) {
    const at = `"${before.created_at}"`;
    query = query.or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${before.id})`);
  }
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE);
  if (error) throw new Error('messages_unavailable');
  return data;
}

/** `later`: no answer, so try again by itself. The id makes that safe: it can't be sent twice. */
export type SendResult = { sent: Message } | { later: true } | { problem: Problem };

export async function sendMessage(userId: string, m: Unsent): Promise<SendResult> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), SEND_TIMEOUT_MS);
  try {
    const { data, error, status } = await supabase
      .from('messages')
      .insert({
        id: m.id,
        conversation_id: m.conversation_id,
        sender_id: userId,
        body: m.body,
      })
      .select(COLUMNS)
      .abortSignal(stop.signal)
      .single();
    if (!error) return { sent: data };
    // An earlier try got through and its answer was lost.
    if (error.code === '23505') {
      const { data: already } = await supabase
        .from('messages')
        .select(COLUMNS)
        .eq('id', m.id)
        .abortSignal(stop.signal)
        .maybeSingle();
      return already ? { sent: already } : { later: true };
    }
    // No answer, or a sign-in that needs renewing first.
    if (status === 0 || status === 401) return { later: true };
    if (error.code === '42501') return { problem: 'refused' };
    if (error.message === 'too_many_messages') return { problem: 'too_many' };
    return { problem: 'unavailable' };
  } catch {
    return { later: true };
  } finally {
    clearTimeout(timer);
  }
}

export async function markRead(conversationId: string): Promise<void> {
  await supabase.rpc('mark_read', { p_conversation: conversationId });
}

export class StartError extends Error {
  constructor(readonly code: StartErrorCode) {
    super(code);
    this.name = 'StartError';
  }
}
const START_CODES: readonly StartErrorCode[] = [
  'own_listing',
  'listing_unavailable',
  'cannot_message',
  'too_many_messages',
  'sign_in_required',
];

/** Opens the chat about a stay, or finds the one already there. Returns its id. */
export async function startConversation(listingId: string): Promise<string> {
  const { data, error, status } = await supabase.rpc('start_conversation', {
    p_listing: listingId,
  });
  if (!error) return data;
  if (status === 0) throw new StartError('offline');
  if (status === 401) throw new StartError('sign_in_required');
  throw new StartError(START_CODES.find((c) => c === error.message) ?? 'unavailable');
}

export async function setBlocked(userId: string, otherId: string, blocked: boolean) {
  const { error } = blocked
    ? await supabase.from('user_blocks').insert({ blocker_id: userId, blocked_id: otherId })
    : await supabase
        .from('user_blocks')
        .delete()
        .eq('blocker_id', userId)
        .eq('blocked_id', otherId);
  // Already blocked is what was asked for.
  if (error && error.code !== '23505') throw new Error('block_failed');
}

export type ReportTarget = { listing_id: string } | { conversation_id: string };

export async function sendReport(userId: string, target: ReportTarget, reason: string) {
  const { error } = await supabase
    .from('reports')
    .insert({ reporter_id: userId, reason, ...target });
  if (error) throw new Error(error.message === 'too_many_reports' ? 'too_many' : 'report_failed');
}
