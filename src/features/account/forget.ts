// Nothing one person saw or typed is kept for the next person on this phone (docs/10).
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { clearRecent } from '@/features/search/recent';
import { forgetHost } from '@/features/hosting/hosting-link';
import { forgetUnsent } from '@/features/messages/unsent';
import { silencePhone } from '@/features/notifications/push';
import { forgetTrips } from '@/features/trips/stored';

import { useSession } from './session';

export async function forgetThisPhone(client: QueryClient): Promise<void> {
  client.clear();
  // Started first: the next sign-in waits for it before registering this phone.
  const quiet = silencePhone();
  await clearRecent().catch(() => {});
  await forgetHost();
  await forgetTrips();
  await forgetUnsent();
  await quiet;
}

/**
 * Clears this phone however a sign-in ends: signing out with no network, the account deleted
 * from another phone, the server ending the session, or someone else signing in. Runs once for
 * the whole app. A sign-in that only can't be renewed for want of a network is not over.
 */
export function ForgetOnSignOut() {
  const { ready, keptUserId } = useSession();
  const client = useQueryClient();
  const last = useRef<string | null>(null);
  useEffect(() => {
    const before = last.current;
    if (keptUserId) last.current = keptUserId;
    else if (ready) last.current = null;
    if (before && last.current !== before) void forgetThisPhone(client);
    // Opened with nobody signed in: an address or message left behind must not stay.
    else if (ready && !keptUserId) {
      void forgetTrips();
      void forgetUnsent();
    }
  }, [ready, keptUserId, client]);
  return null;
}
