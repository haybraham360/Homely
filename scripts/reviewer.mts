// `npm run reviewer -- open --email <address> --project <its name>`: lets a store reviewer sign in.
// `npm run reviewer -- close ...` shuts that account again. Same settings as import:stays; without
// them it uses the local database. `open` prints the password once: put it only in the stores' forms.
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';
import { closeReviewer, openReviewer } from './reviewer-account.ts';
import { checkTarget } from './stays-file.ts';
import { target } from './target.mts';

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { email: { type: 'string' }, project: { type: 'string' } },
  });
  const what = positionals[0];
  if ((what !== 'open' && what !== 'close') || !values.email?.includes('@')) {
    throw new Error('Say what to do: npm run reviewer -- open --email <address> (or close)');
  }
  const { url, key } = target();
  const kind = checkTarget(url, values.project);
  console.log(`The ${kind === 'local' ? 'LOCAL' : `HOSTED "${values.project}"`} project`);
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (what === 'close') {
    await closeReviewer(db, values.email);
    console.log(
      'Closed. Nobody can sign in with that account. A phone already signed in can still read and send messages for up to an hour.',
    );
  } else {
    const password = await openReviewer(db, values.email);
    console.log(`Open. Any older password has stopped working. The new one, shown only now:\n`);
    console.log(`  ${password}\n`);
    console.log(
      "Put it only in the stores' review forms. Close the account when they have finished.",
    );
  }
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
