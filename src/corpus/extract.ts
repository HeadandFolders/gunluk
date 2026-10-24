/**
 * Turning a Turkish RSS feed into readable articles.
 *
 * Shared by the build-time corpus script and the on-device scour, so a piece
 * fetched on the phone is indistinguishable from one that shipped in the APK.
 * Pure functions only — no filesystem, no Node built-ins.
 */

import { isPureEnglish } from '../lib/turkish';

export const MAX_ARTICLE_CHARS = 7000;
export const MAX_EXCERPTS_PER_ARTICLE = 3;
export const MIN_EXCERPT_CHARS = 320;
export const MAX_EXCERPT_CHARS = 950;

// ---------------------------------------------------------------- html → text

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  sbquo: '‚',
  bdquo: '„',
  bull: '•',
  middot: '·',
  deg: '°',
  euro: '€',
  pound: '£',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  iquest: '¿',
  iexcl: '¡',
  shy: '',
  ccedil: 'ç',
  Ccedil: 'Ç',
  ouml: 'ö',
  Ouml: 'Ö',
  uuml: 'ü',
  Uuml: 'Ü',
  scedil: 'ş',
  Scedil: 'Ş',
  gbreve: 'ğ',
  Gbreve: 'Ğ',
  inodot: 'ı',
  imath: 'ı',
  Idot: 'İ',
  auml: 'ä',
  Auml: 'Ä',
  euml: 'ë',
  Euml: 'Ë',
  iuml: 'ï',
  Iuml: 'Ï',
  yuml: 'ÿ',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
  aacute: 'á',
  Aacute: 'Á',
  eacute: 'é',
  Eacute: 'É',
  iacute: 'í',
  Iacute: 'Í',
  oacute: 'ó',
  Oacute: 'Ó',
  uacute: 'ú',
  Uacute: 'Ú',
  agrave: 'à',
  Agrave: 'À',
  egrave: 'è',
  Egrave: 'È',
  igrave: 'ì',
  Igrave: 'Ì',
  ograve: 'ò',
  Ograve: 'Ò',
  ugrave: 'ù',
  Ugrave: 'Ù',
  acirc: 'â',
  Acirc: 'Â',
  ecirc: 'ê',
  Ecirc: 'Ê',
  icirc: 'î',
  Icirc: 'Î',
  ocirc: 'ô',
  Ocirc: 'Ô',
  ucirc: 'û',
  Ucirc: 'Û',
  aring: 'å',
  Aring: 'Å',
  szlig: 'ß',
  aelig: 'æ',
  AElig: 'Æ',
  oelig: 'œ',
  OElig: 'Œ',
  thorn: 'þ',
  THORN: 'Þ',
  eth: 'ð',
  ETH: 'Ð',
  plusmn: '±',
  times: '×',
  divide: '÷',
  frac14: '¼',
  frac12: '½',
  frac34: '¾',
  micro: 'µ',
  para: '¶',
  sect: '§',
  ordm: 'º',
  ordf: 'ª',
  not: '¬',
  macr: '¯',
  acute: '´',
  cedil: '¸',
  uml: '¨',
  cent: '¢',
  yen: '¥',
  brvbar: '¦',
  curren: '¤',
  sup1: '¹',
  sup2: '²',
  sup3: '³',
};

function codePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
  if (code >= 0xd800 && code <= 0xdfff) return '';
  return String.fromCodePoint(code);
}

/** HTML names and numeric characters. A second pass catches `&amp;uuml;`. */
export function decodeEntities(input: string): string {
  let text = input;
  for (let pass = 0; pass < 2; pass++) {
    const next = text
      .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex: string) => codePoint(parseInt(hex, 16)))
      .replace(/&#(\d{1,7});/g, (_, dec: string) => codePoint(parseInt(dec, 10)))
      .replace(/&([A-Za-z]{2,10});/g, (match, name: string) => ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? match);
    if (next === text) break;
    text = next;
  }
  return text;
}

const BROKEN_MARK = /&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[A-Za-z]{2,10});/i;

/** True when stored article text still has replacement characters or HTML names. */
export function hasBrokenText(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.includes('\uFFFD') || BROKEN_MARK.test(value);
}

/** Higher means more replacement characters and undecoded HTML names. */
export function brokenScore(value: string | null | undefined): number {
  if (!value) return 0;
  const marks = value.match(new RegExp(BROKEN_MARK.source, 'gi'))?.length ?? 0;
  return (value.split('\uFFFD').length - 1) * 10 + marks;
}

/** Letters already saved with HTML names, without touching line breaks. */
export function restorePlainText(value: string): string {
  return hasBrokenText(value) ? decodeEntities(value) : value;
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      // Substack wraps subscribe widgets and footers in these; they are noise.
      .replace(/<div class="subscription-widget[\s\S]*?<\/div>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, '\n\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ------------------------------------------------------------------ difficulty

/**
 * Rough CEFR band. Turkish is agglutinative, so long words are normal and the
 * thresholds are calibrated higher than they would be for English.
 */
export function estimateDifficulty(text: string): 'A2' | 'B1' | 'B2' | 'C1' {
  const words = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/[.!?…]+/).filter((s) => s.trim().length > 0);
  if (!words.length || !sentences.length) return 'B1';

  const avgWordLen = words.reduce((n, w) => n + w.length, 0) / words.length;
  const avgSentWords = words.length / sentences.length;

  if (avgWordLen < 6.2 && avgSentWords < 12) return 'A2';
  if (avgWordLen < 7.1 && avgSentWords < 17) return 'B1';
  if (avgWordLen < 8.0 && avgSentWords < 23) return 'B2';
  return 'C1';
}

/** Words unusual enough to be worth glossing, longest first. */
export function hardWords(text: string, limit = 12): string[] {
  const seen = new Map<string, number>();
  for (const raw of text.split(/[^\p{L}\p{M}]+/u)) {
    const w = raw.toLowerCase();
    if (w.length < 8) continue;
    seen.set(w, (seen.get(w) ?? 0) + 1);
  }
  return [...seen.entries()]
    .sort((a, b) => b[0].length - a[0].length || b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => w);
}

// -------------------------------------------------------------------- excerpts

export interface Excerpt {
  text: string;
  difficulty: string;
  hard: string[];
}

/** Paragraphs the skim is willing to put in front of a reader. */
export function readingParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 60 && /\p{L}/u.test(p));
}

/**
 * The one paragraph pretranslation is allowed to send.
 * The skim may keep later paragraphs for reading; those stay untranslated.
 */
export function selectedParagraph(text: string): string | null {
  return readingParagraphs(text)[0] ?? null;
}

export function buildExcerpts(text: string): Excerpt[] {
  const paragraphs = readingParagraphs(text);

  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (current && current.length + para.length + 2 > MAX_EXCERPT_CHARS) {
      if (current.length >= MIN_EXCERPT_CHARS) chunks.push(current);
      current = para.slice(0, MAX_EXCERPT_CHARS);
    } else {
      current = current ? `${current}\n\n${para}` : para.slice(0, MAX_EXCERPT_CHARS);
    }
    if (chunks.length >= MAX_EXCERPTS_PER_ARTICLE) break;
  }
  if (current.length >= MIN_EXCERPT_CHARS && chunks.length < MAX_EXCERPTS_PER_ARTICLE) {
    chunks.push(current);
  }

  return chunks.slice(0, MAX_EXCERPTS_PER_ARTICLE).map((c) => ({
    text: c,
    difficulty: estimateDifficulty(c),
    hard: hardWords(c, 10),
  }));
}

// --------------------------------------------------------------------- summary

const MAX_SUMMARY_CHARS = 200;
const MIN_SUMMARY_CHARS = 35;

/**
 * Newsletter furniture. Most of these feeds open with a greeting or a note
 * about reading the issue in a browser, which says nothing about the subject.
 */
const BOILERPLATE =
  /merhaba|selam|hoş\s?geldin|günaydın|e-?mail|e-?posta|bülten|abone|tıkla|buton|görüntüle|online|yorum|paylaş|destek|katıl|takip et|okuma süresi|sayı #|sevgiler|iyi okumalar/i;

/**
 * The line shown under the title in the feed.
 *
 * Prefers the feed's own <description>, which is the standfirst the publication
 * wrote. Many Turkish feeds put the whole article there instead, so when the
 * description is just the body we pick the first sentence that actually says
 * something — skipping greetings and "view this in your browser" notes, which
 * is what every issue of a newsletter starts with.
 */
export function buildSummary(description: string, body: string, title: string): string | null {
  const source = description && description.length < body.length * 0.9 ? description : body;
  const clean = source.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  // Feeds often repeat the headline as the first line of the description.
  const withoutTitle = clean.startsWith(title) ? clean.slice(title.length).trim() : clean;
  const text = (withoutTitle.replace(/^[–—:·|]\s*/, '') || clean).trim();

  const sentences = text.split(/(?<=[.!?…])\s+/).slice(0, 14);
  const substantive = sentences.filter(
    (s) => s.length >= MIN_SUMMARY_CHARS && s.split(/\s+/).length >= 5 && !BOILERPLATE.test(s),
  );

  // No fallback on purpose: showing the greeting would be worse than showing
  // nothing, and the feed renders the title alone just fine.
  if (!substantive.length) return null;

  let out = '';
  for (const sentence of substantive) {
    if (out && out.length + sentence.length > MAX_SUMMARY_CHARS) break;
    out = out ? `${out} ${sentence}` : sentence;
  }
  if (!out) out = substantive[0];

  if (out.length <= MAX_SUMMARY_CHARS) return out.trim();
  // One very long sentence: cut on a word boundary rather than mid-word.
  return `${out.slice(0, MAX_SUMMARY_CHARS).replace(/\s+\S*$/, '')}…`;
}

// ------------------------------------------------------------------------ feed

export interface FeedEntry {
  title: string;
  url: string;
  author: string | null;
  publishedAt: number | null;
  summary: string | null;
  text: string;
  difficulty: string;
  excerpts: Excerpt[];
}

interface RawFeedItem {
  title?: unknown;
  link?: unknown;
  pubDate?: unknown;
  published?: unknown;
  updated?: unknown;
  'dc:creator'?: unknown;
  'content:encoded'?: unknown;
  content?: unknown;
  description?: unknown;
  summary?: unknown;
}

export function flatten(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return flatten(value[0]);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('__cdata' in obj) return flatten(obj.__cdata);
    if ('#text' in obj) return flatten(obj['#text']);
    // Atom links carry the URL in an attribute.
    if ('@_href' in obj) return flatten(obj['@_href']);
    if ('href' in obj) return flatten(obj.href);
  }
  return '';
}

/** Items from a parsed RSS or Atom document. */
export function feedItems(parsed: unknown): RawFeedItem[] {
  const root = parsed as Record<string, any> | null;
  const candidates = [root?.rss?.channel?.item, root?.channel?.item, root?.feed?.entry];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate as RawFeedItem[];
    if (candidate) return [candidate as RawFeedItem];
  }
  return [];
}

export type FeedItemFate = 'skip' | 'skim' | 'english' | 'ok';

/**
 * One feed item as something storable, or null when there is not enough text to
 * read. Shared so the phone applies the same bar as the build script.
 */
export function toEntry(item: RawFeedItem): FeedEntry | null {
  return classifyFeedItem(item).entry;
}

/**
 * Why a feed item is or isn't stored.
 * `skim` means there is no paragraph long enough to read.
 * `english` is a whole item in English. `skip` is a title or link we can't use.
 */
export function classifyFeedItem(item: RawFeedItem): { fate: FeedItemFate; entry: FeedEntry | null } {
  const title = htmlToText(flatten(item.title));
  const url = flatten(item.link).trim();
  if (!title || !url) return { fate: 'skip', entry: null };

  const descriptionHtml = flatten(item.description) || flatten(item.summary);
  const bodyHtml = flatten(item['content:encoded']) || flatten(item.content) || descriptionHtml;
  const text = htmlToText(bodyHtml).slice(0, MAX_ARTICLE_CHARS);
  if (text.length < MIN_EXCERPT_CHARS) return { fate: 'skim', entry: null };
  if (isPureEnglish(text)) return { fate: 'english', entry: null };

  const excerpts = buildExcerpts(text);
  if (!excerpts.length) return { fate: 'skim', entry: null };

  const published = flatten(item.pubDate) || flatten(item.published) || flatten(item.updated);
  const publishedAt = published ? new Date(published).getTime() : null;

  return {
    fate: 'ok',
    entry: {
      title,
      url,
      author: htmlToText(flatten(item['dc:creator'])) || null,
      publishedAt: Number.isFinite(publishedAt) ? publishedAt : null,
      summary: buildSummary(htmlToText(descriptionHtml), text, title),
      text,
      difficulty: estimateDifficulty(text),
      excerpts,
    },
  };
}
