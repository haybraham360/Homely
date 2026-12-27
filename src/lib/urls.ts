/** The address, or null when it isn't one. `URL.canParse` is missing in browsers from before 2024. */
export function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
