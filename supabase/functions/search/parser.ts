// Step 2 of a search: Claude reads the guest's text into ParsedSearch. Nothing else.
// docs/03-search.md, "Calling Claude". Any failure returns null and the simple parser
// takes over, so search never depends on Claude being up.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ParsedSearch, type ResolvedFilters } from '../_shared/search-contract.ts';
import { filtersToParsed } from './convert.ts';
import { buildPrompt, userMessage } from './prompt.ts';
import type { Refs } from './refs.ts';

/** Don't change without rerunning the evals (docs/03). */
export const MODEL = 'claude-haiku-5-5';
/** A ParsedSearch is about 300 tokens; this leaves room without letting a reply run on. */
const MAX_TOKENS = 1024;
/** One retry, and only if at least this much of the 5 seconds is left. */
const RETRY_MIN_MS = 2000;

const ENUM_FIELDS = ['intent', 'budget_basis', 'sort'] as const;
const ENUM_LISTS = ['property_types', 'amenities', 'vibes'] as const;

/** JSON text from Claude to a checked ParsedSearch. Enum values are lower-cased first. */
export function readParsed(content: string): ParsedSearch {
  const raw = JSON.parse(content) as Record<string, unknown>;
  if (raw && typeof raw === 'object') {
    for (const key of ENUM_FIELDS) {
      if (typeof raw[key] === 'string') raw[key] = (raw[key] as string).toLowerCase();
    }
    for (const key of ENUM_LISTS) {
      if (Array.isArray(raw[key])) {
        raw[key] = (raw[key] as unknown[]).map((v) => (typeof v === 'string' ? v.toLowerCase() : v));
      }
    }
  }
  return ParsedSearch.parse(raw);
}

/** The schema sent to the API comes from Zod; reading the answer is ours. */
const OUTPUT_FORMAT = { ...zodOutputFormat(ParsedSearch), parse: readParsed };

type ParseParams = Parameters<Anthropic['messages']['parse']>[0];
interface ParseReply {
  stop_reason: string | null;
  parsed_output: unknown;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
}
/** client.messages.parse, or a fake in tests. */
export type ParseFn = (params: ParseParams, options: { timeout: number }) => Promise<ParseReply>;

export function clientParse(apiKey: string): ParseFn {
  // Retries are ours: one, only for overload or server errors, inside the time limit.
  // logLevel off: the SDK must never write request bodies (guest text) to the logs.
  const client = new Anthropic({ apiKey, maxRetries: 0, logLevel: 'off' });
  return (params, options) => client.messages.parse(params, options) as Promise<ParseReply>;
}

export interface ParseInput {
  text: string;
  refs: Refs;
  today: string;
  /** Current filters, for a follow-up. Evals pass the words-level shape directly. */
  current: ResolvedFilters | Partial<ParsedSearch> | null;
}

export interface ParseResult {
  parsed: ParsedSearch;
  usage: ParseReply['usage'];
}

function retryable(error: unknown): boolean {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return false;
  return error instanceof Anthropic.APIError && typeof error.status === 'number' &&
    (error.status === 529 || error.status >= 500);
}

/** Never the error's own message: it can hold what the guest typed. */
function failure(error: unknown): string {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
  if (error instanceof Anthropic.APIError && typeof error.status === 'number') return `http_${error.status}`;
  if (error instanceof Anthropic.APIConnectionError) return 'no_connection';
  return 'bad_answer';
}

function toWords(current: ParseInput['current']): Partial<ParsedSearch> | null {
  if (current === null) return null;
  return 'place_slugs' in current ? filtersToParsed(current as ResolvedFilters) : current;
}

export async function parseWithClaude(
  call: ParseFn,
  input: ParseInput,
  time: { now: () => number; deadline: number; failed?: (reason: string) => void },
): Promise<ParseResult | null> {
  const { fixed, changing } = buildPrompt(input.refs, input.today, toWords(input.current));
  const params = {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    // Haiku 5.5 thinks by default. Reading text into a schema needs no thinking, and
    // without it a search is fastest. Effort low keeps the answer short. Both are
    // checked by the evals; raise them only if the pass marks are missed.
    thinking: { type: 'disabled' },
    output_config: { effort: 'low', format: OUTPUT_FORMAT },
    system: [
      { type: 'text', text: fixed, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: changing },
    ],
    messages: [{ role: 'user', content: userMessage(input.text) }],
  } as ParseParams;
  const fail = (reason: string) => {
    time.failed?.(reason);
    return null;
  };

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const remaining = time.deadline - time.now();
    if (remaining <= 0 || (attempt === 2 && remaining < RETRY_MIN_MS)) return fail('no_time_left');
    try {
      const reply = await call(params, { timeout: remaining });
      if (reply.stop_reason !== 'end_turn') return fail(`stopped_${reply.stop_reason}`);
      const checked = ParsedSearch.safeParse(reply.parsed_output);
      return checked.success ? { parsed: checked.data, usage: reply.usage } : fail('bad_answer');
    } catch (error) {
      if (attempt === 1 && retryable(error)) continue;
      return fail(failure(error));
    }
  }
  return null;
}
