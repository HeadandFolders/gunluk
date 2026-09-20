/**
 * Turkish text helpers.
 *
 * Turkish casing is genuinely different from the rest of Latin script: it has a
 * dotted/dotless i distinction, so `I` lowercases to `ı` (not `i`) and `İ`
 * lowercases to `i`. JavaScript's default `toLowerCase()` gets both wrong, and
 * SQLite's `lower()` is ASCII-only, so we do it ourselves.
 */

const UPPER_TO_LOWER: Record<string, string> = {
  I: 'ı',
  İ: 'i',
  Ç: 'ç',
  Ğ: 'ğ',
  Ö: 'ö',
  Ş: 'ş',
  Ü: 'ü',
  Â: 'â',
  Î: 'î',
  Û: 'û',
};

/** Lowercase that respects Turkish dotted/dotless i. */
export function lowerTr(input: string): string {
  let out = '';
  for (const ch of input) {
    out += UPPER_TO_LOWER[ch] ?? ch.toLowerCase();
  }
  return out;
}

const FOLD: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
};

/**
 * Fold to a diacritic-free form for forgiving search, so typing "gunluk" finds
 * "günlük" and "yaptim" finds "yaptım" — which matters a lot when you're still
 * learning which letters carry marks.
 */
export function foldTr(input: string): string {
  let out = '';
  for (const ch of lowerTr(input)) {
    out += FOLD[ch] ?? ch;
  }
  return out;
}

export function countWords(input: string): number {
  const trimmed = input.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

const MONTHS_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

const DAYS_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

/** e.g. "19 Eylül, Cumartesi" — formatted here rather than via Intl, which is
 *  unreliable for Turkish on Hermes without the full ICU build. */
export function formatDateTr(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS_TR[d.getMonth()]}, ${DAYS_TR[d.getDay()]}`;
}

export function formatTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Local-timezone YYYY-MM-DD. `toISOString()` would shift the day near midnight. */
export function isoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
