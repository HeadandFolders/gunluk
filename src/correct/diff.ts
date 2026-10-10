import { foldTr, lowerTr } from '../lib/turkish';
import type { LocatedItem } from './align';
import type { CorrectionCategory } from './taxonomy';

interface Token {
  text: string;
  start: number;
  end: number;
}

/** Words and punctuation with their offsets, so a diff can point back at the entry. */
function tokenize(text: string, offset = 0): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}'’]+|[^\s\p{L}\p{N}]/gu)) {
    if (match.index === undefined) continue;
    tokens.push({
      text: match[0],
      start: offset + match.index,
      end: offset + match.index + match[0].length,
    });
  }
  return tokens;
}

/** Same word for diffing purposes. Diacritics matter; capitalisation does not. */
function same(a: string, b: string): boolean {
  return lowerTr(a) === lowerTr(b);
}

/**
 * Longest common subsequence over words.
 *
 * Sentences here are short, so the quadratic table is cheaper than being clever,
 * and working on whole words keeps the reported spans at the granularity a
 * learner can act on.
 */
function lcsPairs(a: Token[], b: string[]): [number, number][] {
  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = same(a[i].text, b[j])
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(a[i].text, b[j])) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

const VOWELS = new Set(['a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü']);
const SOFTENS: Record<string, string> = { p: 'b', ç: 'c', t: 'd', k: 'ğ' };

const CASE_TAILS = /^(y?[ıiuü]|y?[ae]|d[ae]|t[ae]|d[ae]n|t[ae]n|n[ıiuü]n|n[ae])$/;
const POSSESSIVE_TAILS = /^([ıiuü]?m|[ıiuü]?n|s?[ıiuü]|[ıiuü]m[ıiuü]z|[ıiuü]n[ıiuü]z|ler[ıi]|lar[ıi])$/;
const TENSE_TAILS = /(d[ıiuü]|t[ıiuü]|m[ıiuü]ş|[ıiuü]yor|yor|[ae]c[ae][kğ]|[ıiuü]r|[ae]r|m[ae]l[ıi])/;
const PLURAL_TAILS = /^(lar|ler)$/;
const PLURAL_IN_TAIL = /(lar|ler)/;
const POSTPOSITIONS = new Set(['ile', 'için', 'göre', 'kadar', 'gibi', 'sonra', 'önce']);

function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = prev[j];
      prev[j] = next;
    }
  }
  return prev[b.length];
}

/**
 * Names the mistake behind a single-word change.
 *
 * The rewrite tells us what the right form is but not why, and a learner needs
 * the why. Comparing the two forms recovers it: a shared stem with a different
 * ending is a suffix problem, and which suffix it is narrows it further.
 */
function classifyWord(from: string, to: string): { category: CorrectionCategory; why: string } {
  const a = lowerTr(from);
  const b = lowerTr(to);

  // Same word, Turkish letters dropped. Checked first: "aksam" and "akşam"
  // share a prefix, but this is a keyboard problem and not a suffix one.
  if (foldTr(a) === foldTr(b)) {
    return { category: 'spelling', why: `Türkçe harflerle “${to}” yazılır.` };
  }

  const shared = commonPrefix(a, b);
  const tailA = a.slice(shared);
  const tailB = b.slice(shared);

  if (shared >= 2 && (tailA || tailB)) {
    // The stem's final consonant should soften before a vowel suffix. The two
    // forms first differ exactly at that consonant.
    const boundary = a[shared];
    if (boundary && SOFTENS[boundary] === b[shared] && VOWELS.has(b[shared + 1] ?? '')) {
      return {
        category: 'consonant_mutation',
        why: `Ünlüyle başlayan ekten önce “${boundary}” yumuşar: ${to}.`,
      };
    }

    // A counted noun stays singular in Turkish: "iki kedi", not "iki kediler".
    if (PLURAL_IN_TAIL.test(tailA) && !PLURAL_IN_TAIL.test(tailB)) {
      return {
        category: 'agglutination_order',
        why: `Sayı ya da “tane” varken çoğul eki düşer: ${to}.`,
      };
    }

    // Same consonant skeleton, different vowels: harmony.
    const skeletonA = tailA.replace(/[aeıioöuü]/g, '');
    const skeletonB = tailB.replace(/[aeıioöuü]/g, '');
    if (skeletonA === skeletonB && tailA !== tailB) {
      return {
        category: 'vowel_harmony',
        why: `Ekin ünlüsü köke uymuyor: ${to}.`,
      };
    }

    if (PLURAL_TAILS.test(tailB)) {
      return { category: 'vowel_harmony', why: `Çoğul eki “-${tailB}” olur: ${to}.` };
    }
    if (CASE_TAILS.test(tailB)) {
      return { category: 'case_suffix', why: `Hâl eki “-${tailB}” olmalı: ${to}.` };
    }
    if (POSSESSIVE_TAILS.test(tailB)) {
      return { category: 'possessive', why: `İyelik eki “-${tailB}” olmalı: ${to}.` };
    }
    if (TENSE_TAILS.test(tailB) || TENSE_TAILS.test(tailA)) {
      return { category: 'tense_aspect', why: `Zaman eki burada “${to}” olur.` };
    }
    return { category: 'agglutination_order', why: `Ekler bu sırada gelir: ${to}.` };
  }

  // No shared stem: either a typo or the wrong word entirely.
  if (editDistance(a, b) <= 2 && Math.abs(a.length - b.length) <= 2) {
    return { category: 'spelling', why: `Doğru yazım “${to}”.` };
  }
  return {
    category: 'vocab_choice',
    why: `Burada “${from}” yerine “${to}” kullanılır.`,
  };
}

function classifyRun(from: string, to: string): { category: CorrectionCategory; why: string } {
  const fromWords = from.split(/\s+/).filter(Boolean);
  const toWords = to.split(/\s+/).filter(Boolean);

  if (fromWords.length === 1 && toWords.length === 1) {
    return classifyWord(fromWords[0], toWords[0]);
  }

  // Same words, different order.
  const key = (words: string[]) => words.map(lowerTr).sort().join(' ');
  if (fromWords.length === toWords.length && key(fromWords) === key(toWords)) {
    return { category: 'word_order', why: `Türkçede sıra şöyle olur: ${to}.` };
  }

  // A standalone postposition folded into a suffix, or the wrong one chosen.
  if (fromWords.some((w) => POSTPOSITIONS.has(lowerTr(w)))) {
    return { category: 'postposition', why: `Burada ek hâlinde kullanılır: ${to}.` };
  }

  if (!toWords.length) {
    return { category: 'naturalness', why: 'Bu kısım fazla; atılması daha doğal.' };
  }
  return { category: 'naturalness', why: `Daha doğal söylenişi: ${to}.` };
}

/** Case-only or punctuation-only noise that is not worth showing as a correction. */
function trivial(from: string, to: string): boolean {
  if (from === to) return true;
  if (lowerTr(from) === lowerTr(to)) return true;
  const strip = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');
  return strip(from) === strip(to) && strip(from).length > 0;
}

/**
 * Turns "here is the sentence written correctly" into located corrections.
 *
 * Asking a small model to rewrite and diffing the result is far more reliable
 * than asking it to report its own findings: rewriting is the task these models
 * are actually good at, and the spans come from the comparison rather than from
 * the model's memory of what it read, so they cannot be invented.
 */
export function diffToItems(
  original: string,
  rewrite: string,
  offset = 0,
): LocatedItem[] {
  const from = tokenize(original, offset);
  const to = tokenize(rewrite).map((t) => t.text);
  if (!from.length || !to.length) return [];

  // A rewrite that shares almost nothing is the model answering a different
  // question — explaining itself, or translating. Reporting it as corrections
  // would rewrite the learner's entry wholesale.
  const pairs = lcsPairs(from, to);
  if (pairs.length < Math.min(from.length, to.length) * 0.4) return [];

  const items: LocatedItem[] = [];
  let i = 0;
  let j = 0;

  const flush = (endI: number, endJ: number) => {
    const fromRun = from.slice(i, endI);
    const toRun = to.slice(j, endJ);
    if (!fromRun.length && !toRun.length) return;

    const toText = toRun.join(' ').replace(/\s+([^\s\p{L}\p{N}])/gu, '$1');

    // Nothing to anchor an insertion to; attach it to the word that follows.
    if (!fromRun.length) {
      const anchor = from[endI];
      if (!anchor) return;
      const punctuationOnly = !/[\p{L}\p{N}]/u.test(toText);
      items.push({
        spanStart: anchor.start,
        spanEnd: anchor.end,
        original: anchor.text,
        replacement: `${toText} ${anchor.text}`,
        category: 'naturalness',
        severity: punctuationOnly ? 'style' : 'error',
        explanation: `Araya “${toText}” girmeli.`,
      });
      return;
    }

    const toRunWords = to.slice(j, endJ);

    // Equal numbers of words on both sides means each one maps to its
    // counterpart, so report them separately — three misspelled words are three
    // lessons, not one unreadable blob.
    if (fromRun.length > 1 && fromRun.length === toRunWords.length) {
      for (let k = 0; k < fromRun.length; k++) {
        push(fromRun[k].start, fromRun[k].end, fromRun[k].text, toRunWords[k]);
      }
      return;
    }

    const fromText = original.slice(fromRun[0].start - offset, fromRun.at(-1)!.end - offset);
    push(fromRun[0].start, fromRun.at(-1)!.end, fromText, toText);
  };

  const push = (spanStart: number, spanEnd: number, fromText: string, toText: string) => {
    if (trivial(fromText, toText)) return;
    const { category, why } = classifyRun(fromText, toText);
    items.push({
      spanStart,
      spanEnd,
      original: fromText,
      replacement: toText,
      category,
      severity: category === 'naturalness' || category === 'vocab_choice' ? 'awkward' : 'error',
      explanation: why,
    });
  };

  for (const [pi, pj] of pairs) {
    if (pi > i || pj > j) flush(pi, pj);
    i = pi + 1;
    j = pj + 1;
  }
  flush(from.length, to.length);

  return items;
}

export interface Sentence {
  text: string;
  start: number;
}

/** Sentences with their offsets in the entry. Newlines end a sentence too. */
export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const re = /[^.!?…\n]+[.!?…]*\n*/gu;
  for (const match of text.matchAll(re)) {
    if (match.index === undefined) continue;
    const raw = match[0];
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (body.length < 2 || !/\p{L}/u.test(body)) continue;
    out.push({ text: body, start: match.index + lead });
  }
  return out;
}
