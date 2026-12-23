// Reading the project's API keys inside an Edge Function. Shared by every function.
/** Supabase gives named keys as JSON ({"default": "sb_..."}); the local CLI may give one key. */
export function keys(jsonName: string, singleName: string, legacyName: string): string[] {
  const json = Deno.env.get(jsonName);
  if (json) {
    try {
      const values = Object.values(JSON.parse(json) as Record<string, unknown>);
      const found = values.filter((v): v is string => typeof v === 'string' && v.length > 0);
      if (found.length) return found;
    } catch {
      // fall through to the single-key names
    }
  }
  return [Deno.env.get(singleName), Deno.env.get(legacyName)].filter((v): v is string => !!v);
}
