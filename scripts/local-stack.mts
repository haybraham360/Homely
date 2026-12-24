// For scripts that check the real thing on this computer: the local database, and the Edge
// Functions started with settings made up on the spot. Nothing here can reach a hosted project,
// and no real key is read.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DB = 'supabase_db_homely';
const RUNTIME = 'supabase_edge_runtime_homely';
export const API = 'http://127.0.0.1:54321';

export function sql(query: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'],
    { input: query, encoding: 'utf8' },
  ).trim();
}

/** The local project's own keys. */
export function localKeys(): { publishable: string; secret: string } {
  const raw = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const status = JSON.parse(raw.slice(raw.indexOf('{'))) as Record<string, string>;
  if (status.API_URL !== API) throw new Error('This is not the local project.');
  return { publishable: status.PUBLISHABLE_KEY!, secret: status.SECRET_KEY! };
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Starts the Edge Functions with only these settings. Call what it returns to stop them. */
export async function startFunctions(
  settings: Record<string, string>,
): Promise<() => Promise<void>> {
  const running = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' });
  if (running.split('\n').includes(RUNTIME)) {
    throw new Error('The functions are already running. Stop `supabase functions serve` first.');
  }
  const folder = mkdtempSync(path.join(tmpdir(), 'homely-functions-'));
  const file = path.join(folder, 'env');
  writeFileSync(
    file,
    Object.entries(settings)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
  );
  const child = spawn('npx', ['supabase', 'functions', 'serve', '--env-file', file], {
    stdio: 'ignore',
    detached: true,
  });
  const stop = async () => {
    try {
      process.kill(-child.pid!, 'SIGINT');
    } catch {
      // Already gone.
    }
    for (let i = 0; i < 20 && child.exitCode === null; i++) await wait(250);
    rmSync(folder, { recursive: true, force: true });
  };
  for (let i = 0; i < 60; i++) {
    // Any answer from the function itself means it is up: it refuses a GET.
    const answer = await fetch(`${API}/functions/v1/search`).catch(() => null);
    if (answer?.status === 405) return stop;
    await answer?.body?.cancel();
    await wait(500);
  }
  await stop();
  throw new Error('The functions did not start. Is Docker running, and `npm run db:start`?');
}

/**
 * The search function by itself, in Deno. The local functions server puts everyone through one
 * small worker and restarts it every few seconds under load, which hides how fast ours is.
 */
export async function startSearchAlone(
  settings: Record<string, string>,
): Promise<{ url: string; stop: () => void }> {
  const port = 8791;
  const keys = localKeys();
  const child = spawn(
    'npx',
    [
      'deno',
      'run',
      '--config=supabase/functions/search/deno.json',
      '--allow-env',
      '--allow-net',
      'supabase/functions/search/index.ts',
    ],
    {
      stdio: 'ignore',
      detached: true,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`,
        SUPABASE_URL: API,
        SUPABASE_SECRET_KEY: keys.secret,
        SUPABASE_PUBLISHABLE_KEY: keys.publishable,
        ...settings,
      } as unknown as NodeJS.ProcessEnv,
    },
  );
  const stop = () => {
    try {
      process.kill(-child.pid!, 'SIGTERM');
    } catch {
      // Already gone.
    }
  };
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    const answer = await fetch(url).catch(() => null);
    if (answer?.status === 405) return { url, stop };
    await wait(250);
  }
  stop();
  throw new Error('The search function did not start.');
}
