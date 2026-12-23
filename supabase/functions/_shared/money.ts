// The only way the app turns kobo into words. Amounts are worked out in the
// database. This file just displays them, using integers only.

function assertKobo(kobo: number): void {
  if (!Number.isSafeInteger(kobo)) {
    throw new RangeError('Money must be a whole number of kobo');
  }
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** ₦135,000, or ₦28,500.50 when there are kobo. */
export function formatNaira(kobo: number): string {
  assertKobo(kobo);
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  const naira = Math.floor(abs / 100);
  const rest = abs % 100;
  const fraction = rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`;
  return `${sign}₦${groupThousands(String(naira))}${fraction}`;
}

/** Short form for map pins only: ₦950, ₦135k, ₦1.1m. */
export function formatNairaShort(kobo: number): string {
  assertKobo(kobo);
  if (kobo < 0) throw new RangeError('Pin prices cannot be negative');

  const naira = Math.round(kobo / 100);
  if (naira < 1000) return `₦${naira}`;

  const thousands = Math.round(naira / 1000);
  if (thousands < 1000) return `₦${thousands}k`;

  // Tenths of a million, rounded, then shown without a trailing .0
  const tenths = Math.round(naira / 100_000);
  const whole = Math.floor(tenths / 10);
  const decimal = tenths % 10;
  return decimal === 0 ? `₦${whole}m` : `₦${whole}.${decimal}m`;
}
