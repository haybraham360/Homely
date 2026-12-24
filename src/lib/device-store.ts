// Small values kept on this phone only (recent searches, chosen city, last home rows).
// Confirmed trips too, with the address and how to get in (docs/10). Never keys or tokens. Anything unreadable is treated as missing.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { z } from 'zod';

// A browser may be on a shared computer: there, all this goes when the tab is closed.
const place = () => (Platform.OS === 'web' ? sessionStorage : AsyncStorage);

export async function readStored<T>(key: string, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const raw = await place().getItem(key);
    if (raw === null) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function writeStored(key: string, value: unknown): Promise<void> {
  try {
    await place().setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the app still works, it just forgets.
  }
}

export async function removeStored(key: string): Promise<void> {
  try {
    await place().removeItem(key);
  } catch {
    // As above.
  }
}
