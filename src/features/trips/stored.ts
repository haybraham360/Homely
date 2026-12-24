// Confirmed trips kept on this phone, so the address and check-in details open with no network
// (docs/07). Only confirmed stays that haven't ended, only for the person signed in, and
// removed at sign-out. The copy is replaced every time the trips load.
import { z } from 'zod';

import { todayInLagos } from '@/lib/dates';
import { readStored, removeStored, writeStored } from '@/lib/device-store';

import { type Trip, tripTab } from './present';

const KEY = 'trips.confirmed';

const kobo = z.number().int();
const StoredRefund = z.object({
  amount_kobo: kobo,
  status: z.enum(['requested', 'processing', 'needs_attention', 'processed', 'failed']),
});
const StoredTrip: z.ZodType<Trip> = z.object({
  id: z.string(),
  code: z.string(),
  listing_id: z.string(),
  check_in: z.string(),
  check_out: z.string(),
  guests: z.number(),
  status: z.literal('confirmed'),
  hold_expires_at: z.string(),
  nightly_price_kobo: kobo,
  subtotal_kobo: kobo,
  cleaning_fee_kobo: kobo,
  service_fee_kobo: kobo,
  tax_kobo: kobo,
  total_kobo: kobo,
  paid: z.boolean(),
  refunds: z.array(StoredRefund),
  extra_refunds: z.array(StoredRefund).default([]),
  stay: z
    .object({
      title: z.string(),
      area: z.string(),
      check_in_time: z.string(),
      check_out_time: z.string(),
      host_first_name: z.string(),
    })
    .nullable(),
  arrival: z
    .object({
      address: z.string(),
      access_instructions: z.string(),
      contact_phone: z.string(),
      exact_lat: z.number().nullable(),
      exact_lng: z.number().nullable(),
    })
    .nullable(),
});
const Stored = z.object({ user_id: z.string(), trips: z.array(StoredTrip) });

function worthKeeping(trips: Trip[]): Trip[] {
  const today = todayInLagos();
  return trips.filter(
    (t) => t.status === 'confirmed' && tripTab(t, today, Date.now()) === 'upcoming',
  );
}

export async function keepTrips(userId: string, trips: Trip[]): Promise<void> {
  await writeStored(KEY, { user_id: userId, trips: worthKeeping(trips) });
}

/** Null when nothing is kept for this person. */
export async function keptTrips(userId: string): Promise<Trip[] | null> {
  const stored = await readStored(KEY, Stored);
  if (stored?.user_id !== userId) return null;
  const trips = worthKeeping(stored.trips);
  // A stay that has ended goes from the phone too, not only from the screen.
  if (trips.length < stored.trips.length) await keepTrips(userId, trips);
  return trips;
}

export async function forgetTrips(): Promise<void> {
  await removeStored(KEY);
}
