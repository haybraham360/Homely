// Chats through TanStack Query, live updates and the queue of unsent messages.
import {
  onlineManager,
  skipToken,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/features/account/session';
import { supabase } from '@/lib/supabase';

import { fetchConversation, fetchConversations, fetchMessages, PAGE, sendMessage } from './api';
import { messageKeys } from './keys';
import type { Message } from './present';
import { dropUnsent, openUnsent, sendUnsent, useUnsent } from './unsent';

const RETRY_MS = 15_000;
const NONE: Message[] = [];

export function useConversations(userId: string | null) {
  return useQuery({
    queryKey: messageKeys.list(userId ?? ''),
    queryFn: fetchConversations,
    enabled: userId !== null,
    // Always read again on return: live updates may have been missed (docs/09).
    staleTime: 0,
  });
}

/** For the Messages tab. */
export function useUnreadTotal(): number {
  const { session } = useSession();
  const { data } = useConversations(session?.user.id ?? null);
  return data?.reduce((sum, c) => sum + c.unread, 0) ?? 0;
}

export function useConversation(userId: string, id: string) {
  return useQuery({
    queryKey: messageKeys.about(userId, id),
    queryFn: () => fetchConversation(id),
    staleTime: 0,
  });
}

export function useMessages(userId: string, id: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: messageKeys.chat(userId, id),
    queryFn: ({ pageParam }) => fetchMessages(id, pageParam),
    initialPageParam: null as Message | null,
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last.at(-1)),
    staleTime: 0,
    enabled,
  });
}

const LIST_EVERY_MS = 1_500;
let listTimer: ReturnType<typeof setTimeout> | null = null;

/** Reads the list again, once for several messages that come close together. */
export function refreshList(client: QueryClient, userId: string) {
  listTimer ??= setTimeout(() => {
    listTimer = null;
    void client.invalidateQueries({ queryKey: messageKeys.list(userId) });
  }, LIST_EVERY_MS);
}

/**
 * Keeps a message that arrived live or was just sent, apart from what is read from the server:
 * a read already under way would otherwise put back an older chat without it.
 */
export function addToChat(client: QueryClient, userId: string, m: Message) {
  client.setQueryData<Message[]>(messageKeys.recent(userId, m.conversation_id), (now = []) =>
    now.some((x) => x.id === m.id) ? now : [...now, m],
  );
  void dropUnsent(m.id);
  refreshList(client, userId);
}

/** Messages kept by addToChat(). Never fetched. */
export function useRecent(userId: string, id: string): Message[] {
  const { data } = useQuery<Message[]>({
    queryKey: messageKeys.recent(userId, id),
    queryFn: skipToken,
    staleTime: Infinity,
  });
  return data ?? NONE;
}

/** Sends what is waiting. Safe to call at any time: only one run goes at once. */
export function sendWaiting(client: QueryClient, userId: string) {
  return sendUnsent(userId, sendMessage, (m) => addToChat(client, userId, m));
}

/**
 * One live connection for the whole app while someone is signed in. The server sends only
 * messages this person may read. Each time it connects, everything is read again, because
 * messages sent while it was down are not replayed.
 */
export function MessagesLive() {
  const { session, keptUserId } = useSession();
  const userId = session?.user.id ?? null;
  const client = useQueryClient();
  // Known even while the sign-in can't be renewed, so signing out can warn about them.
  useEffect(() => {
    if (keptUserId) void openUnsent(keptUserId);
  }, [keptUserId]);
  const waiting = useUnsent().some((m) => m.problem === null);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`messages:${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        ({ new: m }) => addToChat(client, userId, m as Message),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void client.invalidateQueries({ queryKey: messageKeys.all });
        }
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, client]);

  useEffect(() => {
    if (!userId) return;
    const go = () => void sendWaiting(client, userId);
    go();
    const offOnline = onlineManager.subscribe((online) => {
      if (online) go();
    });
    const app = AppState.addEventListener('change', (next) => {
      if (next === 'active') go();
    });
    return () => {
      offOnline();
      app.remove();
    };
  }, [userId, client]);

  // Online but unanswered, or 30 sent in a minute: keep trying while something waits.
  useEffect(() => {
    if (!userId || !waiting) return;
    const again = setInterval(() => void sendWaiting(client, userId), RETRY_MS);
    return () => clearInterval(again);
  }, [userId, waiting, client]);

  return null;
}
