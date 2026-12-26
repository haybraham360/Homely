// The decisions behind `npm run online:demo`. Pure, so they can be tested without a project.

export type HostedProject = { ref: string; name: string };

/** The one project with exactly this name or id. Never guesses between several. */
export function pickProject(answer: unknown, wanted: string): HostedProject {
  const list = Array.isArray(answer)
    ? answer
    : ((answer as { projects?: unknown } | null)?.projects ?? null);
  if (!Array.isArray(list)) throw new Error("Supabase's list of projects could not be read.");
  const projects = list.map((p) => ({ ref: String(p.ref ?? p.id ?? ''), name: String(p.name) }));
  const found = projects.filter((p) => p.ref === wanted || p.name === wanted);
  if (found.length === 1 && /^[a-z0-9]{20}$/.test(found[0]!.ref)) return found[0]!;
  const names = projects.map((p) => `"${p.name}" (${p.ref})`).join(', ') || 'none';
  throw new Error(
    found.length > 1
      ? `Several projects are called "${wanted}". Use the id instead: ${names}`
      : `No project is called "${wanted}". Your projects: ${names}`,
  );
}

/** The new kind of keys only: they start sb_publishable_ and sb_secret_. */
export function pickKeys(answer: unknown): { publishable: string; secret: string } {
  // Whatever Supabase wraps them in, a key looks the same.
  const text = JSON.stringify(answer) ?? '';
  const publishable = /"(sb_publishable_[\w-]+)"/.exec(text)?.[1];
  const secret = /"(sb_secret_[\w-]+)"/.exec(text)?.[1];
  if (!publishable || !secret) {
    throw new Error(
      'The project needs a publishable key and a secret key. In Supabase: Project Settings, API Keys, "Create new API keys".',
    );
  }
  return { publishable, secret };
}

/** Where the web version will be: https, with nothing after the name. */
export function webAddress(value: string | undefined): string {
  const url = value && URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== 'https:' || value!.replace(/\/$/, '') !== url.origin) {
    throw new Error('Say where the web version is, such as --web https://homely-demo.vercel.app');
  }
  return url.origin;
}

/** The tables in Supabase's description of a project. It leaves the list out when there are none. */
export function tableNames(answer: unknown): string[] {
  const { swagger, paths, definitions } = (answer ?? {}) as {
    swagger?: string;
    paths?: object;
    definitions?: object;
  };
  if (definitions) return Object.keys(definitions);
  const empty = swagger && paths && Object.keys(paths).every((path) => path === '/');
  if (!empty) throw new Error("The project's tables could not be read.");
  return [];
}

export type Contents = {
  /** Tables the project shows to its secret key. */
  tables: string[];
  people: number;
  realStays: number;
  /** Its functions were already told to pretend: only an earlier run of this does that. */
  markedDemo: boolean;
};

/** Null when it is safe to load the demo: an empty project, or one that is already the demo. */
export function whyNot(c: Contents): string | null {
  const ours = c.tables.includes('listings') && c.tables.includes('app_settings');
  if (!ours && (c.tables.length > 0 || c.people > 0)) {
    return 'That project already holds something else. Make a new, empty one for the demo.';
  }
  // A real project looks just like this before its first stays are loaded.
  if (ours && !c.markedDemo) {
    return 'That project is a Homely project, but not the demo. Make a new, empty one for the demo.';
  }
  if (c.realStays > 0) {
    return `That project has ${c.realStays} stays that aren't samples, so it isn't a demo.`;
  }
  return null;
}

/** Whether the functions' settings, listed by name, say this is already the demo. */
export function isMarkedDemo(settings: unknown): boolean {
  return /"DEMO_PAYMENTS"/.test(JSON.stringify(settings) ?? '');
}

/** What the server functions are told. The Paystack key is a made-up word, not a key. */
export function functionSettings(web: string, jobsSecret: string, salt: string): string {
  return [
    'PAYSTACK_SECRET_KEY=sk_test_homely_demo',
    'DEMO_PAYMENTS=true',
    `WEB_APP_URL=${web}`,
    `JOBS_SECRET=${jobsSecret}`,
    `IP_HASH_SALT=${salt}`,
    '',
  ].join('\n');
}

/** Tells the scheduled jobs where our functions are. Replaces only our own two entries. */
export function vaultSql(ref: string, jobsSecret: string): string {
  if (!/^[a-z0-9]{20}$/.test(ref) || !/^[0-9a-f]{64}$/.test(jobsSecret)) {
    throw new Error('Refusing to write an odd value to the vault.');
  }
  return `do $$ begin
  delete from vault.secrets where name in ('jobs_url', 'jobs_secret');
  perform vault.create_secret('https://${ref}.supabase.co/functions/v1/jobs', 'jobs_url');
  perform vault.create_secret('${jobsSecret}', 'jobs_secret');
end $$;
`;
}
