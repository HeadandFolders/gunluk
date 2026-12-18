import { parseJsonLoose } from '../llm/http';
import type { WebCitation } from '../translate/openrouter';

export const WORDS_PER_REQUEST = 5;
export const MAX_WORDS_PER_RUN = 10;
export const MIN_PAIRS_PER_WORD = 3;
export const MAX_PAIRS_PER_WORD = 6;
export const MIN_SENTENCE_WORDS = 6;
export const MAX_SENTENCE_WORDS = 25;

const REVERSO_HOST = 'context.reverso.net';

const OFFENSIVE = new Set([
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'nigger',
  'nigga',
  'faggot',
  'slut',
  'whore',
]);

export function parseWordList(raw: string, expected: number, skip: readonly string[]): string[] | null {
  let parsed: unknown;
  try {
    parsed = parseJsonLoose<unknown>(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== expected) return null;
  const avoid = new Set(skip.map((word) => word.toLowerCase()));
  const words: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'string') return null;
    const word = item.trim().toLowerCase();
    if (!/^[a-z]+$/.test(word) || word.length < 3 || word.length > 24) return null;
    if (avoid.has(word) || words.includes(word)) return null;
    words.push(word);
  }
  return words;
}

/** Pairs copied from one search response. Failed pairs are left out. At most six are kept. */
export function parseReversoPairs(word: string, raw: string, citations: WebCitation[]): SourcedPair[] {
  let parsed: unknown;
  try {
    parsed = parseJsonLoose<unknown>(raw);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const pairs = (parsed as { pairs?: unknown }).pairs;
  if (!Array.isArray(pairs)) return [];
  const found: SourcedPair[] = [];
  const seen = new Set<string>();
  for (const item of pairs) {
    if (found.length >= MAX_PAIRS_PER_WORD) break;
    const pair = pairFrom(word, item, citations);
    if (!pair) continue;
    const key = norm(pair.english);
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(pair);
  }
  return found;
}

export interface SourcedPair {
  word: string;
  english: string;
  turkish: string;
  sourceUrl: string;
}

function pairFrom(word: string, item: unknown, citations: WebCitation[]): SourcedPair | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const row = item as { english_sentence?: unknown; turkish_sentence?: unknown; source_url?: unknown };
  const english = typeof row.english_sentence === 'string' ? clean(row.english_sentence) : '';
  const turkish = typeof row.turkish_sentence === 'string' ? clean(row.turkish_sentence) : '';
  const sourceUrl = typeof row.source_url === 'string' ? row.source_url.trim() : '';
  const count = english.split(/\s+/).filter(Boolean).length;
  if (!english || !turkish || count < MIN_SENTENCE_WORDS || count > MAX_SENTENCE_WORDS) return null;
  if (offensive(english) || offensive(turkish)) return null;
  if (!reversoHost(sourceUrl)) return null;
  if (!cited(english, citations)) return null;
  return { word, english, turkish, sourceUrl };
}

function cited(english: string, citations: WebCitation[]): boolean {
  const needle = norm(english);
  if (!needle) return false;
  const hay = norm(
    citations
      .filter((cite) => reversoHost(cite.url))
      .map((cite) => cite.content)
      .join('\n'),
  );
  return hay.includes(needle);
}

function reversoHost(url: string): boolean {
  try {
    return new URL(url).hostname.replace(/^www\./, '') === REVERSO_HOST;
  } catch {
    return false;
  }
}

function offensive(value: string): boolean {
  return norm(value)
    .split(' ')
    .some((word) => OFFENSIVE.has(word));
}

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}
