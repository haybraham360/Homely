// Before a search is logged, anything that looks like an email address or phone number
// is replaced (docs/03-search.md, "Safety and limits").

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
// A run of digits with optional spaces, dashes, dots or brackets and a leading +.
const DIGIT_RUN = /\+?\d[\d\s()./-]*\d/g;
/** "50000-80000": two amounts with a dash, neither starting with 0, is a price range. */
const RANGE = /^[1-9]\d{0,6}\s*-\s*[1-9]\d{0,6}$/;
/** A written date: 24.12.2026, 25/12/26, 2026-12-25 or 25/12. */
const DATE = /^(?:\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?|\d{4}-\d{1,2}-\d{1,2})$/;
/** Nigerian numbers have 11 digits (0803…) or 13 with 234. Anything from 10 digits counts. */
const PHONE_DIGITS = 10;

/** "24.12.2026 - 27.12.2026" or "25/12/2026-28/12/2026": one or two dates, not a phone. */
function isDates(run: string): boolean {
  const ways = [[run.trim()], run.split(/\s+-\s+/), run.split(/\s*-\s*/)];
  return ways.some((parts) => parts.length <= 2 && parts.every((p) => DATE.test(p.trim())));
}

export function redact(text: string): string {
  return text.replace(EMAIL, '[email]').replace(DIGIT_RUN, (run) => {
    if (RANGE.test(run) || isDates(run)) return run;
    const digits = run.replace(/\D/g, '').length;
    // Dates like 2026-12-25 have 8 digits and budgets far fewer than 10, so they stay.
    return digits >= PHONE_DIGITS ? '[phone]' : run;
  });
}

export function redactDeep<T>(value: T): T {
  if (typeof value === 'string') return redact(value) as T;
  if (Array.isArray(value)) return value.map(redactDeep) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v)])) as T;
  }
  return value;
}
