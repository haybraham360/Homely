// Crash reports with nothing personal in them (docs/10). Only the kind of error, which screen (never
// which stay, trip or chat), and where in our own code. The error's message is never sent: it can
// hold what someone typed or what the server answered.
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { z } from 'zod';

import { readStored, removeStored, writeStored } from './device-store';
import { supabase } from './supabase';

const KEY = 'homely.crash';
const FRAMES = 12;
const Report = z.object({
  p_kind: z.string(),
  p_screen: z.string(),
  p_app_version: z.string(),
  p_platform: z.string(),
  p_stack: z.string(),
});
export type CrashReport = z.infer<typeof Report>;

let screen = '/';
/** Expo Router's segments, such as ['stay', '[id]']: the pattern, not the real id. */
export function showingScreen(segments: readonly string[]) {
  const path = `/${segments.join('/')}`;
  screen = /^\/[\][a-z()/_-]{0,80}$/.test(path) ? path : '/';
}

/** "at openStay (https://…/index.bundle:1:23)" and "openStay@/…/main.jsbundle:1:23" → "openStay main.jsbundle:1:23". */
export function cleanStack(stack: string): string {
  const frames: string[] = [];
  for (const line of stack.split('\n')) {
    const found =
      /^\s*at (?:(.+?) \()?(?:address at )?(\S+?):(\d{1,7}):(\d{1,8})\)?$/.exec(line) ??
      /^(.*?)@(\S+?):(\d{1,7}):(\d{1,8})$/.exec(line);
    if (!found) continue;
    const name =
      (found[1] ?? '')
        .replace(/[^A-Za-z0-9_$.<>]/g, '')
        .replace(/^[0-9]+/, '')
        .slice(0, 80) || '?';
    const file = found[2]!
      .replace(/[?#].*$/, '')
      .split('/')
      .at(-1)!
      .replace(/[^A-Za-z0-9_.-]/g, '')
      .slice(0, 60);
    if (file) frames.push(`${name} ${file}:${found[3]}:${found[4]}`);
    if (frames.length === FRAMES) break;
  }
  return frames.join('\n');
}

/** Some phones start the stack with the message, and a line of it could look like our code. */
function withoutMessage(e: Error | null): string {
  const stack = e?.stack ?? '';
  return e?.message ? stack.replace(e.message, () => '') : stack;
}

export function describeCrash(error: unknown): CrashReport {
  const e = error instanceof Error ? error : null;
  return {
    p_kind: e && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : 'Unknown',
    p_screen: screen,
    p_app_version: /^[0-9.]{1,20}$/.exec(Constants.expoConfig?.version ?? '')?.[0] ?? '0',
    p_platform: Platform.OS,
    p_stack: cleanStack(withoutMessage(e)),
  };
}

async function send(report: CrashReport): Promise<void> {
  const { error } = await supabase.rpc('report_crash', report);
  if (!error) await removeStored(KEY);
}

/** Kept on the phone first: the app may close before it can be sent. */
export async function reportCrash(error: unknown): Promise<void> {
  if (__DEV__) return;
  try {
    const report = describeCrash(error);
    await writeStored(KEY, report);
    await send(report);
  } catch {
    // Reporting a crash must never cause one.
  }
}

type Handler = (error: unknown, isFatal?: boolean) => void;
type Utils = { getGlobalHandler: () => Handler; setGlobalHandler: (h: Handler) => void };

/** Once, when the app starts: sends what the last crash left, and listens for the next. */
export function startCrashReports(): void {
  if (__DEV__) return;
  void readStored(KEY, Report)
    .then((kept) => (kept ? send(kept) : undefined))
    .catch(() => {});
  const utils = (globalThis as { ErrorUtils?: Utils }).ErrorUtils;
  if (!utils) return;
  const before = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    if (isFatal) void reportCrash(error);
    before(error, isFatal);
  });
}
