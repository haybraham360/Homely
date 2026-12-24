// A made-up trip for tests.
import type { Trip } from './present';

export function trip(over: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-1',
    code: 'A1B2C3D4',
    listing_id: 'stay-1',
    check_in: '2027-01-10',
    check_out: '2027-01-12',
    guests: 2,
    status: 'confirmed',
    hold_expires_at: '2026-12-20T10:00:00Z',
    nightly_price_kobo: 13_500_000,
    subtotal_kobo: 27_000_000,
    cleaning_fee_kobo: 1_500_000,
    service_fee_kobo: 2_850_000,
    tax_kobo: 0,
    total_kobo: 31_350_000,
    paid: true,
    refunds: [],
    extra_refunds: [],
    stay: {
      title: 'Quiet flat in Lekki',
      area: 'Lekki Phase 1',
      check_in_time: '14:00:00',
      check_out_time: '11:00:00',
      host_first_name: 'Ngozi',
    },
    arrival: {
      address: '12 Admiralty Way, Lekki',
      access_instructions: 'Ask for Musa at the gate.',
      contact_phone: '+2348030000000',
      exact_lat: 6.45,
      exact_lng: 3.47,
    },
    ...over,
  };
}
