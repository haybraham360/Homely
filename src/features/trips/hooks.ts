// The person's trips, with the copy kept on this phone when they can't be loaded.
import { useQuery, type QueryClient } from '@tanstack/react-query';

import type { SessionState } from '@/features/account/session';
import type { IsoDate } from '@/lib/dates';
import { supabase } from '@/lib/supabase';

import { fetchTrips } from './api';
import { tripKeys } from './keys';
import { asCancelled, ownHold, type Trip } from './present';
import { keepTrips, keptTrips } from './stored';

async function isSignedIn(userId: string) {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id === userId;
}

async function loadAndKeep(userId: string, client: QueryClient) {
  const startedAt = Date.now();
  // Without a session the server would answer as if to a stranger.
  if (!(await isSignedIn(userId))) throw new Error('trips_unavailable');
  const trips = await fetchTrips(userId);
  // Signed out while it loaded: leave nothing behind on this phone.
  if (await isSignedIn(userId)) {
    // Cancelled here while this loaded: what came back may be older than that.
    const changedAt = client.getQueryState(tripKeys.list(userId))?.dataUpdatedAt ?? 0;
    if (changedAt <= startedAt) await keepTrips(userId, trips);
  }
  return trips;
}

/** Whose trips to show, and whether the server can be asked. Null when nobody is signed in. */
export type Viewer = { userId: string; access: 'signed-in' | 'checking' | 'phone-only' };

export function viewerOf({ ready, session, keptUserId }: SessionState): Viewer | null {
  if (session) return { userId: session.user.id, access: 'signed-in' };
  if (!keptUserId) return null;
  return { userId: keptUserId, access: ready ? 'phone-only' : 'checking' };
}

export function useTrips({ userId, access }: Viewer) {
  const live = useQuery({
    queryKey: tripKeys.list(userId),
    queryFn: ({ client }) => loadAndKeep(userId, client),
    enabled: access === 'signed-in',
  });
  const kept = useQuery({
    queryKey: tripKeys.onPhone(userId),
    queryFn: () => keptTrips(userId),
    // Reads this phone, so it works offline.
    networkMode: 'always',
    staleTime: Infinity,
    gcTime: 0,
  });
  return {
    trips: live.data ?? kept.data ?? undefined,
    /** Showing the copy kept on this phone, not what the server says now. */
    fromPhone: live.data === undefined && kept.data != null,
    /** An answer is still on its way: don't say something isn't there yet. */
    loading:
      kept.isPending ||
      access === 'checking' ||
      (access === 'signed-in' && live.isPending && live.fetchStatus === 'fetching'),
    offline: live.fetchStatus === 'paused' || access === 'phone-only',
    failed: live.isError,
    refreshing: live.isRefetching,
    /** True when the server answered. Joins a load already under way. */
    refetch: async () =>
      access === 'signed-in' && (await live.refetch({ cancelRefetch: false })).isSuccess,
  };
}

/** Asked only when `dates` look taken: is it by this person's own unfinished booking? */
export function useOwnHold(
  userId: string | undefined,
  listingId: string,
  dates: { checkIn: IsoDate; checkOut: IsoDate } | null,
) {
  return useQuery({
    queryKey: tripKeys.list(userId ?? ''),
    queryFn: ({ client }) => loadAndKeep(userId ?? '', client),
    enabled: Boolean(userId) && dates !== null,
    // The hold may be newer than the trips last loaded.
    staleTime: 0,
    select: (trips) => (dates ? ownHold(trips, listingId, dates, Date.now()) : undefined),
  }).data;
}

/**
 * The server said this trip is cancelled: show that at once, here and in the phone's copy, so
 * a failed refresh can't leave it looking booked. Then reads the server's own version.
 */
export async function showCancelled(
  client: QueryClient,
  userId: string,
  tripId: string,
  refundKobo: number,
) {
  // A load already under way may carry the trip as it was before.
  await client.cancelQueries({ queryKey: tripKeys.all });
  const change = (trips: Trip[] | null | undefined) =>
    trips?.map((t) => (t.id === tripId ? asCancelled(t, refundKobo) : t));
  const now = client.setQueryData<Trip[]>(tripKeys.list(userId), change);
  client.setQueryData<Trip[] | null>(tripKeys.onPhone(userId), change);
  if (now) await keepTrips(userId, now);
  void client.invalidateQueries({ queryKey: tripKeys.list(userId) });
}
