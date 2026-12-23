// Typed text goes from the Search screen to Results in memory, never in the route.
// A link such as homely://results?text=... can then never start a search (and a Claude call)
// without the person pressing Search themselves.

const pending = new Map<string, string>();
let next = 0;

export function handOff(text: string): string {
  next += 1;
  const id = `${Date.now().toString(36)}-${next}`;
  pending.clear(); // Only the latest search is waiting.
  pending.set(id, text);
  return id;
}

/** The text for this id, once. Unknown ids, such as one written into a link, give null. */
export function takeHandoff(id: string | undefined): string | null {
  if (!id) return null;
  const text = pending.get(id) ?? null;
  pending.delete(id);
  return text;
}
