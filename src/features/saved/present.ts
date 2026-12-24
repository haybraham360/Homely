// How a saved stay is shown in the Saved tab.
import { formatNaira } from '@/lib/money';
import { toPhoto } from '@/lib/photos';
import type { StayCardData } from '@/ui/stay-card';

export type SavedRow = {
  created_at: string;
  /** Null when the guest can no longer see the stay (paused, or a sample with samples off). */
  listing: {
    id: string;
    title: string;
    bedrooms: number;
    max_guests: number;
    nightly_price_kobo: number;
    is_sample: boolean;
    area: { name: string } | null;
    /** The first one only. */
    photos?: { path: string; alt: string }[];
  } | null;
};

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function toSavedCard(row: SavedRow): StayCardData | null {
  const l = row.listing;
  if (!l) return null;
  const rooms = l.bedrooms === 0 ? 'Studio' : plural(l.bedrooms, 'bedroom');
  const features = `${rooms}, sleeps ${l.max_guests}`;
  return {
    id: l.id,
    title: l.title,
    details: l.area ? `${l.area.name}. ${features}` : features,
    photos: [toPhoto(l.photos?.[0]?.path, l.photos?.[0]?.alt)],
    price: formatNaira(l.nightly_price_kobo),
    priceCaption: 'a night',
    saved: true,
    sample: l.is_sample,
  };
}

/** The app's words when a heart can't be saved or removed. Never the raw error. */
export function savedWords(code: string, saving: boolean): string {
  switch (code) {
    case 'offline':
      return "You're offline. Connect to the internet, then try again.";
    case 'not_available':
      return "This stay can't be saved. It may no longer be listed.";
    default:
      return saving
        ? "Saving isn't working right now. Try again in a minute."
        : "Removing this stay isn't working right now. Try again in a minute.";
  }
}

/** The Saved tab's words when the list can't load. */
export function listErrorWords(code: string): { title: string; message: string } {
  return code === 'offline'
    ? {
        title: 'No connection',
        message: "You're offline. Connect to the internet, then try again.",
      }
    : {
        title: 'Saved stays not loading',
        message: "Saved stays aren't loading right now. Try again in a minute.",
      };
}
