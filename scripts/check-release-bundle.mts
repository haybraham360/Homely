// Builds a release bundle for Android and iOS into a temporary folder and
// fails if development-only code (the component gallery) or a secret key got into it.
// Prints each bundle's size: it is most of what a phone reads before the search box shows.
// Slow (a few minutes), so it is not part of `npm run check`. Run before releases.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DEV_ONLY = ['Component gallery', 'Real guests never see this screen'];
// Only values starting EXPO_PUBLIC_ may reach the app (docs/10). Never prints what it finds.
const SECRETS: [string, RegExp][] = [
  ['a Supabase secret key', /sb_secret_[A-Za-z0-9_-]{8}/],
  ['a Paystack secret key', /sk_(test|live)_[A-Za-z0-9]{8}/],
  ['a Claude key', /sk-ant-[A-Za-z0-9_-]{8}/],
  ['a Resend key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8}/],
];

// Supabase's older keys are tokens: only what is inside says whether it is the secret one.
function secretsIn(text: string): string[] {
  const found = SECRETS.filter(([, shape]) => shape.test(text)).map(([what]) => what);
  for (const [, middle] of text.matchAll(/eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)/g)) {
    if (/"role"\s*:\s*"service_role"/.test(Buffer.from(middle!, 'base64url').toString())) {
      found.push('a service role token');
    }
  }
  return found;
}

// First, that made-up keys of each kind are noticed: a check that sees nothing looks like a pass.
const token = (role: string) =>
  ['{"alg":"HS256"}', `{"iss":"supabase","ref":"abcdefghijklmnopqrst","role":"${role}"}`]
    .map((part) => Buffer.from(part).toString('base64url'))
    .join('.');
const made = ['sb_secret_', 'sk_live_', 'sk-ant-', 're_abcdefgh1_'].map((k) => `${k}abcdefgh1234`);
if (
  ![...made, token('service_role')].every((key) => secretsIn(`x="${key}"`).length === 1) ||
  secretsIn(`x="${token('anon')}"; y="sb_secret_"`).length > 0
) {
  throw new Error('The secret key check itself is broken.');
}

const out = mkdtempSync(path.join(tmpdir(), 'homely-release-'));

function build(name: string, ...options: string[]): { platform: string; bundle: Buffer }[] {
  const dir = path.join(out, name);
  execFileSync(
    'npx',
    [
      'expo',
      'export',
      '--platform',
      'android',
      '--platform',
      'ios',
      '--output-dir',
      dir,
      ...options,
    ],
    { stdio: 'ignore' },
  );
  const jsDir = path.join(dir, '_expo', 'static', 'js');
  return readdirSync(jsDir).flatMap((platform) =>
    readdirSync(path.join(jsDir, platform)).map((file) => ({
      platform,
      bundle: readFileSync(path.join(jsDir, platform, file)),
    })),
  );
}

try {
  const problems: string[] = [];
  for (const { platform, bundle } of build('release')) {
    console.log(`${platform}: ${(bundle.length / 1_000_000).toFixed(1)} MB`);
    for (const words of DEV_ONLY) {
      if (bundle.includes(words)) problems.push(`${platform}: contains "${words}"`);
    }
  }
  // Keys are looked for in plain JavaScript. The release form packs all its text together with
  // no gaps, so the bare "sb_secret_" in Supabase's own library reads as if a key followed it.
  const plain = build('plain', '--no-bytecode', '--no-minify');
  if (new Set(plain.map((one) => one.platform)).size !== 2) problems.push('a bundle is missing');
  for (const { platform, bundle } of plain) {
    const text = bundle.toString('latin1');
    for (const what of secretsIn(text)) problems.push(`${platform}: contains ${what}`);
  }
  if (problems.length > 0) {
    console.error('Problems with the release bundle:\n' + problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      'Release bundles for android and ios contain no development-only code and no secret keys.',
    );
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
