/**
 * One latest readable post from each catalog feed.
 * Run: npx tsx scripts/fetch-catalog-posts.ts
 * Out: assets/seed/catalog-posts.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { XMLParser } from 'fast-xml-parser';

import {
  buildExcerpts,
  buildSummary,
  estimateDifficulty,
  feedItems,
  flatten,
  htmlToText,
  toEntry,
  type FeedEntry,
} from '../src/corpus/extract';
import { decodeDocument } from '../src/lib/charset';
import { isPureEnglish } from '../src/lib/turkish';

interface CatalogFeed {
  id: string;
  title: string;
  feedUrl: string;
  siteUrl: string;
  category: string;
}

interface CatalogPost {
  id: string;
  sourceId: string;
  url: string;
  title: string;
  author: string | null;
  publishedAt: number | null;
  summary: string | null;
  text: string;
  difficulty: string;
  relevance: number;
  topic: string;
  excerpts: { text: string; difficulty: string; hard: string[] }[];
}

const TOPIC_BY_CATEGORY: Record<string, string> = {
  Eğlence: 'eglence',
  Bilim: 'science',
  Teknoloji: 'ai_tech',
  'Kültür ve Sanat': 'literature',
  Spor: 'spor',
  Gündem: 'gundem',
  'Savunma ve Sanayi': 'savunma',
  'Ekonomi ve Finans': 'economy',
  'İş Dünyası': 'economy',
  Yaşam: 'yasam',
};

const CONCURRENCY = 8;
const TIMEOUT_MS = 15000;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  cdataPropName: '__cdata',
  trimValues: true,
});

const feeds = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../assets/seed/feeds.json'), 'utf8'),
) as CatalogFeed[];

function looseEntry(item: Parameters<typeof toEntry>[0]): FeedEntry | null {
  const strict = toEntry(item);
  if (strict) return strict;

  const title = htmlToText(flatten(item.title));
  const url = flatten(item.link).trim();
  if (!title || !url) return null;

  const descriptionHtml = flatten(item.description) || flatten(item.summary);
  const bodyHtml = flatten(item['content:encoded']) || flatten(item.content) || descriptionHtml;
  const text = htmlToText(bodyHtml).slice(0, 7000);
  const readable = text.length >= 40 ? text : `${title}${text ? `\n\n${text}` : ''}`;
  if (readable.length < 20) return null;

  const published = flatten(item.pubDate) || flatten(item.published) || flatten(item.updated);
  const publishedAt = published ? new Date(published).getTime() : null;

  return {
    title,
    url,
    author: htmlToText(flatten(item['dc:creator'])) || null,
    publishedAt: Number.isFinite(publishedAt) ? publishedAt : null,
    summary: buildSummary(htmlToText(descriptionHtml), readable, title),
    text: readable,
    difficulty: estimateDifficulty(readable),
    excerpts: buildExcerpts(readable),
  };
}

function pick(items: ReturnType<typeof feedItems>): FeedEntry | null {
  let fallback: FeedEntry | null = null;
  for (const item of items) {
    const entry = looseEntry(item);
    if (!entry) continue;
    const sample = `${entry.title}\n${entry.text}`;
    if (!isPureEnglish(sample)) return entry;
    fallback ??= entry;
  }
  return fallback;
}

async function fetchOne(feed: CatalogFeed): Promise<CatalogPost | { error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(feed.feedUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
        'User-Agent': 'gunluk/1.0 (reading list)',
      },
      redirect: 'follow',
    });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const xml = decodeDocument(await res.arrayBuffer(), res.headers.get('content-type'));
    const entry = pick(feedItems(parser.parse(xml)));
    if (!entry) return { error: 'no post' };
    return {
      id: `${feed.id}-post`,
      sourceId: feed.id,
      url: entry.url,
      title: entry.title,
      author: entry.author,
      publishedAt: entry.publishedAt,
      summary: entry.summary,
      text: entry.text,
      difficulty: entry.difficulty,
      relevance: 0.7,
      topic: TOPIC_BY_CATEGORY[feed.category] ?? 'gundem',
      excerpts: entry.excerpts,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'failed';
    return { error: message.includes('abort') ? 'timeout' : message };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const posts: CatalogPost[] = [];
  const failures: { title: string; error: string }[] = [];

  for (let i = 0; i < feeds.length; i += CONCURRENCY) {
    const batch = feeds.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map((feed) => fetchOne(feed).then((result) => ({ feed, result }))),
    );
    for (const { feed, result } of results) {
      if ('error' in result) {
        failures.push({ title: feed.title, error: result.error });
        console.log(`  ✗ ${feed.title} — ${result.error}`);
      } else {
        posts.push(result);
        console.log(`  ✓ ${feed.title}`);
      }
    }
    console.log(`--- ${Math.min(i + CONCURRENCY, feeds.length)} / ${feeds.length} ---`);
  }

  const out = resolve(import.meta.dirname, '../assets/seed/catalog-posts.json');
  writeFileSync(out, JSON.stringify({ posts, failures }));
  console.log(`\nposts ${posts.length} / ${feeds.length}`);
  console.log(`failures ${failures.length}`);
  console.log(out);
}

void main();
