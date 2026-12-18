import type { Db } from '../db/client';
import { listGameWordRows, seedGameWords } from '../db/repo/game-words';
import type { GameCandidate, GameLang, GameWord, GuessDirection } from './types';
import { validateNoun } from './validate';

/**
 * Playable nouns come from the `game_words` table.
 * The bundled seed is inserted on load. An optional Wi-Fi pass can add more.
 * prompt_lang is always the language of prompt_text. answer_lang is the language
 * of answer_text. Neither is inferred from column order.
 */

/** Plain English: a–z words only. Turkish letters fail this on purpose. */
const ENGLISH_PROMPT = /^[a-z]+(?:[ '\-][a-z]+)*$/;
/** Turkish answers: a–z plus ç ğ ı ö ş ü. */
const TURKISH_ANSWER = /^[a-zçğıöşü]+(?:[ '\-][a-zçğıöşü]+)*$/;

export function looksLikeEnglish(text: string): boolean {
  const folded = text.trim().toLocaleLowerCase('en-US');
  return folded.length > 0 && ENGLISH_PROMPT.test(folded);
}

export function looksLikeTurkish(text: string): boolean {
  const folded = text.trim().toLocaleLowerCase('tr-TR');
  return folded.length > 0 && TURKISH_ANSWER.test(folded);
}

/** Turkish locale normalize for answer checks. */
export function normalizeTr(input: string): string {
  return input.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
}

/** Letters of an answer. Turkish uses tr-TR; English uses plain lowercase. */
export function answerLetters(input: string, lang: GameLang): string {
  if (lang === 'en') return input.trim().toLowerCase().replace(/[^a-z]/g, '');
  return normalizeTr(input).replace(/[^a-zçğıöşü]/g, '');
}

/** Letters only (no spaces) — used for dash count and typed length. */
export function lettersOnly(input: string): string {
  return answerLetters(input, 'tr');
}

export function letterLen(input: string): number {
  return lettersOnly(input).length;
}

function logSkip(candidate: GameCandidate, reason: string): void {
  console.warn(
    `[guess] skip ${reason}: prompt(${candidate.prompt_lang})="${candidate.prompt_text}" answer(${candidate.answer_lang})="${candidate.answer_text}"`,
  );
}

/**
 * En → Tr only. Languages are read from the fields, not from argument order.
 * A Turkish headword labeled as the prompt, or an English word labeled as the
 * answer, is rejected.
 */
export function acceptCandidate(candidate: GameCandidate): GameWord | null {
  if (candidate.prompt_lang !== 'en' || candidate.answer_lang !== 'tr') {
    logSkip(candidate, 'wrong language pair');
    return null;
  }
  const prompt = candidate.prompt_text.trim();
  const answer = candidate.answer_text.trim();
  if (!looksLikeEnglish(prompt)) {
    logSkip(candidate, 'prompt is not English');
    return null;
  }
  if (!looksLikeTurkish(answer)) {
    logSkip(candidate, 'answer is not Turkish');
    return null;
  }
  if (prompt.split(/\s+/).length > 4) {
    logSkip(candidate, 'prompt too long');
    return null;
  }
  if (letterLen(answer) < 2 || letterLen(answer) > 14) {
    logSkip(candidate, 'answer length');
    return null;
  }

  const answers = sameLengthAnswers(answer, candidate.alt_answers ?? []);
  if (!answers.length) {
    logSkip(candidate, 'no same-length answer');
    return null;
  }

  return {
    id: prompt.toLowerCase(),
    prompt_text: prompt,
    prompt_lang: 'en',
    answer_text: answers,
    answer_lang: 'tr',
  };
}

function sameLengthAnswers(primary: string, alts: string[]): string[] {
  const n = letterLen(primary);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [primary, ...alts]) {
    const cleaned = raw.trim();
    if (!looksLikeTurkish(cleaned) || letterLen(cleaned) !== n) continue;
    const key = lettersOnly(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export async function loadGameWords(db: Db): Promise<GameWord[]> {
  await seedGameWords(db);
  const rows = await listGameWordRows(db);
  const words: GameWord[] = [];
  for (const row of rows) {
    const card = rowToCard(row);
    if (card) words.push(card);
  }
  return words;
}

function rowToCard(row: {
  id: string;
  english: string;
  turkishPrimary: string;
  turkishAlternates: string;
  pos: string;
}): GameWord | null {
  let alternates: string[] = [];
  try {
    const parsed = JSON.parse(row.turkishAlternates) as unknown;
    if (Array.isArray(parsed)) {
      alternates = parsed.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    alternates = [];
  }
  const checked = validateNoun({
    english: row.english,
    turkish: row.turkishPrimary,
    alternates,
    pos: row.pos,
  });
  if (!checked.ok) {
    console.warn(`[guess] skip stored noun ${checked.reason}: id="${row.id}"`);
    return null;
  }
  const primaryLen = answerLetters(checked.noun.turkish, 'tr').length;
  const answers = [checked.noun.turkish];
  for (const alt of checked.noun.alternates) {
    if (answerLetters(alt, 'tr').length !== primaryLen) continue;
    if (!answers.includes(alt)) answers.push(alt);
  }
  return {
    id: row.id,
    prompt_text: checked.noun.english,
    prompt_lang: 'en',
    answer_text: answers,
    answer_lang: 'tr',
  };
}

/**
 * En → Tr cards stay as loaded. Tr → En swaps the labeled fields:
 * each Turkish answer becomes the prompt, and the English prompt becomes the answer.
 */
export function cardsForDirection(words: GameWord[], direction: GuessDirection): GameWord[] {
  if (direction === 'en-tr') return words;
  const flipped: GameWord[] = [];
  for (const word of words) {
    if (word.prompt_lang !== 'en' || word.answer_lang !== 'tr') continue;
    const turkish = word.answer_text[0];
    if (!turkish) continue;
    flipped.push({
      id: word.id,
      prompt_text: turkish,
      prompt_lang: 'tr',
      answer_text: [word.prompt_text],
      answer_lang: 'en',
    });
  }
  return flipped;
}

function promptKey(word: GameWord): string {
  return word.prompt_lang === 'tr' ? normalizeTr(word.prompt_text) : word.prompt_text.toLowerCase();
}

export type PickHistory = {
  /** Word ids already shown in this run. */
  runUsed?: ReadonlySet<string>;
  /** Word ids shown in the previous 4 runs. */
  recent?: ReadonlySet<string>;
};

/**
 * Pick the next word. A word is not repeated in the same run, and words from
 * the previous 4 runs are skipped. If that leaves nothing to show, the older
 * window is dropped and a warning is logged.
 */
export function pickNext(
  pool: GameWord[],
  previousPrompt: string | null,
  direction: GuessDirection = 'en-tr',
  history: PickHistory = {},
): GameWord {
  if (!pool.length) throw new Error('guess word pool is empty');
  const runUsed = history.runUsed ?? new Set<string>();
  const recent = history.recent ?? new Set<string>();
  const unused = pool.filter((word) => !runUsed.has(word.id));
  let source = unused.filter((word) => !recent.has(word.id));
  if (!source.length) {
    console.warn('[guess] pool too small; relaxing the 5-run exclusion');
    source = unused.length ? unused : pool;
    if (!unused.length) {
      console.warn('[guess] pool too small; allowing a word already used in this run');
    }
  }
  if (source.length === 1) return source[0];
  const previous = previousPrompt
    ? direction === 'tr-en'
      ? normalizeTr(previousPrompt)
      : previousPrompt.toLowerCase()
    : null;
  let choice = source[Math.floor(Math.random() * source.length)];
  let guard = 0;
  while (previous && promptKey(choice) === previous && guard < 12) {
    choice = source[Math.floor(Math.random() * source.length)];
    guard++;
  }
  return choice;
}

export function isCorrectGuess(typed: string, answers: string[], lang: GameLang): boolean {
  const guess = answerLetters(typed, lang);
  if (!guess) return false;
  return answers.some((answer) => answerLetters(answer, lang) === guess);
}
