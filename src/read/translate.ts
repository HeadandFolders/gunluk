import type { Db } from '../db/client';
import { getStoredGloss, saveGloss } from '../db/repo/vocab';
import { lowerTr } from '../lib/turkish';
import { resolveProvider } from '../llm';
import { LlmError } from '../llm/types';

const memory = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();
const sentences = new Map<string, string>();
const sentenceInflight = new Map<string, Promise<string>>();

/** Citation form used as the cache key. Matches the local glossary's normalization. */
export function glossKey(raw: string): string {
  const word = lowerTr(raw).replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  return word.split(/['’]/)[0] ?? word;
}

/** Gloss already returned by the model during this session. */
export function cachedGloss(raw: string): string | null {
  return memory.get(glossKey(raw)) ?? null;
}

/**
 * English gloss for one Turkish word from the on-phone model.
 * A short phrase is allowed, because a suffixed form is still one word.
 * The request is not cancelled when the reader re-renders.
 */
export function translateWord(db: Db, raw: string): Promise<string> {
  const word = glossKey(raw);
  if (!word) return Promise.reject(new LlmError('Kelime boş.', 'config'));

  const known = memory.get(word);
  if (known) return Promise.resolve(known);

  const pending = inflight.get(word);
  if (pending) return pending;

  const job = fetchGloss(db, word, raw).finally(() => {
    inflight.delete(word);
  });
  inflight.set(word, job);
  return job;
}

async function fetchGloss(db: Db, word: string, surface: string): Promise<string> {
  const stored = await getStoredGloss(db, word);
  if (stored) {
    memory.set(word, stored);
    return stored;
  }

  const provider = await resolveProvider(db);
  const response = await provider.complete({
    messages: [
      {
        role: 'system',
        content:
          'Translate one Turkish word into English, word for word, including the meaning of any suffix. Reply with only the English gloss: at most four words. No punctuation. No explanation. No Turkish.',
      },
      { role: 'user', content: word },
    ],
    temperature: 0,
    maxTokens: 24,
  });

  const gloss = cleanGloss(response.text);
  if (!gloss) throw new LlmError('Model boş yanıt döndürdü.', 'protocol');

  memory.set(word, gloss);
  try {
    await saveGloss(db, word, gloss, surface);
  } catch {
    // The gloss is already in memory, so this tap still succeeds.
  }
  return gloss;
}

/** Natural English for one Turkish sentence. Separate from the word-for-word gloss. */
export function translateSentence(db: Db, raw: string): Promise<string> {
  const sentence = raw.trim().replace(/\s+/g, ' ').slice(0, 400);
  if (!sentence) return Promise.reject(new LlmError('Cümle boş.', 'config'));

  const known = sentences.get(sentence);
  if (known) return Promise.resolve(known);

  const pending = sentenceInflight.get(sentence);
  if (pending) return pending;

  const job = fetchSentence(db, sentence).finally(() => {
    sentenceInflight.delete(sentence);
  });
  sentenceInflight.set(sentence, job);
  return job;
}

export function cachedSentence(raw: string): string | null {
  const sentence = raw.trim().replace(/\s+/g, ' ').slice(0, 400);
  return sentences.get(sentence) ?? null;
}

async function fetchSentence(db: Db, sentence: string): Promise<string> {
  const provider = await resolveProvider(db);
  const response = await provider.complete({
    messages: [
      {
        role: 'system',
        content:
          'Translate the Turkish sentence into natural English. Reply with only the English sentence. No Turkish. No explanation.',
      },
      { role: 'user', content: sentence },
    ],
    temperature: 0,
    maxTokens: 80,
  });
  const text = cleanSentence(response.text);
  if (!text) throw new LlmError('Model boş yanıt döndürdü.', 'protocol');
  sentences.set(sentence, text);
  return text;
}

function cleanSentence(raw: string): string {
  let text = raw.trim().split(/\r?\n/)[0] ?? '';
  text = text.replace(/^```(?:\w+)?/, '').replace(/```$/, '').trim();
  text = text.replace(/^(english|translation)\s*:\s*/i, '');
  text = text.replace(/^["'`“”]+|["'`“”]+$/g, '').trim();
  if (text.length > 280) text = `${text.slice(0, 277).trim()}…`;
  return text;
}

/** Keep the first short English phrase when a small model adds extra prose. */
function cleanGloss(raw: string): string {
  let text = raw.trim().split(/\r?\n/)[0] ?? '';
  text = text.replace(/^```(?:\w+)?/, '').replace(/```$/, '').trim();
  text = text.replace(/^(english|translation|gloss|meaning)\s*:\s*/i, '');
  text = text.replace(/^["'`“”«»]+|["'`“”«»]+$/g, '');
  text = (text.split(/[|/]/)[0] ?? text).replace(/[.!?;:]+$/g, '').replace(/\s+/g, ' ').trim();
  if (text.length > 40) {
    const clipped = text.slice(0, 40).replace(/\s+\S*$/, '').trim();
    text = clipped || text.slice(0, 40).trim();
  }
  return text;
}
