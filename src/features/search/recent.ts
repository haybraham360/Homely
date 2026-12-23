// Up to five recent searches, kept on this phone only (docs/07, Search).
import { z } from 'zod';

import { readStored, removeStored, writeStored } from '@/lib/device-store';

const KEY = 'homely.recent-searches';
const MAX = 5;
const Recent = z.array(z.string().max(300)).max(MAX);

export async function readRecent(): Promise<string[]> {
  return (await readStored(KEY, Recent)) ?? [];
}

export async function addRecent(text: string): Promise<string[]> {
  const clean = text.trim();
  if (!clean) return readRecent();
  const rest = (await readRecent()).filter((r) => r.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...rest].slice(0, MAX);
  await writeStored(KEY, next);
  return next;
}

export async function clearRecent(): Promise<void> {
  await removeStored(KEY);
}
