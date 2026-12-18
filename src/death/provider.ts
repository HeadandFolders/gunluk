import type { Db } from '../db/client';
import { LlmError } from '../llm/types';
import { RateLimitError } from '../translate/rate-limit';
import { deathChat, deathReply } from './gate';
import {
  MAX_PAIRS_PER_WORD,
  parseReversoPairs,
  parseWordList,
  type SourcedPair,
} from './reverso';

const REVERSO_HOST = 'context.reverso.net';

/**
 * One call for `count` advanced English words that are not in `skip`.
 * The list is kept only when it contains exactly that many distinct single words.
 * A bad reply is asked for once more.
 */
export async function requestWords(db: Db, count: number, skip: readonly string[]): Promise<string[] | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await deathChat(db, {
        maxTokens: 300,
        messages: [
          {
            role: 'system',
            content:
              `Choose exactly ${count} distinct single English words at B2-C2 level. ` +
              'Advanced vocabulary, any part of speech. Not a name, not a phrase, not a hyphenated word. ' +
              `Return ONLY a JSON array of ${count} strings: ["word1", "..."].`,
          },
          {
            role: 'user',
            content: skip.length ? `Do not choose: ${skip.slice(-100).join(', ')}` : 'Choose any suitable words.',
          },
        ],
      });
      const words = parseWordList(raw, count, skip);
      if (words) return words;
      console.warn(`[deathmode] word list rejected expected=${count} attempt=${attempt + 1}`);
    } catch (err) {
      logFail('word list failed', err);
      if (err instanceof RateLimitError || (err instanceof LlmError && err.kind !== 'parse')) throw err;
    }
  }
  return null;
}

/** One web search. Copies up to six Reverso pairs that appear in the citations. */
export async function searchWordPairs(db: Db, word: string): Promise<SourcedPair[]> {
  const reply = await deathReply(db, {
    maxTokens: 1800,
    web: { maxResults: 8, includeDomains: [REVERSO_HOST] },
    messages: [
      {
        role: 'system',
        content:
          'You copy example sentences from the web search results. Reply with ONLY JSON. ' +
          'Never invent, translate, or complete a sentence. ' +
          'If a sentence or its Turkish translation is not in the results, leave it out. ' +
          `Return at most ${MAX_PAIRS_PER_WORD} pairs.`,
      },
      {
        role: 'user',
        content:
          `Search Reverso Context for the English word "${word}". Query: site:${REVERSO_HOST} english-turkish ${word}. ` +
          'Copy up to 6 English sentences that appear in the results, each with the Turkish translation printed beside it. ' +
          'Each English sentence should be about 6 to 25 words, understandable on its own, and not offensive. ' +
          'JSON: {"word":"...","pairs":[{"english_sentence":"...","turkish_sentence":"...","source_url":"https://context.reverso.net/..."}]}',
      },
    ],
  });
  const pairs = parseReversoPairs(word, reply.text, reply.citations);
  console.warn(`[deathmode] word=${word} citedPairs=${pairs.length}`);
  return pairs;
}

function logFail(reason: string, err?: unknown): void {
  const detail = err instanceof Error ? err.message : '';
  console.warn(`[deathmode] ${reason}${detail ? `: ${detail}` : ''}`);
}
