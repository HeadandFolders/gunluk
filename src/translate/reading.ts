import { asc, eq, inArray } from 'drizzle-orm';

import type { Db } from '../db/client';
import { phraseTranslation, pretranslation, pretranslationSentence, pretranslationWord } from '../db/schema';
import { newId } from '../lib/id';
import { lowerTr } from '../lib/turkish';
import { LlmError } from '../llm/types';
import { mlkitTranslate } from './mlkit';
import {
  openRouterChat,
  openRouterSettings,
  paragraphTokenBudget,
  TRANSLATION_SYSTEM_PROMPT,
} from './openrouter';
import { parseTranslation, type GlossWord } from './parse';
import { sentenceKey, splitSentences } from './sentences';
import { sha256 } from './sha256';

export interface StoredWord {
  surface: string;
  meaning: string;
}

export interface StoredSentence {
  translation: string | null;
  words: StoredWord[];
  live: boolean;
}

export interface ReadingPack {
  sentences: Map<string, StoredSentence>;
}

/** Sentences and glosses already stored for this text. No network. */
export async function loadReading(db: Db, text: string): Promise<ReadingPack> {
  const pieces = splitSentences(text);
  const keys = pieces.map((piece) => piece.text);
  if (!keys.length) return { sentences: new Map() };

  const rows = await db
    .select({
      id: pretranslationSentence.id,
      text: pretranslationSentence.text,
      translation: pretranslationSentence.translation,
      status: pretranslation.status,
    })
    .from(pretranslationSentence)
    .innerJoin(pretranslation, eq(pretranslation.hash, pretranslationSentence.paragraphHash))
    .where(inArray(pretranslationSentence.text, keys));

  const phrases = await db
    .select({ phrase: phraseTranslation.phrase, translation: phraseTranslation.translation })
    .from(phraseTranslation)
    .where(inArray(phraseTranslation.phrase, keys));
  const phraseByText = new Map(phrases.map((row) => [row.phrase, row.translation]));

  const sentenceIds = rows.map((row) => row.id);
  const words = sentenceIds.length
    ? await db
        .select({
          sentenceId: pretranslationWord.sentenceId,
          surface: pretranslationWord.surface,
          meaning: pretranslationWord.meaning,
        })
        .from(pretranslationWord)
        .where(inArray(pretranslationWord.sentenceId, sentenceIds))
        .orderBy(asc(pretranslationWord.position))
    : [];

  const wordsBySentence = new Map<string, StoredWord[]>();
  for (const word of words) {
    const list = wordsBySentence.get(word.sentenceId) ?? [];
    list.push({ surface: word.surface, meaning: word.meaning });
    wordsBySentence.set(word.sentenceId, list);
  }

  const sentences = new Map<string, StoredSentence>();
  for (const row of rows) {
    const key = sentenceKey(row.text);
    const cachedPhrase = phraseByText.get(key) ?? null;
    sentences.set(key, {
      translation: row.translation?.trim() || cachedPhrase,
      words: wordsBySentence.get(row.id) ?? [],
      live: row.status === 'live',
    });
  }
  for (const [phrase, translation] of phraseByText) {
    if (sentences.has(phrase)) continue;
    sentences.set(phrase, { translation, words: [], live: false });
  }
  return { sentences };
}

export function storedSentence(pack: ReadingPack, text: string): StoredSentence | null {
  return pack.sentences.get(sentenceKey(text)) ?? null;
}

/** Gloss for the word as it is written in this sentence. */
export function storedGloss(sentence: StoredSentence | null, surface: string): string | null {
  if (!sentence) return null;
  const exact = sentence.words.find((word) => word.surface === surface);
  if (exact) return exact.meaning;
  const folded = letters(surface);
  const loose = sentence.words.find((word) => letters(word.surface) === folded);
  return loose?.meaning ?? null;
}

export function glossLine(sentence: StoredSentence | null, surfaces: string[]): string {
  const meanings = surfaces
    .map((surface) => storedGloss(sentence, surface))
    .filter((meaning): meaning is string => Boolean(meaning));
  return meanings.join(' · ');
}

export async function cachedPhrase(db: Db, phrase: string): Promise<string | null> {
  const key = sentenceKey(phrase);
  const rows = await db
    .select({ translation: phraseTranslation.translation })
    .from(phraseTranslation)
    .where(eq(phraseTranslation.hash, sha256(key)))
    .limit(1);
  return rows[0]?.translation ?? null;
}

/**
 * One live call for a phrase that is not a stored sentence.
 * The caller shows cached glosses or ML Kit before this returns.
 */
export async function translatePhrase(db: Db, phrase: string): Promise<string> {
  const key = sentenceKey(phrase).slice(0, 400);
  if (!key) throw new LlmError('İfade boş.', 'config');
  const known = await cachedPhrase(db, key);
  if (known) return known;

  const { model, apiKey } = openRouterSettings();
  if (!model || !apiKey) throw new LlmError('OpenRouter ayarı yok.', 'config');

  const raw = await openRouterChat({
    messages: [
      {
        role: 'system',
        content:
          'You translate Turkish to English for a language learner. Return only the English translation, with no notes and no quotes.',
      },
      { role: 'user', content: key },
    ],
    maxTokens: Math.min(180, Math.max(24, Math.ceil(key.length / 2))),
  });
  const translation = raw.replace(/```/g, '').split('\n')[0]?.trim() ?? '';
  if (!translation) throw new LlmError('OpenRouter boş yanıt döndürdü.', 'protocol');
  await db
    .insert(phraseTranslation)
    .values({ hash: sha256(key), phrase: key, translation, createdAt: Date.now() })
    .onConflictDoNothing();
  return translation;
}

/** Instant on-device translation for text that was never pretranslated. */
export function deviceTranslate(text: string): Promise<string | null> {
  return mlkitTranslate(text);
}

export function paragraphBudget(paragraph: string): number {
  return paragraphTokenBudget(paragraph, splitSentences(paragraph).length);
}

export { TRANSLATION_SYSTEM_PROMPT, splitSentences };

function letters(value: string): string {
  return lowerTr(value).replace(/[^\p{L}]/gu, '');
}

export type { GlossWord };
