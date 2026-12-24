// The person's trips, with the copy kept on this phone when they can't be loaded.
import { useQuery } from '@tanstack/react-query';

import { supabase } from '@/lib/supabase';

import { fetchTrips } from './api';
import { tripKeys } from './keys';
import { keepTrips, keptTrips } from './stored';

async function loadAndKeep(userId: string) {
  const trips = await fetchTrips(userId);
  // Signed out while it loaded: leave nothing behind on this phone.
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id === userId) await keepTrips(userId, trips);
  return trips;
}

export function useTrips(userId: string) {
  const live = useQuery({
    queryKey: tripKeys.list(userId),
    queryFn: () => loadAndKeep(userId),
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
    looking: kept.isPending,
    offline: live.fetchStatus === 'paused',
    failed: live.isError,
    refreshing: live.isRefetching,
    refetch: live.refetch,
  };
}
