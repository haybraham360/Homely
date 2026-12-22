// The app's settings. Only EXPO_PUBLIC_ values may be here: they are built into the app
// and anyone can read them. Secrets live in Edge Functions (docs/10).
import { z } from 'zod';

const schema = z.object({
  EXPO_PUBLIC_SUPABASE_URL: z.url({ protocol: /^https?$/ }),
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().trim().min(1),
});

export type AppEnv = z.infer<typeof schema>;

export class MissingEnvError extends Error {
  constructor(names: string[]) {
    super(
      `Homely can't start: these settings are missing or wrong: ${names.join(', ')}. ` +
        'Copy .env.example to .env.local, fill them in, then restart with `npm start`.',
    );
    this.name = 'MissingEnvError';
  }
}

/** Checks the given values. The message names what is wrong but never includes a value. */
export function readEnv(source: Record<string, string | undefined>): AppEnv {
  const result = schema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new MissingEnvError(names);
  }
  return result.data;
}

let cached: AppEnv | undefined;

/** The app's settings, checked once. Expo only inlines `process.env.EXPO_PUBLIC_*` written out in full. */
export function getEnv(): AppEnv {
  cached ??= readEnv({
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  return cached;
}
