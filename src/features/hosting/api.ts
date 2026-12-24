// What a host sees and may change (docs/07, Hosting). The database gives each host only their own.
import { addDays, type IsoDate } from '@/lib/dates';
import { supabase } from '@/lib/supabase';

import { nightsIn, type Booking, type Money, type Nights, type Stay } from './present';

export async function fetchIsHost(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .eq('role', 'host');
  if (error) throw new Error('hosting_unavailable');
  return data.length > 0;
}

export type HostingHome = { bookings: Booking[]; stays: Stay[]; money: Money };

export async function fetchHosting(userId: string): Promise<HostingHome> {
  const [bookings, stays, money] = await Promise.all([
    supabase.rpc('host_bookings'),
    supabase
      .from('listings')
      .select('id, title, status, area:places(name)')
      .eq('host_id', userId)
      .order('title'),
    supabase.rpc('host_money'),
  ]);
  const totals = money.data?.[0];
  if (bookings.error || stays.error || money.error || !totals) {
    throw new Error('hosting_unavailable');
  }
  return {
    // The generated types don't know that these can be empty.
    bookings: bookings.data as Booking[],
    stays: stays.data.map(({ area, ...s }) => ({ ...s, area: area?.name ?? null })),
    money: totals,
  };
}

export const CALENDAR_DAYS = 365;

/** The nights blocked by the host, and those guests have booked or are paying for now. */
export async function fetchNights(stayId: string, from: IsoDate): Promise<Nights> {
  const to = addDays(from, CALENDAR_DAYS);
  const [taken, blocks] = await Promise.all([
    supabase.rpc('unavailable_nights', { p_listing: stayId, p_from: from, p_to: to }),
    supabase.from('listing_blocks').select('blocked').eq('listing_id', stayId),
  ]);
  if (taken.error || blocks.error) throw new Error('hosting_unavailable');
  const blocked = new Set(blocks.data.flatMap((b) => nightsIn(String(b.blocked), from, to)));
  return {
    blocked,
    booked: new Set(taken.data.map((t) => t.night).filter((n) => !blocked.has(n))),
  };
}

export type ChangeErrorCode = 'dates_booked' | 'offline' | 'unavailable';
export class ChangeError extends Error {
  constructor(readonly code: ChangeErrorCode) {
    super(code);
    this.name = 'ChangeError';
  }
}

export type Change = { kind: 'block' | 'open'; from: IsoDate; to: IsoDate };

/** Blocks or opens the nights from `from` up to the night before `to`. */
export async function changeNights(stayId: string, { kind, from, to }: Change): Promise<void> {
  const { error } = await supabase.rpc(kind === 'block' ? 'block_dates' : 'unblock_dates', {
    p_listing: stayId,
    p_from: from,
    p_to: to,
  });
  if (!error) return;
  if (error.message === 'dates_booked') throw new ChangeError('dates_booked');
  throw new ChangeError(
    /network request failed|failed to fetch/i.test(error.message) ? 'offline' : 'unavailable',
  );
}
