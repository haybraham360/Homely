// `npm run online:demo -- --project <its name> --web <the website's address>`: puts the demo in a
// hosted Supabase project of its own: tables, sample stays, server functions and pretend payments.
//
// - Needs `npx supabase login` first. It reads the project's keys through that sign-in, keeps them
//   in memory and never prints the secret one.
// - Only looks, and says what it would do, until --yes is added.
// - Refuses a project that holds anything else. Safe to run again.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';
import {
  functionSettings,
  isMarkedDemo,
  pickKeys,
  pickProject,
  vaultSql,
  webAddress,
  whyNot,
  type Contents,
} from './online-demo.ts';
import { loadSamples } from './sample-data.mts';
import { anonymousSignIns } from './target.mts';

/** Reads an answer. What went wrong is said without the answer, which may hold keys. */
function ask(what: string, args: string[]): unknown {
  try {
    const raw = execFileSync('npx', ['supabase', ...args, '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 60_000,
    });
    return JSON.parse(raw.slice(raw.search(/[[{]/)));
  } catch {
    throw new Error(`Supabase did not give ${what}. Have you run \`npx supabase login\`?`);
  }
}

function run(what: string, args: string[]): void {
  console.log(`\n${what}...`);
  try {
    execFileSync('npx', ['supabase', ...args, '--yes'], { stdio: 'inherit', timeout: 600_000 });
  } catch {
    throw new Error(`That step failed: ${what}. It is safe to run this again.`);
  }
}

async function contents(url: string, key: string): Promise<Omit<Contents, 'markedDemo'>> {
  const answer = await fetch(`${url}/rest/v1/`, {
    headers: { apikey: key },
    signal: AbortSignal.timeout(20_000),
  });
  if (!answer.ok) throw new Error('The project did not answer. Is it still starting, or paused?');
  const { definitions } = (await answer.json()) as { definitions?: object };
  if (!definitions) throw new Error("The project's tables could not be read.");
  const tables = Object.keys(definitions);
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const people = await db.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (people.error) throw new Error("The project's accounts could not be read.");
  let realStays = 0;
  if (tables.includes('listings')) {
    const { count, error } = await db
      .from('listings')
      .select('id', { count: 'exact', head: true })
      .eq('is_sample', false);
    if (error || count === null) throw new Error("The project's stays could not be read.");
    realStays = count;
  }
  return { tables, people: people.data.users.length, realStays };
}

async function main() {
  const { values } = parseArgs({
    options: { project: { type: 'string' }, web: { type: 'string' }, yes: { type: 'boolean' } },
  });
  if (!values.project) throw new Error('Name the project, such as --project homely-demo');
  const web = webAddress(values.web);
  const { ref, name } = pickProject(
    ask('your list of projects', ['projects', 'list']),
    values.project,
  );
  const there = `--remote=${ref}`;
  const keys = pickKeys(ask('the project’s keys', ['projects', 'api-keys', there, '--reveal']));
  const url = `https://${ref}.supabase.co`;
  console.log(`HOSTED project "${name}" (${ref}), for the website ${web}`);
  const markedDemo = isMarkedDemo(ask('its settings', ['secrets', 'list', there]));
  const problem = whyNot({ ...(await contents(url, keys.secret)), markedDemo });
  if (problem) throw new Error(problem);
  if (!values.yes) {
    console.log(
      'Nothing has been changed. It is safe to use for the demo.\nTo set it up, run the same line again with --yes at the end.',
    );
    return;
  }

  const folder = mkdtempSync(join(tmpdir(), 'homely-demo-'));
  try {
    const secret = randomBytes(32).toString('hex');
    const settings = join(folder, 'settings.env');
    const vault = join(folder, 'vault.sql');
    writeFileSync(settings, functionSettings(web, secret, randomBytes(32).toString('hex')), {
      mode: 0o600,
    });
    writeFileSync(vault, vaultSql(ref, secret), { mode: 0o600 });
    run('Settings for the server functions', ['secrets', 'set', there, '--env-file', settings]);
    run('Server functions', ['functions', 'deploy', there, '--use-api']);
    run('Database tables', ['db', 'push', there]);
    run('Scheduled jobs', ['db', 'query', there, '--file', vault]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }

  console.log('\nSample stays...');
  await loadSamples(
    createClient<Database>(url, keys.secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  );

  if (!(await anonymousSignIns(url, keys.publishable))) {
    console.log(
      '\nONE THING TO TURN ON: in Supabase, Authentication, Sign In / Providers, turn on "Allow anonymous sign-ins". Without it, "Try it as a guest" fails.',
    );
  }
  console.log(`\nSettings for the website (these three are safe to be seen):
EXPO_PUBLIC_SUPABASE_URL=${url}
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${keys.publishable}
EXPO_PUBLIC_ONLINE_DEMO=true`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Something went wrong.');
  process.exit(1);
});
