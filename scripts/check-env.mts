// `npm run check:env`: checks the app's settings in .env.local and says clearly what is missing.
// Prints names only, never values.
import { MissingEnvError, readEnv } from '../src/lib/env.ts';

try {
  readEnv(process.env);
  console.log('Settings look right.');
} catch (error) {
  if (error instanceof MissingEnvError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
