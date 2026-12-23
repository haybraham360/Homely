// Server data for the stay page, through TanStack Query.
import { useQuery } from '@tanstack/react-query';

import type { IsoDate } from '@/lib/dates';

import {
  fetchAvailable,
  fetchQuote,
  fetchRefundRules,
  fetchStay,
  fetchTagLabels,
  fetchTaken,
  type QuoteErrorCode,
  type StayError,
} from './api';
import { stayKeys } from './keys';
import type { ChosenDates } from './present';

const DAY = 24 * 60 * 60_000;

export function useStay(id: string) {
  return useQuery({
    queryKey: stayKeys.stay(id),
    queryFn: () => fetchStay(id),
    retry: (count, error: StayError) => error.code !== 'not_found' && count < 2,
  });
}

/** Taken nights. Fresh each visit, since someone else may have just booked. */
export function useTaken(id: string, today: IsoDate, enabled: boolean) {
  return useQuery({
    queryKey: stayKeys.taken(id, today),
    queryFn: () => fetchTaken(id, today),
    enabled,
    staleTime: 0,
  });
}

export function useAvailable(id: string, dates: ChosenDates | null) {
  return useQuery({
    queryKey: stayKeys.available(id, dates?.checkIn ?? '', dates?.checkOut ?? ''),
    queryFn: () => fetchAvailable(id, dates!.checkIn, dates!.checkOut),
    enabled: dates !== null,
  });
}

export function useQuote(id: string, dates: ChosenDates | null, guests: number, enabled: boolean) {
  return useQuery({
    queryKey: stayKeys.quote(id, dates?.checkIn ?? '', dates?.checkOut ?? '', guests),
    queryFn: () => fetchQuote(id, dates!.checkIn, dates!.checkOut, guests),
    enabled: enabled && dates !== null,
    retry: (count, error: StayError<QuoteErrorCode>) => error.code === 'unavailable' && count < 2,
  });
}

export function useTagLabels() {
  return useQuery({ queryKey: stayKeys.tags, queryFn: fetchTagLabels, staleTime: DAY });
}

export function useRefundRules() {
  return useQuery({ queryKey: stayKeys.refundRules, queryFn: fetchRefundRules, staleTime: DAY });
}
