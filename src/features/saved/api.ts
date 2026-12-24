// Saved stays, read and written straight to the database. Row level security allows only
// your own saves, and only of stays you can see (migration 20261223150000).
import { supabase } from '@/lib/supabase';

import type { SavedRow } from './present';

export type SavedErrorCode = 'not_signed_in' | 'not_available' | 'offline' | 'unavailable';

export class SavedError extends Error {
  constructor(readonly code: SavedErrorCode) {
    super(code);
    this.name = 'SavedError';
  }
}

function toError(error: { code?: string; message?: string }): SavedError {
  if (/network request failed|failed to fetch/i.test(error.message ?? ''))
    return new SavedError('offline');
  if (error.code === '42501') return new SavedError('not_available');
  return new SavedError('unavailable');
}

/** Read when the call is made, so a save finished after sign-in uses the new account. */
async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new SavedError('not_signed_in');
  return id;
}

/** `userId` is who tapped the heart. Without it, whoever is signed in now (after sign-in). */
export async function saveStay(listingId: string, userId?: string): Promise<void> {
  userId ??= await currentUserId();
  const { error } = await supabase
    .from('saved_listings')
    .insert({ user_id: userId, listing_id: listingId });
  // Already saved, for example on another phone: that is what the person wanted.
  if (error && error.code !== '23505') throw toError(error);
}

export async function unsaveStay(listingId: string, userId?: string): Promise<void> {
  userId ??= await currentUserId();
  const { error } = await supabase
    .from('saved_listings')
    .delete()
    .eq('user_id', userId)
    .eq('listing_id', listingId);
  if (error) throw toError(error);
}

export async function fetchSavedIds(): Promise<string[]> {
  const { data, error } = await supabase.from('saved_listings').select('listing_id');
  if (error) throw toError(error);
  return data.map((row) => row.listing_id);
}

/** Newest first. Stays the guest can no longer see come back with no listing. */
export async function fetchSavedStays(): Promise<SavedRow[]> {
  const { data, error } = await supabase
    .from('saved_listings')
    .select(
      'created_at, listing:listings(id, title, bedrooms, max_guests, nightly_price_kobo, is_sample, area:places(name), photos:listing_photos(path, alt))',
    )
    .order('position', { referencedTable: 'listing.photos' })
    .limit(1, { referencedTable: 'listing.photos' })
    .order('created_at', { ascending: false });
  if (error) throw toError(error);
  return data as SavedRow[];
}
