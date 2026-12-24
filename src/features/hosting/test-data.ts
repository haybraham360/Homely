import type { Booking } from './present';

export function booking(over: Partial<Booking> = {}): Booking {
  return {
    id: 'b1',
    code: 'A1B2C3D4',
    listing_id: 'stay-1',
    listing_title: 'Quiet flat in Lekki',
    check_in: '2027-01-10',
    check_out: '2027-01-12',
    guests: 2,
    status: 'confirmed',
    guest_first_name: 'Ada',
    guest_phone: '+2348030000000',
    payout_kobo: 11_000_000,
    payout_status: 'due',
    payout_paid_at: null,
    ...over,
  };
}
