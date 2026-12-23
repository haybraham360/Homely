// The reference lists search reads: places, tags and holidays.
// Loaded from the database by index.ts, and from data/ by the tests and evals.

export type PlaceKind = 'state' | 'city' | 'zone' | 'area' | 'landmark';

export interface Place {
  slug: string;
  name: string;
  kind: PlaceKind;
  parent_slug: string | null;
  aliases: string[];
}

export interface Tag {
  slug: string;
  label: string;
  kind: 'amenity' | 'vibe';
  synonyms: string[];
}

export interface CalendarEvent {
  slug: string;
  year: number;
  name: string;
  aliases: string[];
  starts_on: string;
  ends_on: string;
  is_tentative: boolean;
}

export interface Refs {
  places: Place[];
  tags: Tag[];
  events: CalendarEvent[];
  placeBySlug: Map<string, Place>;
  tagBySlug: Map<string, Tag>;
  /** Normalised name, alias or slug to place. */
  placeByWords: Map<string, Place>;
}

/** Lower case, no accents, punctuation turned into single spaces. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9₦.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildRefs(places: Place[], tags: Tag[], events: CalendarEvent[]): Refs {
  const placeBySlug = new Map(places.map((p) => [p.slug, p]));
  const placeByWords = new Map<string, Place>();
  // Slugs and names first, so an alias never takes over a real name.
  for (const p of places) {
    for (const words of [p.slug.replace(/-/g, ' '), p.name]) {
      const key = normalize(words);
      if (key && !placeByWords.has(key)) placeByWords.set(key, p);
    }
  }
  for (const p of places) {
    for (const alias of p.aliases) {
      const key = normalize(alias);
      if (key && !placeByWords.has(key)) placeByWords.set(key, p);
    }
  }
  return {
    places,
    tags,
    events: [...events].sort((a, b) => a.starts_on.localeCompare(b.starts_on)),
    placeBySlug,
    tagBySlug: new Map(tags.map((t) => [t.slug, t])),
    placeByWords,
  };
}

/** A slug, a name or an alias, in any case. Null when we don't know the place. */
export function findPlace(refs: Refs, value: string): Place | null {
  return refs.placeBySlug.get(value) ?? refs.placeByWords.get(normalize(value)) ?? null;
}
