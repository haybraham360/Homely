// Server data for booking and paying, through TanStack Query.
import { useQuery } from '@tanstack/react-query';

import { fetchBooking } from './api';
import { bookingKeys } from './keys';

export const POLL_MS = 2_000;

/** The guest's own booking. Read every 2 seconds while `polling`. */
export function useBooking(id: string, polling: boolean) {
  return useQuery({
    queryKey: bookingKeys.booking(id),
    queryFn: () => fetchBooking(id),
    refetchInterval: polling ? POLL_MS : false,
  });
}
