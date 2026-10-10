/// <reference types="node" />
/**
 * Builds the offline reading corpus that ships inside the APK.
 *
 * The app must be useful on a 9-hour flight with no connectivity, and we cannot
 * rely on the agents having had time to run. So we fetch real Turkish articles
 * here, at build time, and bundle them as a seed database.
 *
 * Run: npx tsx scripts/build-corpus.ts
 * Out: assets/seed/corpus.json
 */

import { XMLParser } from 'fast-xml-parser';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  buildExcerpts,
  buildSummary,
  estimateDifficulty,
  feedItems,
  htmlToText,
  MAX_ARTICLE_CHARS,
  MIN_EXCERPT_CHARS,
  toEntry,
} from '../src/corpus/extract';
import { decodeDocument } from '../src/lib/charset';
import { SEED_BOOKS, SEED_SOURCES, TOPICS, type SeedSource, type TopicId } from './sources';

const OUT = resolve(import.meta.dirname, '../assets/seed/corpus.json');
const META_OUT = resolve(import.meta.dirname, '../assets/seed/corpus.meta.json');

const MAX_ARTICLES_PER_SOURCE = 18;
const FETCH_TIMEOUT_MS = 25000;
const WIKI_GAP_MS = 1200;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  cdataPropName: '__cdata',
  trimValues: true,
});

interface OutSource {
  id: string;
  title: string;
  feedUrl: string;
  siteUrl: string;
  topic: TopicId;
  liked: boolean;
  active: boolean;
}

interface OutArticle {
  id: string;
  sourceId: string;
  url: string;
  title: string;
  author: string | null;
  publishedAt: number | null;
  topic: TopicId;
  difficulty: string;
  relevance: number;
  summary: string | null;
  text: string;
  excerpts: { text: string; difficulty: string; hard: string[] }[];
}

function slug(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

/** Host alone collides for every Medium tag; title keeps those distinct. */
function sourceIdFor(source: SeedSource): string {
  const host = new URL(source.siteUrl).hostname.replace(/^www\./, '');
  if (host === 'medium.com' || host.endsWith('.medium.com')) {
    return `medium-${slug(source.title.replace(/^Medium\s*·\s*/i, ''))}`;
  }
  return slug(host);
}

async function fetchFeed(
  source: SeedSource,
): Promise<{ items: ReturnType<typeof feedItems>; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(source.feedUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    });
    if (!res.ok) return { items: [], error: `HTTP ${res.status}` };
    const xml = decodeDocument(await res.arrayBuffer(), res.headers.get('content-type'));
    return { items: feedItems(parser.parse(xml)) };
  } catch (err) {
    return { items: [], error: err instanceof Error ? err.message : 'fetch failed' };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWikiPage(page: string): Promise<{ html: string; error?: string }> {
  const url =
    `https://tr.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(page)}` +
    '&prop=text&formatversion=2&format=json';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'gunluk-corpus/1.0' },
    });
    if (!res.ok) return { html: '', error: `HTTP ${res.status}` };
    const json = (await res.json()) as { error?: { info?: string }; parse?: { text?: string } };
    if (json.error) return { html: '', error: json.error.info ?? 'missing page' };
    const html = json.parse?.text ?? '';
    if (!html.trim()) return { html: '', error: 'empty page' };
    return { html };
  } catch (err) {
    return { html: '', error: err instanceof Error ? err.message : 'fetch failed' };
  } finally {
    clearTimeout(timer);
  }
}

/** Drop Vikikaynak chrome so the learner only sees the story. */
function wikiToText(html: string): string {
  const cleaned = html
    .replace(/<table[\s\S]*?<\/table>/gi, '\n')
    .replace(/<div class="[^"]*(?:licensetpl|mw-heading)[^"]*"[\s\S]*?<\/div>/gi, '\n')
    .replace(/Telif durumu:[\s\S]*$/i, '');
  return htmlToText(cleaned)
    .replace(/^[\s\S]{0,80}?Kaynak:.*$/im, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function chunkText(text: string): string[] {
  if (text.length <= MAX_ARTICLE_CHARS) {
    return text.length >= MIN_EXCERPT_CHARS ? [text] : [];
  }

  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (current && current.length + para.length + 2 > MAX_ARTICLE_CHARS) {
      if (current.length >= MIN_EXCERPT_CHARS) chunks.push(current);
      current = para.slice(0, MAX_ARTICLE_CHARS);
    } else {
      current = current ? `${current}\n\n${para}` : para.slice(0, MAX_ARTICLE_CHARS);
    }
  }
  if (current.length >= MIN_EXCERPT_CHARS) chunks.push(current);
  return chunks;
}

function pushArticle(
  articles: OutArticle[],
  seenUrls: Set<string>,
  input: {
    sourceId: string;
    url: string;
    title: string;
    author: string | null;
    publishedAt: number | null;
    topic: TopicId;
    text: string;
  },
): boolean {
  if (seenUrls.has(input.url)) return false;
  if (input.text.length < MIN_EXCERPT_CHARS) return false;

  const excerpts = buildExcerpts(input.text);
  if (!excerpts.length) return false;

  seenUrls.add(input.url);
  const topicWeight = TOPICS.find((t) => t.id === input.topic)?.weight ?? 0.5;
  articles.push({
    id: `${input.sourceId}-${slug(input.title)}-${articles.length}`,
    sourceId: input.sourceId,
    url: input.url,
    title: input.title,
    author: input.author,
    publishedAt: input.publishedAt,
    topic: input.topic,
    difficulty: estimateDifficulty(input.text),
    relevance: Number(topicWeight.toFixed(3)),
    summary: buildSummary('', input.text, input.title),
    text: input.text,
    excerpts,
  });
  return true;
}

async function addBooks(
  sourcesOut: OutSource[],
  articles: OutArticle[],
  seenUrls: Set<string>,
  failures: { source: string; reason: string }[],
): Promise<void> {
  for (const book of SEED_BOOKS) {
    await sleep(WIKI_GAP_MS);
    const { html, error } = await fetchWikiPage(book.page);
    const sourceId = `book-${slug(book.title)}`;
    const siteUrl = `https://tr.wikisource.org/wiki/${encodeURIComponent(book.page)}`;

    if (error) {
      failures.push({ source: book.title, reason: error });
      console.log(`  ✗ ${book.title.padEnd(28)} ${error}`);
      continue;
    }

    const text = wikiToText(html);
    const chunks = chunkText(text);
    if (!chunks.length) {
      failures.push({ source: book.title, reason: 'too short after cleanup' });
      console.log(`  ✗ ${book.title.padEnd(28)} too short after cleanup`);
      continue;
    }

    sourcesOut.push({
      id: sourceId,
      title: `${book.author} · ${book.title}`,
      feedUrl: siteUrl,
      siteUrl,
      topic: book.topic,
      liked: false,
      active: false,
    });

    let kept = 0;
    chunks.forEach((chunk, index) => {
      const part = chunks.length > 1 ? ` (${index + 1}/${chunks.length})` : '';
      if (
        pushArticle(articles, seenUrls, {
          sourceId,
          url: `${siteUrl}#part-${index + 1}`,
          title: `${book.title}${part}`,
          author: book.author,
          publishedAt: null,
          topic: book.topic,
          text: chunk,
        })
      ) {
        kept++;
      }
    });

    console.log(`  ✓ ${book.title.padEnd(28)} ${kept} excerpts`);
  }
}

async function main() {
  const sourcesOut: OutSource[] = [];
  const articles: OutArticle[] = [];
  const failures: { source: string; reason: string }[] = [];
  const seenUrls = new Set<string>();

  console.log('feeds…');
  const results = await Promise.all(
    SEED_SOURCES.map(async (source) => {
      const { items, error } = await fetchFeed(source);
      return { source, items, error };
    }),
  );

  for (const { source, items, error } of results) {
    const sourceId = sourceIdFor(source);

    if (error || items.length === 0) {
      failures.push({ source: source.title, reason: error ?? 'no items' });
      console.log(`  ✗ ${source.title.padEnd(28)} ${error ?? 'no items'}`);
      continue;
    }

    let kept = 0;
    for (const item of items.slice(0, MAX_ARTICLES_PER_SOURCE)) {
      const entry = toEntry(item);
      if (!entry) continue;
      if (seenUrls.has(entry.url)) continue;
      seenUrls.add(entry.url);

      const topicWeight = TOPICS.find((t) => t.id === source.topic)?.weight ?? 0.5;
      articles.push({
        id: `${sourceId}-${slug(entry.title)}-${articles.length}`,
        sourceId,
        url: entry.url,
        title: entry.title,
        author: entry.author,
        publishedAt: entry.publishedAt,
        topic: source.topic,
        difficulty: entry.difficulty || estimateDifficulty(entry.text),
        relevance: Number(topicWeight.toFixed(3)),
        summary: entry.summary,
        text: entry.text,
        excerpts: entry.excerpts,
      });
      kept++;
    }

    if (kept === 0) {
      failures.push({ source: source.title, reason: 'no usable articles' });
      console.log(`  ✗ ${source.title.padEnd(28)} no usable articles`);
      continue;
    }

    sourcesOut.push({
      id: sourceId,
      title: source.title,
      feedUrl: source.feedUrl,
      siteUrl: source.siteUrl,
      topic: source.topic,
      liked: Boolean(source.liked),
      active: source.scour !== false,
    });

    console.log(`  ✓ ${source.title.padEnd(28)} ${kept} articles`);
  }

  console.log('\nbooks…');
  await addBooks(sourcesOut, articles, seenUrls, failures);

  articles.sort((a, b) => b.relevance - a.relevance || (b.publishedAt ?? 0) - (a.publishedAt ?? 0));

  const excerptCount = articles.reduce((n, a) => n + a.excerpts.length, 0);
  const builtAt = Date.now();
  const payload = {
    builtAt,
    topics: TOPICS,
    sources: sourcesOut,
    articles,
    stats: { articles: articles.length, excerpts: excerptCount, failures },
  };

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(payload));
  writeFileSync(META_OUT, JSON.stringify({ builtAt }));

  const bytes = Buffer.byteLength(JSON.stringify(payload));
  console.log('\n--- corpus ---');
  console.log(`sources ok : ${sourcesOut.length} / ${SEED_SOURCES.length + SEED_BOOKS.length}`);
  console.log(`articles   : ${articles.length}`);
  console.log(`excerpts   : ${excerptCount}`);
  console.log(`size       : ${(bytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(
    `difficulty : ${['A2', 'B1', 'B2', 'C1']
      .map((d) => `${d}=${articles.filter((a) => a.difficulty === d).length}`)
      .join('  ')}`,
  );
  console.log(`written    : ${OUT}`);

  if (excerptCount < 100) {
    console.log(`\nWARNING: only ${excerptCount} excerpts, target is 100+`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
