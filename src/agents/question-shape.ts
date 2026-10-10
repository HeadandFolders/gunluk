import { foldTr } from '../lib/turkish';

/** Diary fillers the phone model and the old starter list kept producing. */
const DIARY = [
  'bugun ne yedin',
  'bu sabah ne yapt',
  'yarin ne yapmak istiyorsun',
  'nerede oturuyorsun',
  'en son ne zaman guldun',
  'bugun seni en cok ne mutlu',
  'bu hafta ne ogrendin',
  'kimi ozluyorsun',
];

const QUESTION_WORD =
  /(?:^|\s)(neyi|neye|neden|neler|ne|nicin|niye|nasil|nerede|nereye|nereden|neresi|kimi|kimin|kime|kimden|kim|hangi|kac|kaca|kaci)(?:\s|\?|$)/;
const QUESTION_PARTICLE = /(?:^|\s)m[iu](?:\s|\?|$)|m[iu][a-z]*\?/;

/** What the day screen is willing to show: one real question, not a diary filler. */
export function isShownQuestion(raw: string): boolean {
  return isJournalQuestion(raw) && !isDiaryChecklist(raw);
}

/**
 * A single open question. Statements, stacked sentences, and lines with no
 * question word are rejected — those are what the phone model was saving.
 */
export function isJournalQuestion(raw: string): boolean {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 24 || text.length > 180) return false;
  if (!text.endsWith('?')) return false;
  if ((text.match(/\?/g) ?? []).length !== 1) return false;
  if (/[.!]/.test(text.slice(0, -1))) return false;
  if (text.split(' ').filter(Boolean).length < 4) return false;
  const folded = foldTr(text);
  return QUESTION_WORD.test(folded) || QUESTION_PARTICLE.test(folded);
}

function isDiaryChecklist(raw: string): boolean {
  const folded = foldTr(raw);
  return DIARY.some((piece) => folded.includes(piece));
}
