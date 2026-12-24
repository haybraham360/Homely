import { onlineManager } from '@tanstack/react-query';

/**
 * Whether a failed request means "you're offline". First the phone's own word for it. Then the
 * message, for when the phone hasn't noticed yet: Expo says "fetch failed", browsers the others.
 * Our own time limit says "aborted": that is a slow server, not a missing connection.
 */
export function isOffline(message: string | undefined): boolean {
  if (!onlineManager.isOnline()) return true;
  return /fetch failed|failed to fetch|network request failed/i.test(message ?? '');
}
