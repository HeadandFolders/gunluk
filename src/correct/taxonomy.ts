import { CORRECTION_CATEGORIES, type CorrectionCategory } from '../db/schema';

export { CORRECTION_CATEGORIES, type CorrectionCategory };

/**
 * Turkish label plus the guidance the model receives for each category.
 * Generic "grammar error" buckets are useless for an agglutinative language —
 * these map to how Turkish actually goes wrong for learners, and the same
 * categories later drive which weaknesses tomorrow's questions target.
 */
export const CATEGORY_INFO: Record<
  CorrectionCategory,
  { label: string; guidance: string }
> = {
  vowel_harmony: {
    label: 'Ünlü uyumu',
    guidance: 'suffix vowels disagree with the stem (kitaplarler → kitaplar)',
  },
  consonant_mutation: {
    label: 'Ünsüz yumuşaması',
    guidance: 'final p/ç/t/k should soften before a vowel (kitapı → kitabı)',
  },
  case_suffix: {
    label: 'Hâl eki',
    guidance: 'wrong or missing case ending (-i, -e, -de, -den)',
  },
  possessive: {
    label: 'İyelik eki',
    guidance: 'missing or mismatched possessive agreement (-im, -in, -si)',
  },
  tense_aspect: {
    label: 'Zaman / görünüş',
    guidance: 'wrong tense or evidentiality (-di vs -miş, -yor vs -ir)',
  },
  word_order: {
    label: 'Sözcük sırası',
    guidance: 'verb not final, or a misplaced adverbial',
  },
  postposition: {
    label: 'Edat',
    guidance: 'wrong case governed by ile / için / göre / kadar',
  },
  agglutination_order: {
    label: 'Ek sırası',
    guidance: 'suffixes attached in the wrong sequence',
  },
  vocab_choice: {
    label: 'Kelime seçimi',
    guidance: 'grammatical but not the word a Turkish speaker would pick',
  },
  naturalness: {
    label: 'Doğallık',
    guidance: 'correct but stilted; a native speaker would phrase it differently',
  },
  spelling: {
    label: 'Yazım',
    guidance: 'misspelling, including dropped ı/ş/ğ/ç/ö/ü marks',
  },
};

export const SEVERITIES = ['error', 'awkward', 'style'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_LABEL: Record<Severity, string> = {
  error: 'Hata',
  awkward: 'Kulağa tuhaf',
  style: 'Üslup',
};

export function isCategory(value: unknown): value is CorrectionCategory {
  return typeof value === 'string' && (CORRECTION_CATEGORIES as readonly string[]).includes(value);
}

export function isSeverity(value: unknown): value is Severity {
  return typeof value === 'string' && (SEVERITIES as readonly string[]).includes(value);
}
