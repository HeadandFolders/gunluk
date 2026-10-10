import { foldTr, lowerTr } from '../lib/turkish';
import { LEXICON, NATIVE_NOUNS, SOFT_STEMS } from '../read/lexicon';
import type { LocatedItem } from './align';

const FRONT = new Set(['e', 'i', 'ö', 'ü']);
const VOICELESS = new Set(['ç', 'f', 'h', 'k', 'p', 's', 'ş', 't']);
const VOWELS = new Set(['a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü']);

const NOUNS = new Set<string>(NATIVE_NOUNS);

const FIXED: Record<string, { replacement: string; explanation: string }> = {
  birşey: { replacement: 'bir şey', explanation: '“Bir şey” ayrı yazılır.' },
  herşey: { replacement: 'her şey', explanation: '“Her şey” ayrı yazılır.' },
  hiçbirşey: { replacement: 'hiçbir şey', explanation: '“Hiçbir şey” ayrı yazılır.' },
  herkez: { replacement: 'herkes', explanation: 'Doğru yazım “herkes”.' },
  yanlız: { replacement: 'yalnız', explanation: 'Doğru yazım “yalnız”.' },
};

const PERSON = ['sunuz', 'sünüz', 'siniz', 'sun', 'sün', 'sin', 'lar', 'ler', 'ım', 'im', 'um', 'üm'];

function lastVowel(word: string): string | null {
  for (let i = word.length - 1; i >= 0; i--) {
    const ch = word[i];
    if (ch && VOWELS.has(ch)) return ch;
  }
  return null;
}

function yorVowel(stem: string): string {
  const v = lastVowel(stem);
  if (v === 'e' || v === 'i') return 'i';
  if (v === 'o' || v === 'u') return 'u';
  if (v === 'ö' || v === 'ü') return 'ü';
  return 'ı';
}

function plural(stem: string): 'lar' | 'ler' {
  return FRONT.has(lastVowel(stem) ?? 'a') ? 'ler' : 'lar';
}

function locative(stem: string): string {
  const front = FRONT.has(lastVowel(stem) ?? 'a');
  const voiceless = VOICELESS.has(stem.at(-1) ?? '');
  if (voiceless) return front ? 'te' : 'ta';
  return front ? 'de' : 'da';
}

function push(
  items: LocatedItem[],
  start: number,
  original: string,
  replacement: string,
  category: LocatedItem['category'],
  explanation: string,
) {
  const end = start + original.length;
  if (items.some((prev) => start < prev.spanEnd && end > prev.spanStart)) return;
  items.push({
    spanStart: start,
    spanEnd: end,
    original,
    replacement,
    category,
    severity: 'error',
    explanation,
  });
}

function checkWord(surface: string, index: number, items: LocatedItem[]) {
  const word = lowerTr(surface);
  if (word.length < 2 || !/^\p{L}+$/u.test(word)) return;
  if (LEXICON.has(word)) return;

  const fixed = FIXED[word];
  if (fixed) {
    push(items, index, surface, matchCase(surface, fixed.replacement), 'spelling', fixed.explanation);
    return;
  }

  const folded = uniqueFold(foldTr(word));
  if (folded && folded !== word) {
    push(
      items,
      index,
      surface,
      matchCase(surface, folded),
      'spelling',
      `“${folded}” diye yazılır.`,
    );
    return;
  }

  const { core, tail } = stripPerson(word);
  const yor = /^([\p{L}]+?)([ıiuü])yor$/u.exec(core);
  if (yor) {
    const stem = yor[1];
    const expected = yorVowel(stem);
    if (yor[2] !== expected && stem.length >= 2) {
      const replacement = stem + expected + 'yor' + tail;
      push(
        items,
        index,
        surface,
        matchCase(surface, replacement),
        'vowel_harmony',
        `“-yor” ekinden önceki ünlü “${expected}” olmalı: ${replacement}.`,
      );
      return;
    }
  }

  const pluralMatch = /^([\p{L}]+?)(lar|ler)$/u.exec(word);
  if (pluralMatch && NOUNS.has(pluralMatch[1])) {
    const expected = plural(pluralMatch[1]);
    if (pluralMatch[2] !== expected) {
      const replacement = pluralMatch[1] + expected;
      push(
        items,
        index,
        surface,
        matchCase(surface, replacement),
        'vowel_harmony',
        `Çoğul eki ünlü uyumuna göre “-${expected}” olur: ${replacement}.`,
      );
      return;
    }
  }

  const locMatch = /^([\p{L}]+?)(da|de|ta|te)$/u.exec(word);
  if (locMatch && NOUNS.has(locMatch[1])) {
    const expected = locative(locMatch[1]);
    if (locMatch[2] !== expected) {
      const replacement = locMatch[1] + expected;
      push(
        items,
        index,
        surface,
        matchCase(surface, replacement),
        'case_suffix',
        `Bulunma eki “-${expected}” olur: ${replacement}.`,
      );
      return;
    }
  }

  for (const [stem, soft] of Object.entries(SOFT_STEMS)) {
    if (!word.startsWith(stem) || word.length === stem.length) continue;
    const rest = word.slice(stem.length);
    if (!VOWELS.has(rest[0] ?? '')) continue;
    const replacement = soft + rest;
    if (replacement === word) continue;
    push(
      items,
      index,
      surface,
      matchCase(surface, replacement),
      'consonant_mutation',
      `Ünlü ekinden önce son ünsüz yumuşar: ${stem} → ${replacement}.`,
    );
    return;
  }
}

function uniqueFold(folded: string): string | null {
  const keys = [...LEXICON.keys(), ...NATIVE_NOUNS, ...Object.keys(SOFT_STEMS)];
  let found: string | null = null;
  for (const key of keys) {
    if (foldTr(key) !== folded) continue;
    if (found && found !== key) return null;
    found = key;
  }
  return found;
}

function stripPerson(word: string): { core: string; tail: string } {
  for (const tail of PERSON) {
    if (word.endsWith(tail) && word.length - tail.length >= 4 && word.includes('yor')) {
      return { core: word.slice(0, -tail.length), tail };
    }
  }
  return { core: word, tail: '' };
}

function matchCase(source: string, replacement: string): string {
  if (source === source.toLocaleUpperCase('tr')) return replacement.toLocaleUpperCase('tr');
  const first = source[0];
  if (first && first === first.toLocaleUpperCase('tr') && first !== first.toLocaleLowerCase('tr')) {
    return replacement[0]!.toLocaleUpperCase('tr') + replacement.slice(1);
  }
  return replacement;
}

/** On-device spelling and suffix checks. Never touches the network. */
export function correctLocally(text: string): LocatedItem[] {
  const items: LocatedItem[] = [];
  for (const match of text.matchAll(/\p{L}+/gu)) {
    if (match.index === undefined) continue;
    checkWord(match[0], match.index, items);
  }
  return items;
}

export function applyAll(text: string, items: LocatedItem[]): string {
  let out = '';
  let at = 0;
  for (const item of items) {
    out += text.slice(at, item.spanStart);
    out += item.replacement;
    at = item.spanEnd;
  }
  return out + text.slice(at);
}
