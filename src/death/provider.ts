import type { Db } from '../db/client';
import { parseJsonLoose } from '../llm/http';
import { LlmError } from '../llm/types';
import { openRouterReply, type WebCitation } from '../translate/openrouter';

/** One example pair copied from Reverso Context search results. */
export interface SourcedSentence {
  word: string;
  english: string;
  turkish: string;
  sourceUrl: string;
}

/**
 * Where Deathmode sentences come from.
 * Swap the implementation to change the source without touching the game.
 */
export interface SentenceProvider {
  /** One validated pair, or null when this slot could not be filled. Never throws. */
  acquire(usedWords: string[]): Promise<SourcedSentence | null>;
}

const ATTEMPTS = 3;
const REVERSO_HOST = 'context.reverso.net';

/**
 * Asks the configured OpenRouter model to search Reverso Context.
 * Nothing is fetched from Reverso directly. A pair is kept only when its URL
 * is on that host and the English sentence appears in the returned citations.
 */
export function reversoSentenceProvider(db: Db): SentenceProvider {
  return {
    async acquire(usedWords) {
      const skip = new Set(usedWords.map((word) => word.toLowerCase()));
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        try {
          const word = await chooseWord(db, [...skip]);
          if (!word) continue;
          skip.add(word);
          const pair = await searchPair(db, word);
          if (pair) return pair;
        } catch (err) {
          logFail('reverso lookup failed', err);
          if (err instanceof LlmError && (err.kind === 'auth' || err.kind === 'config')) return null;
        }
      }
      logFail('reverso returned nothing after 3 words');
      return null;
    },
  };
}

async function chooseWord(db: Db, skip: string[]): Promise<string | null> {
  const avoid = skip.slice(-80).join(', ');
  const raw = await openRouterReply(db, {
    maxTokens: 40,
    messages: [
      {
        role: 'system',
        content:
          'Choose one English word for an intermediate learner. Everyday topics, mixed difficulty. Not a name. Reply with ONLY JSON {"word":"..."}.',
      },
      {
        role: 'user',
        content: avoid ? `Do not choose: ${avoid}` : 'Choose any suitable word.',
      },
    ],
  });
  const parsed = readJson(raw.text);
  const word = typeof parsed?.word === 'string' ? parsed.word.trim().toLowerCase() : '';
  if (!/^[a-z]+(?:-[a-z]+)?$/.test(word) || word.length < 3 || word.length > 18) return null;
  if (skip.includes(word)) return null;
  return word;
}

async function searchPair(db: Db, word: string): Promise<SourcedSentence | null> {
  const ask: Parameters<typeof openRouterReply>[1] = {
    maxTokens: 400,
    web: { maxResults: 5, includeDomains: [REVERSO_HOST] },
    messages: [
      {
        role: 'system',
        content:
          'You copy one example from the web search results. Reply with ONLY JSON. ' +
          'Never invent, translate, or complete a sentence. If the results do not contain an English sentence and its Turkish translation, reply {"none":true}.',
      },
      {
        role: 'user',
        content:
          `Search Reverso Context for the English word "${word}". Query: site:${REVERSO_HOST} english-turkish ${word}. ` +
          'Copy ONE example sentence pair that appears in the results, about 6 to 20 English words, understandable on its own, not offensive. ' +
          'JSON: {"word":"...","english_sentence":"...","turkish_sentence":"...","source_url":"https://context.reverso.net/..."}',
      },
    ],
  };

  let reply = await openRouterReply(db, ask);
  let pair = pairFrom(word, reply.text, reply.citations);
  if (!pair && !readJson(reply.text)) {
    reply = await openRouterReply(db, ask);
    pair = pairFrom(word, reply.text, reply.citations);
  }
  if (!pair) logFail(`discarded Reverso result for "${word}"`);
  return pair;
}

function pairFrom(word: string, raw: string, citations: WebCitation[]): SourcedSentence | null {
  const parsed = readJson(raw);
  if (!parsed || parsed.none === true) return null;
  const english = typeof parsed.english_sentence === 'string' ? clean(parsed.english_sentence) : '';
  const turkish = typeof parsed.turkish_sentence === 'string' ? clean(parsed.turkish_sentence) : '';
  const sourceUrl = typeof parsed.source_url === 'string' ? parsed.source_url.trim() : '';
  const count = english.split(/\s+/).filter(Boolean).length;
  if (!english || !turkish || count < 6 || count > 20) return null;
  if (!reversoHost(sourceUrl)) return null;
  if (!cited(english, citations)) return null;
  return { word, english, turkish, sourceUrl };
}

function cited(english: string, citations: WebCitation[]): boolean {
  const needle = norm(english);
  if (!needle) return false;
  const hay = norm(citations.map((cite) => `${cite.title}\n${cite.content}`).join('\n'));
  return hay.includes(needle);
}

function reversoHost(url: string): boolean {
  try {
    return new URL(url).hostname.replace(/^www\./, '') === REVERSO_HOST;
  } catch {
    return false;
  }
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

function readJson(raw: string): Record<string, unknown> | null {
  try {
    const parsed = parseJsonLoose<unknown>(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function logFail(reason: string, err?: unknown): void {
  const detail = err instanceof Error ? err.message : '';
  console.warn(`[deathmode] ${reason}${detail ? `: ${detail}` : ''}`);
}
