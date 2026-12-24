// Chats through TanStack Query, live updates and the queue of unsent messages.
import {
  onlineManager,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/features/account/session';
import { supabase } from '@/lib/supabase';

import { fetchConversation, fetchConversations, fetchMessages, PAGE, sendMessage } from './api';
import { messageKeys } from './keys';
import type { Message } from './present';
import { sendUnsent, useUnsent } from './unsent';

const RETRY_MS = 15_000;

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

type Pages = InfiniteData<Message[], Message | null>;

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

/** Puts a message that arrived or was sent into its chat, if that chat has been opened. */
export function addToChat(client: QueryClient, userId: string, m: Message) {
  client.setQueryData<Pages>(messageKeys.chat(userId, m.conversation_id), (now) => {
    const [first, ...rest] = now?.pages ?? [];
    if (!now || !first || now.pages.some((p) => p.some((x) => x.id === m.id))) return now;
    return { ...now, pages: [[m, ...first], ...rest] };
  });
  void client.invalidateQueries({ queryKey: messageKeys.list(userId) });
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
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const client = useQueryClient();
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

  // Online but unanswered: keep trying while something waits.
  useEffect(() => {
    if (!userId || !waiting) return;
    const again = setInterval(() => void sendWaiting(client, userId), RETRY_MS);
    return () => clearInterval(again);
  }, [userId, waiting, client]);

  return null;
}
