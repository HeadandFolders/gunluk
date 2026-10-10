/**
 * Second pass for catalog feeds that failed the first fetch.
 * Merges successes into assets/seed/catalog-posts.json.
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

const root = resolve(import.meta.dirname, '..');
const feeds = JSON.parse(readFileSync(resolve(root, 'assets/seed/feeds.json'), 'utf8')) as CatalogFeed[];
const catalog = JSON.parse(readFileSync(resolve(root, 'assets/seed/catalog-posts.json'), 'utf8')) as {
  posts: CatalogPost[];
  failures: { title: string; error: string }[];
};

const failedTitles = new Set(catalog.failures.map((f) => f.title));
const pending = feeds.filter((feed) => failedTitles.has(feed.title));

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  cdataPropName: '__cdata',
  trimValues: true,
  maxNestedTags: 200,
});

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
    if (!isPureEnglish(`${entry.title}\n${entry.text}`)) return entry;
    fallback ??= entry;
  }
  return fallback;
}

async function fetchOne(feed: CatalogFeed): Promise<CatalogPost | { error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(feed.feedUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml, text/html, */*',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
        'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
      },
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
  const still: { title: string; error: string }[] = [];
  for (const feed of pending) {
    const result = await fetchOne(feed);
    if ('error' in result) {
      still.push({ title: feed.title, error: result.error });
      console.log(`  ✗ ${feed.title} — ${result.error}`);
    } else {
      catalog.posts.push(result);
      console.log(`  ✓ ${feed.title}`);
    }
  }
  catalog.failures = still;
  const payload = { builtAt: Date.now(), posts: catalog.posts, failures: still };
  writeFileSync(resolve(root, 'assets/seed/catalog-posts.json'), JSON.stringify(payload));
  console.log(`\nposts ${catalog.posts.length} / ${feeds.length}`);
  console.log(`still failing ${still.length}`);
}

void main();
