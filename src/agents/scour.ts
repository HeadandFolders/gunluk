import { XMLParser } from 'fast-xml-parser';
import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { recordAgentRun } from '../db/repo/agents';
import { article, excerpt, source } from '../db/schema';
import { feedItems, flatten, toEntry, type FeedEntry } from '../corpus/extract';
import { newId } from '../lib/id';
import { SHARED_READS_SOURCE } from './share-reads';

const AGENT = 'scour';

/** Threads, Instagram, X, and share recommendations are not RSS feeds. */
function isSocialSource(id: string): boolean {
  return id === 'social' || id.startsWith('social:') || id === SHARED_READS_SOURCE;
}
const FETCH_TIMEOUT_MS = 20000;
const MAX_PER_SOURCE = 8;
/** Feeds are fetched a few at a time: a phone on home Wi-Fi is not a build server. */
const CONCURRENCY = 3;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  cdataPropName: '__cdata',
  trimValues: true,
});

export interface ScourResult {
  sources: number;
  added: number;
  failed: number;
}

/**
 * Fetches every active source's feed and stores anything new.
 *
 * This is the only part of the app that reaches out for articles. It runs from
 * the daily schedule (on by default), a first-launch catch-up, or a notification
 * tap. Articles already present are left alone, so read state, likes and topic
 * weights survive.
 */
export async function scourFeeds(db: Db, signal?: AbortSignal): Promise<ScourResult> {
  if (!signal && inflight) return inflight;
  const run = scourFeedsNow(db, signal);
  if (signal) return run;
  inflight = run;
  void run.finally(() => {
    if (inflight === run) inflight = null;
  });
  return run;
}

let inflight: Promise<ScourResult> | null = null;

async function scourFeedsNow(db: Db, signal?: AbortSignal): Promise<ScourResult> {
  const startedAt = Date.now();
  const sources = (await db.select().from(source).where(eq(source.active, true))).filter(
    (row) => !isSocialSource(row.id),
  );

  let added = 0;
  let failed = 0;

  for (let i = 0; i < sources.length; i += CONCURRENCY) {
    signal?.throwIfAborted();
    const batch = sources.slice(i, i + CONCURRENCY);
    const fetched = await Promise.all(
      batch.map((row) =>
        fetchFeed(row.feedUrl, signal)
          .then((entries) => ({ row, entries }))
          .catch(() => ({ row, entries: null })),
      ),
    );

    for (const { row, entries } of fetched) {
      if (!entries) {
        failed++;
        continue;
      }
      for (const entry of entries.slice(0, MAX_PER_SOURCE)) {
        if (await insertEntry(db, row.id, entry)) added++;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  await recordAgentRun(db, {
    agent: AGENT,
    startedAt,
    status: failed === sources.length && sources.length > 0 ? 'error' : 'ok',
    itemsIn: sources.length,
    itemsOut: added,
    errorText: failed ? `${failed} kaynak okunamadı.` : null,
  });

  return { sources: sources.length, added, failed };
}

/** Fetches a URL and checks that it is an RSS or Atom feed with at least one item. */
export async function probeFeed(url: string): Promise<{ title: string; items: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' },
    });
    if (!res.ok) throw new Error(`Akış açılmadı (${res.status}).`);
    const parsed = parser.parse(await res.text()) as Record<string, unknown> | null;
    const channel = (parsed?.rss as { channel?: { title?: unknown } } | undefined)?.channel;
    const feed = parsed?.feed as { title?: unknown } | undefined;
    const title = flatten(channel?.title) || flatten(feed?.title);
    const items = feedItems(parsed).length;
    if (!items) throw new Error('Bu adreste yazı yok.');
    return { title: title || hostOf(url), items };
  } finally {
    clearTimeout(timer);
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export async function lastScourAt(db: Db): Promise<number | null> {
  const { latestAgentRun } = await import('../db/repo/agents');
  const run = await latestAgentRun(db, AGENT);
  if (!run) return null;
  return run.endedAt ?? run.startedAt;
}

async function fetchFeed(url: string, signal?: AbortSignal): Promise<FeedEntry[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    });
    if (!res.ok) throw new Error(`feed ${res.status}`);
    const xml = await res.text();
    return feedItems(parser.parse(xml))
      .map(toEntry)
      .filter((entry): entry is FeedEntry => entry !== null);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** True when the article was new. The URL index makes a repeat fetch a no-op. */
async function insertEntry(db: Db, sourceId: string, entry: FeedEntry): Promise<boolean> {
  const existing = await db
    .select({ id: article.id })
    .from(article)
    .where(eq(article.url, entry.url))
    .limit(1);
  if (existing[0]) return false;

  // Inherit the topic of any earlier article from the same source.
  const topicRow = await db
    .select({ topic: article.topic })
    .from(article)
    .where(eq(article.sourceId, sourceId))
    .limit(1);
  const topic = topicRow[0]?.topic ?? null;

  const id = newId();
  await db.insert(article).values({
    id,
    sourceId,
    url: entry.url,
    title: entry.title,
    author: entry.author,
    publishedAt: entry.publishedAt,
    fetchedAt: Date.now(),
    rawText: entry.text,
    summary: entry.summary,
    lang: 'tr',
    // Fresh pieces start level with the seeded ones; the topic weight and the
    // publish date decide where they land in the feed.
    relevanceScore: 0.75,
    topic,
    difficulty: entry.difficulty,
  });

  for (let i = 0; i < entry.excerpts.length; i++) {
    const e = entry.excerpts[i];
    await db.insert(excerpt).values({
      id: `${id}-${i}`,
      articleId: id,
      text: e.text,
      difficulty: e.difficulty,
      glossJson: JSON.stringify({ hard: e.hard }),
    });
  }

  return true;
}
