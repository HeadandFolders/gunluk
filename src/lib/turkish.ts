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

const TR_LETTER = /[çğıöşüı]/gi;

/** Folded forms, so "için" and "icin" count the same. */
const TR_STOP = new Set([
  've', 'bir', 'bu', 'su', 'icin', 'ile', 'ama', 'fakat', 'daha', 'cok', 'gibi', 'kadar',
  'olan', 'olarak', 'degil', 'var', 'yok', 'diye', 'sonra', 'once', 'cunku', 'ancak',
  'hem', 'her', 'ben', 'sen', 'biz', 'siz', 'gore', 'uzere', 'karsi', 'arasinda',
  'simdi', 'bugun', 'boyle', 'soyle', 'yani', 'zaten', 'ise', 'hakkinda', 'icinde',
  'uzerinde', 'bile', 'sadece', 'da', 'de', 'ki', 'mi', 'mu',
]);

const EN_STOP = new Set([
  'the', 'and', 'of', 'to', 'in', 'is', 'for', 'that', 'with', 'on', 'as', 'this',
  'it', 'are', 'was', 'from', 'at', 'by', 'or', 'an', 'have', 'not', 'but', 'we',
  'you', 'they', 'their', 'which', 'about', 'can', 'will', 'be', 'has', 'had',
  'been', 'were', 'its', 'our', 'your', 'into', 'than', 'also', 'just', 'more',
  'a', 'his', 'her', 'she', 'he', 'them', 'these', 'those', 'would', 'could',
]);

/**
 * True when the sample reads as English prose. A few English loanwords inside a
 * Turkish piece stay, including Turkish written without diacritics.
 */
export function isPureEnglish(text: string): boolean {
  const sample = text.replace(/\s+/g, ' ').trim().slice(0, 2500);
  if (sample.length < 80) return false;
  const marks = sample.match(TR_LETTER);
  if (marks && marks.length >= 3) return false;

  const words = foldTr(sample).match(/[a-z']+/g) ?? [];
  if (words.length < 25) return false;

  let en = 0;
  let tr = 0;
  for (const word of words) {
    if (EN_STOP.has(word)) en += 1;
    if (TR_STOP.has(word)) tr += 1;
  }
  return en >= 6 && en >= tr * 4 && tr <= 2;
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
