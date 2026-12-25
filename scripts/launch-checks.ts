// What `npm run check:launch` looks for (docs/12). Pure, so it can be tested without a project.

export type Project = {
  allowSamples: boolean;
  bookingsEnabled: boolean;
  sampleStays: number;
  /** Left over from an online demo (docs/13). */
  demoPayments: boolean;
  demoGuests: boolean;
  publishedStays: number;
  /** How many of our places, tags and holidays are missing from the project. */
  missingLists: number;
  /** The last day any holiday in the project ends. */
  holidaysUntil: string | null;
  operators: number;
  operatorsWithPhone: number;
  hosts: number;
  activeTaxRules: string[];
  /** Edge Functions that didn't answer as ours do. */
  functionsMissing: string[];
};

export type Line = { ok: boolean; text: string };

/** `today` is a Lagos date. */
export function launchLines(p: Project, today: string): Line[] {
  const line = (ok: boolean, good: string, bad: string): Line => ({ ok, text: ok ? good : bad });
  const inAYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  return [
    line(!p.allowSamples, 'Sample stays are turned off', 'Sample stays are turned ON'),
    line(
      p.sampleStays === 0,
      'No sample stays',
      `${p.sampleStays} sample stays are in this project`,
    ),
    line(!p.demoPayments, 'Payments are real', 'Pretend payments are turned ON (DEMO_PAYMENTS)'),
    line(
      !p.demoGuests,
      'Everyone signs in with an email',
      'Anonymous sign-ins are turned ON (Supabase, Authentication, Sign In / Providers)',
    ),
    line(
      p.publishedStays > 0,
      `${p.publishedStays} stays are published`,
      'No stays are published yet (docs/runbook.md, "Load stays")',
    ),
    line(
      p.missingLists === 0,
      'Places, tags and holidays are loaded',
      `${p.missingLists} places, tags or holidays are missing. Run npm run setup:project`,
    ),
    line(
      p.holidaysUntil !== null && p.holidaysUntil >= inAYear,
      `Holidays are known until ${p.holidaysUntil}`,
      `Holidays are known only until ${p.holidaysUntil ?? 'never'}. Add the next year to data/calendar-events.json`,
    ),
    line(p.hosts > 0, `${p.hosts} hosts`, 'Nobody has the host role yet'),
    line(p.operators > 0, `${p.operators} operators`, 'Nobody has the operator role yet'),
    line(
      p.operatorsWithPhone > 0,
      `${p.operatorsWithPhone} operators get alerts on their phone`,
      'No operator gets alerts on a phone: one must sign in on a phone and turn notifications on',
    ),
    line(
      p.functionsMissing.length === 0,
      'Every server function answers',
      `These server functions don't answer: ${p.functionsMissing.join(', ')}`,
    ),
    line(p.bookingsEnabled, 'Bookings are open', 'Bookings are turned off (app_settings)'),
  ];
}

/** Things only a person can confirm, said every time so nobody takes a full page of ticks for a yes. */
export function forYou(p: Pick<Project, 'activeTaxRules'>): string[] {
  return [
    p.activeTaxRules.length > 0
      ? `These tax rules are on: ${p.activeTaxRules.join(', ')}. Has the accountant confirmed them?`
      : 'No tax rule is on. Has the accountant confirmed that is right?',
    'In the SQL editor, `select warn_operator();` answers 0 for everything.',
    'Every other line in docs/12, "Must be true": only the owner can tick them.',
  ];
}
