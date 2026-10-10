import { lowerTr } from '../lib/turkish';
import { lookupReadingDict } from './dict';
import { LEXICON } from './lexicon';

const SUFFIXES = [
  'larımız',
  'lerimiz',
  'larınız',
  'leriniz',
  'larından',
  'lerinden',
  'larında',
  'lerinde',
  'larına',
  'lerine',
  'larını',
  'lerini',
  'ların',
  'lerin',
  'ları',
  'leri',
  'ndan',
  'nden',
  'ntan',
  'nten',
  'dan',
  'den',
  'tan',
  'ten',
  'nın',
  'nin',
  'nun',
  'nün',
  'dım',
  'dim',
  'dum',
  'düm',
  'tım',
  'tim',
  'tum',
  'tüm',
  'dı',
  'di',
  'du',
  'dü',
  'tı',
  'ti',
  'tu',
  'tü',
  'mış',
  'miş',
  'muş',
  'müş',
  'ıyor',
  'iyor',
  'uyor',
  'üyor',
  'yor',
  'lar',
  'ler',
  'dır',
  'dir',
  'dur',
  'dür',
  'tır',
  'tir',
  'tur',
  'tür',
  'ımız',
  'imiz',
  'umuz',
  'ümüz',
  'ınız',
  'iniz',
  'unuz',
  'ünüz',
  'da',
  'de',
  'ta',
  'te',
  'ya',
  'ye',
  'yı',
  'yi',
  'yu',
  'yü',
  'ım',
  'im',
  'um',
  'üm',
  'ın',
  'in',
  'un',
  'ün',
  'ı',
  'i',
  'u',
  'ü',
  'a',
  'e',
  'm',
];

const VOWEL_RESTORE: Record<string, string> = { b: 'p', c: 'ç', d: 't', ğ: 'k', g: 'k' };

function meaning(form: string): string | null {
  return lookupReadingDict(form) ?? LEXICON.get(form) ?? null;
}

function lookupStem(form: string): string | null {
  const direct = meaning(form);
  if (direct) return direct;

  for (const suffix of SUFFIXES) {
    if (!form.endsWith(suffix) || form.length - suffix.length < 2) continue;
    const stem = form.slice(0, -suffix.length);
    const hit = meaning(stem);
    if (hit) return hit;

    const last = stem.at(-1);
    const restored = last ? VOWEL_RESTORE[last] : undefined;
    if (restored) {
      const hard = stem.slice(0, -1) + restored;
      const softened = meaning(hard);
      if (softened) return softened;
    }
  }

  return null;
}

/** English gloss for a Turkish surface form, or null when the local list has no entry. */
export function lookupGloss(raw: string): string | null {
  const word = lowerTr(raw).replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  if (word.length < 2) return null;

  const head = word.split(/['’]/)[0] ?? word;
  return lookupStem(word) ?? (head !== word ? lookupStem(head) : null);
}

/**
 * First sentence of a Turkish passage, with every known word replaced by English.
 * Words the local list does not contain stay in Turkish.
 */
export function glossSentence(text: string): string {
  const sentence = text.split(/(?<=[.!?…])\s/)[0]?.trim() ?? '';
  const slice = sentence.slice(0, 220);
  if (!slice) return '';

  return slice
    .split(/(\s+)/)
    .map((part) => {
      if (!part || /^\s+$/.test(part)) return part;
      const match = /^([^\p{L}]*)(\p{L}+)([^\p{L}]*)$/u.exec(part);
      if (!match) return part;
      const gloss = lookupGloss(match[2]);
      return gloss ? `${match[1]}${gloss}${match[3]}` : part;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}
