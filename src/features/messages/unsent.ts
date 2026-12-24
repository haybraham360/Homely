// Messages written but not yet sent (docs/09: messages typed offline are not lost). Kept on this
// phone until the server has them, only for the person who wrote them, removed at sign-out.
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

import { readStored, removeStored, writeStored } from '@/lib/device-store';

import type { SendResult } from './api';
import type { Message, Unsent } from './present';

const KEY = 'messages.unsent';
const Stored = z.object({
  user_id: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      conversation_id: z.string(),
      body: z.string(),
      problem: z.enum(['refused', 'unavailable']).nullable(),
      tried: z.boolean().optional(),
    }),
  ),
});

const NONE: Unsent[] = [];
let owner: string | null = null;
let items: Unsent[] = NONE;
let opening: Promise<void> | null = null;
let sending = false;
const listeners = new Set<() => void>();

function show(next: Unsent[]) {
  items = next;
  listeners.forEach((listener) => listener());
}

// One write at a time, each with the newest list, so an older one can't land last.
let saved: Promise<void> = Promise.resolve();
function save(): Promise<void> {
  saved = saved.then(() =>
    owner && items.length > 0 ? writeStored(KEY, { user_id: owner, items }) : removeStored(KEY),
  );
  return saved;
}

/** Brings back what this person had not sent when the app last closed. */
export function openUnsent(userId: string): Promise<void> {
  if (owner === userId && opening) return opening;
  owner = userId;
  show(NONE);
  opening = saved
    .then(() => readStored(KEY, Stored))
    .then((stored) => {
      if (owner !== userId || stored?.user_id !== userId) return;
      show([...stored.items.filter((s) => !items.some((i) => i.id === s.id)), ...items]);
    });
  return opening;
}

/** A random (version 4) id made on the phone, so a retry can't send a message twice. */
export function newMessageId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r % 4) + 8).toString(16);
  });
}

/** Resolves once the message is safe on the phone. */
export async function addUnsent(userId: string, conversationId: string, body: string) {
  await openUnsent(userId);
  show([
    ...items,
    { id: newMessageId(), conversation_id: conversationId, body: body.trim(), problem: null },
  ]);
  await save();
}

export function retryUnsent(id: string): Promise<void> {
  show(items.map((m) => (m.id === id ? { ...m, problem: null, tried: false } : m)));
  return save();
}

/** Also for a message the server turns out to have. Does nothing if it isn't here. */
export function dropUnsent(id: string): Promise<void> {
  if (!items.some((m) => m.id === id)) return Promise.resolve();
  show(items.filter((m) => m.id !== id));
  return save();
}

export function forgetUnsent(): Promise<void> {
  owner = null;
  opening = null;
  drafts.clear();
  show(NONE);
  return save();
}

/**
 * Sends what is waiting, oldest first and one at a time so they arrive in order. Stops at the
 * first that gets no answer; the rest stay for next time.
 */
export async function sendUnsent(
  userId: string,
  send: (userId: string, m: Unsent) => Promise<SendResult>,
  onSent: (m: Message) => void,
): Promise<void> {
  await openUnsent(userId);
  if (sending) return;
  sending = true;
  try {
    for (;;) {
      const next = owner === userId ? items.find((m) => m.problem === null) : undefined;
      if (!next) return;
      const result = await send(userId, next);
      // Signed out meanwhile: nothing of theirs is shown or kept.
      if (owner !== userId) return;
      if ('later' in result) {
        show(items.map((m) => (m.id === next.id ? { ...m, tried: true } : m)));
        return;
      }
      if ('sent' in result) {
        // Into the chat first, so it never disappears for a moment.
        onSent(result.sent);
        await dropUnsent(next.id);
      } else {
        show(items.map((m) => (m.id === next.id ? { ...m, problem: result.problem } : m)));
        await save();
      }
    }
  } finally {
    sending = false;
  }
}

/** What was typed and not sent, kept while the app is open. */
export const drafts = new Map<string, string>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUnsent(): Unsent[] {
  return useSyncExternalStore(
    subscribe,
    () => items,
    () => NONE,
  );
}
