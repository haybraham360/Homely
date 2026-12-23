// Fills in the parser prompt. The fixed part (rules and lists) comes first and is cached;
// the changing part (today, the date table, current filters) comes last.
import type { ParsedSearch } from '../_shared/search-contract.ts';
import { addDays, compareDates, weekdayLong } from '../_shared/dates.ts';
import { compactParsed } from './convert.ts';
import { PROMPT_TEMPLATE } from './prompt-template.ts';
import type { Refs } from './refs.ts';

const SPLIT = 'Today is {{weekday}}';
const DATE_TABLE_DAYS = 28;

function rows(lines: string[][]): string {
  return lines.map((cells) => cells.join(' | ')).join('\n');
}

export function dateTable(today: string): string {
  return Array.from({ length: DATE_TABLE_DAYS }, (_, i) => {
    const day = addDays(today, i);
    const tag = i === 0 ? ' (today)' : i === 1 ? ' (tomorrow)' : '';
    return `${weekdayLong(day)} ${day}${tag}`;
  }).join('\n');
}

export function buildPrompt(
  refs: Refs,
  today: string,
  current: Partial<ParsedSearch> | null,
): { fixed: string; changing: string } {
  const at = PROMPT_TEMPLATE.indexOf(SPLIT);
  if (at < 0) throw new Error('Prompt template is missing its changing part');

  const places = rows(refs.places.map((p) => [p.slug, p.name, p.aliases.join(', ')]));
  const tags = rows(refs.tags.map((t) => [t.slug, t.label, t.synonyms.join(', ')]));
  // Holidays that are not over yet. The list changes only when a holiday ends.
  const holidays = rows(
    refs.events
      .filter((e) => compareDates(e.ends_on, today) > 0)
      .map((e) => [e.name, e.aliases.join(', '), e.starts_on, e.ends_on]),
  );

  const fixed = PROMPT_TEMPLATE.slice(0, at)
    .replace('{{places}}', places)
    .replace('{{tags}}', tags)
    .replace('{{calendar_events}}', holidays)
    .trimEnd();

  const shown = current ? compactParsed(current) : null;
  const changing = PROMPT_TEMPLATE.slice(at)
    .replace('{{weekday}}', weekdayLong(today))
    .replace('{{today}}', today)
    .replace('{{date_table}}', dateTable(today))
    .replace(
      '{{current_filters_or_none}}',
      shown && Object.keys(shown).length ? JSON.stringify(shown) : 'None',
    );

  return { fixed, changing };
}

/** The guest's text as data, inside tags it cannot close. */
export function userMessage(text: string): string {
  return `<request>${text.replace(/[<>]/g, '')}</request>`;
}
