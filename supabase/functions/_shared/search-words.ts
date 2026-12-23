// How each filter value reads in words. One copy for the search sentence on the server
// and the editors in the app (src/lib/search-words.ts re-exports it).
import type { ResolvedFilters } from './search-contract.ts';

type Vibe = ResolvedFilters['vibes'][number];
type Amenity = ResolvedFilters['amenities'][number];
type PropertyType = ResolvedFilters['property_types'][number];

/** How each vibe reads in front of a noun: "Quiet, beachside stays". */
export const VIBE_WORDS: Record<Vibe, string> = {
  quiet: 'quiet',
  romantic: 'romantic',
  family_friendly: 'family-friendly',
  luxury: 'high-end',
  simple_budget: 'simple, affordable',
  near_nightlife: 'lively',
  near_beach: 'beachside',
  sea_view: 'water-view',
  work_ready: 'work-ready',
  group_hangout: 'group-friendly',
};

/** How each amenity reads after "with": "with a swimming pool". */
export const AMENITY_WORDS: Record<Amenity, string> = {
  power_24_7: '24-hour power',
  generator: 'a generator',
  inverter_solar: 'an inverter or solar',
  wifi: 'Wi-Fi',
  air_conditioning: 'air conditioning',
  pool: 'a swimming pool',
  gym: 'a gym',
  kitchen: 'a kitchen',
  washing_machine: 'a washing machine',
  parking: 'parking',
  security: '24-hour security',
  gated_estate: 'a gated estate',
  elevator: 'a lift',
  ground_floor: 'ground floor rooms',
  smart_tv: 'a smart TV',
  workspace: 'a desk and chair',
  hot_water: 'hot water',
  balcony: 'a balcony',
  private_garden: 'a private garden',
  snooker_games: 'a games room',
};

export const TYPE_WORDS: Record<PropertyType, string> = {
  apartment: 'apartment',
  house: 'house',
  duplex: 'duplex',
  studio: 'studio',
  penthouse: 'penthouse',
  villa: 'villa',
  guesthouse: 'guesthouse',
  hotel_room: 'hotel room',
};
