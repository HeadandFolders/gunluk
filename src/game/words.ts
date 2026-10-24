import type { Db } from '../db/client';
import { vocabItem } from '../db/schema';
import { LESSON_BANK } from '../vocab/bank';
import type { GameWord } from './types';

/** Common starter pack so the game works before any vocab is saved. */
const FALLBACK: GameWord[] = [
  { en: 'book', tr: ['kitap'] },
  { en: 'water', tr: ['su'] },
  { en: 'house', tr: ['ev'] },
  { en: 'school', tr: ['okul'] },
  { en: 'friend', tr: ['arkadaş'] },
  { en: 'food', tr: ['yemek'] },
  { en: 'city', tr: ['şehir'] },
  { en: 'night', tr: ['gece'] },
  { en: 'day', tr: ['gün'] },
  { en: 'child', tr: ['çocuk'] },
  { en: 'mother', tr: ['anne', 'ana'] },
  { en: 'father', tr: ['baba'] },
  { en: 'time', tr: ['zaman', 'süre'] },
  { en: 'work', tr: ['iş'] },
  { en: 'road', tr: ['yol'] },
  { en: 'door', tr: ['kapı'] },
  { en: 'window', tr: ['pencere'] },
  { en: 'table', tr: ['masa'] },
  { en: 'chair', tr: ['sandalye'] },
  { en: 'cat', tr: ['kedi'] },
  { en: 'dog', tr: ['köpek'] },
  { en: 'bird', tr: ['kuş'] },
  { en: 'tree', tr: ['ağaç'] },
  { en: 'sea', tr: ['deniz'] },
  { en: 'sun', tr: ['güneş'] },
  { en: 'moon', tr: ['ay'] },
  { en: 'star', tr: ['yıldız'] },
  { en: 'rain', tr: ['yağmur'] },
  { en: 'snow', tr: ['kar'] },
  { en: 'fire', tr: ['ateş'] },
  { en: 'love', tr: ['aşk', 'sevgi'] },
  { en: 'happy', tr: ['mutlu'] },
  { en: 'sad', tr: ['üzgün'] },
  { en: 'big', tr: ['büyük'] },
  { en: 'small', tr: ['küçük'] },
  { en: 'new', tr: ['yeni'] },
  { en: 'old', tr: ['eski'] },
  { en: 'good', tr: ['iyi'] },
  { en: 'bad', tr: ['kötü'] },
  { en: 'fast', tr: ['hızlı'] },
  { en: 'slow', tr: ['yavaş'] },
  { en: 'hot', tr: ['sıcak'] },
  { en: 'cold', tr: ['soğuk'] },
  { en: 'yes', tr: ['evet'] },
  { en: 'no', tr: ['hayır'] },
  { en: 'please', tr: ['lütfen'] },
  { en: 'thanks', tr: ['teşekkürler', 'sağol'] },
  { en: 'hello', tr: ['merhaba'] },
  { en: 'goodbye', tr: ['hoşça kal', 'güle güle'] },
];

/** Turkish locale normalize for answer checks. */
export function normalizeTr(input: string): string {
  return input.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
}

/** Letters only (no spaces) — used for dash count and typed length. */
export function lettersOnly(input: string): string {
  return normalizeTr(input).replace(/\s+/g, '');
}

export function letterLen(input: string): number {
  return lettersOnly(input).length;
}

/**
 * Keep answers that share the primary's letter count so the dash row stays
 * honest when several translations are accepted.
 */
function sameLengthAnswers(primary: string, alts: string[]): string[] {
  const n = letterLen(primary);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [primary, ...alts]) {
    const cleaned = raw.trim();
    if (!cleaned || letterLen(cleaned) !== n) continue;
    const key = lettersOnly(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function pushWord(map: Map<string, GameWord>, en: string, tr: string, alts: string[] = []) {
  const english = en.trim();
  const turkish = tr.trim();
  if (!english || !turkish) return;
  if (letterLen(turkish) < 2 || letterLen(turkish) > 14) return;
  // Skip long English definitions — prompts should be short.
  if (english.split(/\s+/).length > 4) return;

  const answers = sameLengthAnswers(turkish, alts);
  if (!answers.length) return;

  const key = normalizeTr(english);
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { en: english, tr: answers });
    return;
  }
  const merged = sameLengthAnswers(existing.tr[0], [...existing.tr, ...answers]);
  map.set(key, { en: existing.en, tr: merged });
}

/** Short English label from a long lesson gloss ("to make do with…" → first clause). */
function shortEn(meaning: string, word: string): string | null {
  const first = meaning.split(/[.;—(]/)[0]?.trim() ?? '';
  if (!first) return null;
  // Prefer a short verb/noun phrase under ~4 words when possible.
  const words = first.split(/\s+/);
  if (words.length <= 4) return first;
  // Fall back to the Turkish word itself as the prompt is unusable — skip.
  void word;
  return null;
}

export async function loadGameWords(db: Db): Promise<GameWord[]> {
  const map = new Map<string, GameWord>();

  try {
    const rows = await db
      .select({
        lemma: vocabItem.lemma,
        surface: vocabItem.surfaceForm,
        gloss: vocabItem.gloss,
      })
      .from(vocabItem);
    for (const row of rows) {
      const gloss = row.gloss?.trim();
      const tr = (row.surface ?? row.lemma)?.trim();
      if (!gloss || !tr) continue;
      // Gloss is English for a Turkish lemma in this app.
      pushWord(map, gloss, tr, [row.lemma]);
    }
  } catch {
    // Empty vocab table is fine — fall through to bank/fallback.
  }

  for (const lesson of LESSON_BANK) {
    const en = shortEn(lesson.englishMeaning, lesson.word);
    if (en) pushWord(map, en, lesson.word);
  }

  for (const word of FALLBACK) {
    pushWord(map, word.en, word.tr[0], word.tr.slice(1));
  }

  return [...map.values()].filter((w) => w.tr[0] && letterLen(w.tr[0]) >= 2);
}

/** Pick the next word, never repeating the previous English prompt. */
export function pickNext(pool: GameWord[], previousEn: string | null): GameWord {
  if (!pool.length) return FALLBACK[0];
  if (pool.length === 1) return pool[0];
  let choice = pool[Math.floor(Math.random() * pool.length)];
  let guard = 0;
  while (previousEn && normalizeTr(choice.en) === normalizeTr(previousEn) && guard < 12) {
    choice = pool[Math.floor(Math.random() * pool.length)];
    guard++;
  }
  return choice;
}

export function isCorrectGuess(typed: string, answers: string[]): boolean {
  const guess = lettersOnly(typed);
  if (!guess) return false;
  return answers.some((a) => lettersOnly(a) === guess);
}
