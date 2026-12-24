// Builds a release bundle for Android and iOS into a temporary folder and
// fails if development-only code (the component gallery) or a secret key got into it.
// Prints each bundle's size: it is most of what a phone reads before the search box shows.
// Slow (about a minute), so it is not part of `npm run check`. Run before releases.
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
  ['a service role token', /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]*c2VydmljZV9yb2xl/],
];

const out = mkdtempSync(path.join(tmpdir(), 'homely-release-'));
try {
  execFileSync(
    'npx',
    ['expo', 'export', '--platform', 'android', '--platform', 'ios', '--output-dir', out],
    { stdio: 'ignore' },
  );
  const jsDir = path.join(out, '_expo', 'static', 'js');
  const problems: string[] = [];
  for (const platform of readdirSync(jsDir)) {
    for (const file of readdirSync(path.join(jsDir, platform))) {
      const bundle = readFileSync(path.join(jsDir, platform, file));
      console.log(`${platform}: ${(bundle.length / 1_000_000).toFixed(1)} MB`);
      const text = bundle.toString('latin1');
      for (const [what, shape] of SECRETS) {
        if (shape.test(text)) problems.push(`${platform}: contains ${what}`);
      }
      for (const text of DEV_ONLY) {
        if (bundle.includes(text)) problems.push(`${platform}: contains "${text}"`);
      }
    }
  }
  if (problems.length > 0) {
    console.error('These must not be in the release bundle:\n' + problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      'Release bundles for android and ios contain no development-only code and no secret keys.',
    );
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
