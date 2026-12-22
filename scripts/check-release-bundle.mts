// Builds a release bundle for Android and iOS into a temporary folder and
// fails if development-only code (the component gallery) got into it.
// Slow (about a minute), so it is not part of `npm run check`. Run before releases.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DEV_ONLY = ['Component gallery', 'Real guests never see this screen'];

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
      for (const text of DEV_ONLY) {
        if (bundle.includes(text)) problems.push(`${platform}: contains "${text}"`);
      }
    }
  }
  if (problems.length > 0) {
    console.error('Development-only code is in the release bundle:\n' + problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Release bundles for android and ios contain no development-only code.');
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
