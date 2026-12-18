/**
 * Shape checks for Guess the Word nouns.
 * A word is saved only when these pass. Part of speech is stored as "noun";
 * the checks reject inflected forms, gerunds, plurals, and compounds.
 */

export type NounDraft = {
  english: string;
  turkish: string;
  alternates?: string[];
  pos?: string;
};

export type ValidNoun = {
  english: string;
  turkish: string;
  alternates: string[];
  pos: 'noun';
};

export type RejectedAlternate = { value: string; reason: string };

export type NounValidation =
  | { ok: true; noun: ValidNoun; rejectedAlternates: RejectedAlternate[] }
  | { ok: false; reason: string };

/** Singular nouns that happen to end in s. */
export const ENGLISH_PLURAL_ALLOW = new Set(['bus', 'glass', 'class', 'gas', 'lens', 'compass']);

/**
 * Dictionary nouns whose spelling collides with a Turkish case ending
 * (perde, hafta, nokta, …) or an infinitive ending (ekmek, parmak).
 */
const TURKISH_CASE_ALLOW = new Set([
  'perde',
  'harita',
  'posta',
  'neden',
  'cüzdan',
  'orta',
  'hafta',
  'nokta',
  'tahta',
  'pasta',
  'çanta',
  'peçete',
  'dede',
  'mide',
  'yumurta',
  'salata',
  'köfte',
  'lokanta',
  'meydan',
  'gazete',
  'vida',
  'liste',
]);

const TURKISH_INFINITIVE_ALLOW = new Set(['ekmek', 'yemek', 'parmak', 'ırmak']);

const ENGLISH_WORD = /^[a-z]{3,8}$/;
const TURKISH_WORD = /^[a-zçğıöşü]{3,9}$/;
const TURKISH_PLURAL = /(ler|lar)(i|ı|u|ü|de|da|den|dan|e|a)?$/;
const TURKISH_CASE = /(de|da|te|ta|den|dan|ten|tan)$/;
const TURKISH_INFINITIVE = /(mek|mak)$/;

export function foldEnglish(input: string): string {
  return input.trim().toLowerCase();
}

export function foldTurkish(input: string): string {
  return input.trim().toLocaleLowerCase('tr-TR');
}

function englishProblem(english: string): string | null {
  if (!ENGLISH_WORD.test(english)) return 'english shape';
  if (english.endsWith('ing')) return 'ends with ing';
  if (english.endsWith('s') && !ENGLISH_PLURAL_ALLOW.has(english)) return 'plural';
  return null;
}

function turkishProblem(turkish: string): string | null {
  if (!TURKISH_WORD.test(turkish)) return 'turkish shape';
  if (TURKISH_PLURAL.test(turkish)) return 'turkish plural or suffix';
  if (TURKISH_INFINITIVE.test(turkish) && !TURKISH_INFINITIVE_ALLOW.has(turkish)) return 'turkish verb';
  if (turkish.length >= 4 && TURKISH_CASE.test(turkish) && !TURKISH_CASE_ALLOW.has(turkish)) {
    return 'turkish plural or suffix';
  }
  return null;
}

/** Validate one noun. Alternates that fail are dropped, not stored. */
export function validateNoun(draft: NounDraft): NounValidation {
  if (draft.pos != null && draft.pos !== 'noun') return { ok: false, reason: 'not a noun' };

  const english = foldEnglish(draft.english);
  const englishError = englishProblem(english);
  if (englishError) return { ok: false, reason: englishError };

  const turkish = foldTurkish(draft.turkish);
  const turkishError = turkishProblem(turkish);
  if (turkishError) return { ok: false, reason: turkishError };

  const alternates: string[] = [];
  const rejectedAlternates: RejectedAlternate[] = [];
  const seen = new Set<string>([turkish]);
  for (const raw of draft.alternates ?? []) {
    const alt = foldTurkish(raw);
    const problem = turkishProblem(alt);
    if (problem) {
      rejectedAlternates.push({ value: alt || raw, reason: problem });
      continue;
    }
    if (seen.has(alt)) continue;
    seen.add(alt);
    alternates.push(alt);
  }

  return { ok: true, noun: { english, turkish, alternates, pos: 'noun' }, rejectedAlternates };
}
