// Query keys for the stay page. One place, so screens share cached answers.
import type { IsoDate } from '@/lib/dates';

export const stayKeys = {
  stay: (id: string) => ['stay', id] as const,
  taken: (id: string, from: IsoDate) => ['stay', id, 'taken', from] as const,
  available: (id: string, checkIn: IsoDate, checkOut: IsoDate) =>
    ['stay', id, 'available', checkIn, checkOut] as const,
  quote: (id: string, checkIn: IsoDate, checkOut: IsoDate, guests: number) =>
    ['stay', id, 'quote', checkIn, checkOut, guests] as const,
  tags: ['tags'] as const,
  refundRules: ['refund-rules'] as const,
};
