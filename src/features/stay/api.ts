// Reading one stay. Only public columns are asked for: the exact address and host phone live in
// other tables that signed-out guests can't read (docs/04), and are never requested here.
import { addDays, type IsoDate } from '@/lib/dates';
import type { Tables } from '@/lib/database.types';
import { supabase } from '@/lib/supabase';

import type { RefundRules } from './present';

export type StayErrorCode = 'not_found' | 'unavailable';
export type QuoteErrorCode =
  'listing_unavailable' | 'invalid_dates' | 'invalid_nights' | 'too_many_guests' | 'unavailable';

export class StayError<C extends string = StayErrorCode> extends Error {
  constructor(readonly code: C) {
    super(code);
    this.name = 'StayError';
  }
}

export const STAY_COLUMNS =
  'id, title, description, property_type, area_slug, public_lat, public_lng, max_guests, bedrooms, beds, ' +
  'bathrooms, nightly_price_kobo, cleaning_fee_kobo, tags, pets_allowed, events_allowed, smoking_allowed, ' +
  'check_in_time, check_out_time, min_nights, max_nights, is_sample, host_id';

export type StayRow = Pick<
  Tables<'listings'>,
  | 'id'
  | 'title'
  | 'description'
  | 'property_type'
  | 'area_slug'
  | 'public_lat'
  | 'public_lng'
  | 'max_guests'
  | 'bedrooms'
  | 'beds'
  | 'bathrooms'
  | 'nightly_price_kobo'
  | 'cleaning_fee_kobo'
  | 'tags'
  | 'pets_allowed'
  | 'events_allowed'
  | 'smoking_allowed'
  | 'check_in_time'
  | 'check_out_time'
  | 'min_nights'
  | 'max_nights'
  | 'is_sample'
  | 'host_id'
>;

export type Stay = StayRow & {
  photos: { path: string; alt: string }[];
  host: { first_name: string; avatar_path: string | null } | null;
  areaName: string | null;
  /** The area and every place above it, for "Matches your search". */
  placeChain: { slug: string; name: string; kind: string }[];
};

/** A stay the guest may see. Draft, paused and hidden sample stays come back as not_found. */
export async function fetchStay(id: string): Promise<Stay> {
  const { data: row, error } = await supabase
    .from('listings')
    .select(STAY_COLUMNS)
    .eq('id', id)
    .maybeSingle<StayRow>();
  if (error) throw new StayError(error.code === '22P02' ? 'not_found' : 'unavailable');
  if (!row) throw new StayError('not_found');

  const [photos, host, places] = await Promise.all([
    supabase.from('listing_photos').select('path, alt').eq('listing_id', id).order('position'),
    supabase
      .from('public_profiles')
      .select('first_name, avatar_path')
      .eq('id', row.host_id)
      .maybeSingle(),
    supabase.from('places').select('slug, name, kind, parent_slug'),
  ]);
  if (photos.error || host.error || places.error) throw new StayError('unavailable');

  const bySlug = new Map(places.data.map((p) => [p.slug, p]));
  const placeChain: { slug: string; name: string; kind: string }[] = [];
  let slug: string | null = row.area_slug;
  while (slug && bySlug.has(slug) && placeChain.length < 10) {
    const place: { slug: string; name: string; kind: string; parent_slug: string | null } =
      bySlug.get(slug)!;
    placeChain.push({ slug: place.slug, name: place.name, kind: place.kind });
    slug = place.parent_slug;
  }
  return {
    ...row,
    photos: photos.data,
    host: host.data,
    areaName: placeChain[0]?.name ?? null,
    placeChain,
  };
}

/** Nights already taken, from today for a year. Dates only, never who or why. */
export async function fetchTaken(id: string, from: IsoDate): Promise<IsoDate[]> {
  const { data, error } = await supabase.rpc('unavailable_nights', {
    p_listing: id,
    p_from: from,
    p_to: addDays(from, 365),
  });
  if (error) throw new StayError('unavailable');
  return data.map((r) => r.night);
}

export async function fetchAvailable(
  id: string,
  checkIn: IsoDate,
  checkOut: IsoDate,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_available', {
    p_listing: id,
    p_in: checkIn,
    p_out: checkOut,
  });
  if (error) throw new StayError('unavailable');
  return data;
}

export type Quote = {
  nights: number;
  nightly_price_kobo: number;
  subtotal_kobo: number;
  cleaning_fee_kobo: number;
  service_fee_kobo: number;
  tax_kobo: number;
  total_kobo: number;
};

const QUOTE_CODES: readonly QuoteErrorCode[] = [
  'listing_unavailable',
  'invalid_dates',
  'invalid_nights',
  'too_many_guests',
];

/** The price from quote_booking(), the only place prices are worked out. */
export async function fetchQuote(
  id: string,
  checkIn: IsoDate,
  checkOut: IsoDate,
  guests: number,
): Promise<Quote> {
  const { data, error } = await supabase.rpc('quote_booking', {
    p_listing: id,
    p_in: checkIn,
    p_out: checkOut,
    p_guests: guests,
  });
  if (error) {
    const code = QUOTE_CODES.find((c) => c === error.message) ?? 'unavailable';
    throw new StayError<QuoteErrorCode>(code);
  }
  const quote = data[0];
  if (!quote) throw new StayError<QuoteErrorCode>('unavailable');
  return quote;
}

export async function fetchTagLabels(): Promise<{
  labels: Record<string, string>;
  amenities: Set<string>;
}> {
  const { data, error } = await supabase.from('tags').select('slug, label, kind');
  if (error) throw new StayError('unavailable');
  return {
    labels: Object.fromEntries(data.map((t) => [t.slug, t.label])),
    amenities: new Set(data.filter((t) => t.kind === 'amenity').map((t) => t.slug)),
  };
}

export async function fetchRefundRules(): Promise<RefundRules> {
  const { data, error } = await supabase.rpc('refund_rules');
  const rules = data?.[0];
  if (error || !rules) throw new StayError('unavailable');
  return rules;
}
