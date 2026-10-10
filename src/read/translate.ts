import { isOnline, isUnmetered } from '../agents/wifi';
import type { Db } from '../db/client';
import { effectiveSetting, getDeepApiKey, getSetting, SETTING_KEYS } from '../db/repo/settings';
import { saveGloss } from '../db/repo/vocab';
import { lowerTr } from '../lib/turkish';
import { createLocalProvider } from '../llm/local';
import { createCloudProvider, isGeminiBase } from '../llm/providers';
import { LlmError, type LlmProvider, type LlmRequest } from '../llm/types';
import { lookupGloss } from './gloss';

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
 * English gloss for one Turkish word.
 * The offline dictionary answers first. A miss asks the saved API for one English word.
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
  const gloss = lookupGloss(surface) ?? lookupGloss(word) ?? (await glossFromApi(db, surface));
  memory.set(word, gloss);
  try {
    await saveGloss(db, word, gloss, surface);
  } catch {
    // The gloss is already in memory, so this tap still succeeds.
  }
  return gloss;
}

/** One English word from the saved API key. The phone model is not asked. */
async function glossFromApi(db: Db, surface: string): Promise<string> {
  if (!(await isOnline())) {
    throw new LlmError('Sözlükte yok. Çeviri için bağlantı gerekir.', 'network');
  }
  const cloud = await cloudProvider(db);
  if (!cloud) throw new LlmError('Sözlükte yok. Çeviri için API anahtarı gerekir.', 'config');
  const gemini = isGeminiBase(effectiveSetting(SETTING_KEYS.deepBaseUrl, await getSetting(db, SETTING_KEYS.deepBaseUrl)));
  const response = await cloud.complete({
    messages: [
      {
        role: 'system',
        content:
          'Translate the Turkish word into English. Reply with one English word and nothing else. No article, no punctuation, no explanation.',
      },
      { role: 'user', content: surface.slice(0, 80) },
    ],
    temperature: 0,
    // Gemini spends part of this budget on thinking before the visible word.
    maxTokens: gemini ? 64 : 8,
  });
  const text = cleanWord(response.text);
  if (!text) throw new LlmError('Model boş yanıt döndürdü.', 'protocol');
  return text;
}

/** Word-for-word English for one full Turkish sentence. */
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
  const request: LlmRequest = {
    messages: [
      {
        role: 'user',
        content:
          'Translate every word of the Turkish sentence into English, in the same order. Do not summarize and do not stop early. Output one complete English sentence only. No numbering. No notes. No Turkish.\n\n' +
          sentence,
      },
    ],
    temperature: 0,
    maxTokens: 220,
  };
  let text = '';
  if (await isUnmetered()) {
    const cloud = await cloudProvider(db);
    if (cloud) {
      try {
        const response = await cloud.complete({ ...request, maxTokens: 1024 });
        text = cleanSentence(response.text);
      } catch (err) {
        if (!(err instanceof LlmError)) throw err;
      }
    }
  }
  if (!text) {
    const response = await createLocalProvider().complete(request);
    text = cleanSentence(response.text);
  }
  if (!text) throw new LlmError('Çeviri alınamadı.', 'protocol');
  sentences.set(sentence, text);
  return text;
}

async function cloudProvider(db: Db): Promise<LlmProvider | null> {
  const key = await getDeepApiKey();
  if (!key) return null;
  const [model, baseUrl] = await Promise.all([
    getSetting(db, SETTING_KEYS.deepModel),
    getSetting(db, SETTING_KEYS.deepBaseUrl),
  ]);
  const base = effectiveSetting(SETTING_KEYS.deepBaseUrl, baseUrl);
  if (base.includes('{account_id}')) return null;
  return createCloudProvider({
    apiKey: key,
    model: effectiveSetting(SETTING_KEYS.deepModel, model),
    baseUrl: base,
  });
}

const WORD_FILLER = new Set(['a', 'an', 'the', 'to']);

/** First real English word, after labels, quotes, and articles. */
function cleanWord(raw: string): string {
  let text = raw.trim().split(/\r?\n/)[0] ?? '';
  text = text.replace(/```/g, '').trim();
  text = text.replace(/^(english|translation|meaning|word)\s*:\s*/i, '');
  text = text.replace(/^["'`“”]+|["'`“”]+$/g, '').trim();
  const words = text
    .split(/[^A-Za-z'-]+/)
    .map((part) => part.replace(/^['-]+|['-]+$/g, ''))
    .filter(Boolean);
  const picked = words.find((part) => !WORD_FILLER.has(part.toLowerCase())) ?? words[0] ?? '';
  return picked.toLowerCase();
}

function cleanSentence(raw: string): string {
  const chunks = raw
    .replace(/```/g, ' ')
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (let i = chunks.length - 1; i >= 0; i--) {
    const line = chunks[i].replace(/^\d+[.)]\s*/, '').replace(/^["'`“”]+|["'`“”]+$/g, '').trim();
    if (!isEnglishTranslation(line)) continue;
    return line;
  }
  return '';
}

/** A finished English sentence, not the model's notes, a number, or the Turkish source. */
function isEnglishTranslation(line: string): boolean {
  if (/the user wants|turkish sentence|one-sentence|output only|translate every word/i.test(line)) return false;
  if (/[çğıöşüıİ]/.test(line)) return false;
  if (!/[.!?]$/.test(line)) return false;
  return (line.match(/[A-Za-z]/g) ?? []).length >= 8;
}
