import { XMLParser } from 'fast-xml-parser';
import { and, eq, inArray, isNull, ne, notInArray, or } from 'drizzle-orm';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { Db } from '../db/client';
import { listArticles, retainShownBatch, shownBatchIds } from '../db/repo/articles';
import { latestAgentRun, recordAgentRun } from '../db/repo/agents';
import { getSetting, setSetting } from '../db/repo/settings';
import { article, excerpt, source } from '../db/schema';
import { brokenScore, classifyFeedItem, feedItems, flatten, type FeedEntry } from '../corpus/extract';
import { decodeDocument } from '../lib/charset';
import { newId } from '../lib/id';
import { isoDate } from '../lib/turkish';
import { BOOK_FEEDS } from './book-sources';
import { discoverFeeds } from './discover';
import { isUnmetered } from './wifi';
import { prepareReadingFeed } from './prepare-feed';
import { pretranslatePending } from '../translate/pretranslate';
import { announceNewArticles } from './schedule';
import { SHARED_READS_SOURCE } from './share-reads';
import {
  FETCH_LOCK_MS,
  createFetchGate,
  formatFeedTally,
  reconcileNewArticles,
  type InsertedArticle,
} from './new-articles';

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
  /** New articles that survived the skim and are in the Okuma list. */
  added: number;
  failed: number;
  /** Another fetch holds the lock. This pass did not write or notify. */
  busy?: boolean;
  /** The new-articles notice was posted for `added`. */
  announced?: boolean;
}

/**
 * Fetches every active source's feed and stores anything new.
 *
 * This is the only part of the app that reaches out for articles. It runs from
 * the daily schedule (on by default), a first-launch catch-up, or a notification
 * tap. Articles already present are left alone, so read state, likes and topic
 * weights survive.
 */
const fetchGate = createFetchGate();
const SCOUR_LOCK = 'scour_lock';

export async function scourFeeds(db: Db, signal?: AbortSignal): Promise<ScourResult> {
  if (signal) return runScour(db, signal);
  return fetchGate.join(() => runScour(db));
}

async function runScour(db: Db, signal?: AbortSignal): Promise<ScourResult> {
  const token = String(Date.now());
  if (!(await acquireFetchLock(db, token))) {
    return { sources: 0, added: 0, failed: 0, busy: true };
  }
  try {
    return await scourFeedsNow(db, signal);
  } finally {
    await releaseFetchLock(db, token).catch(() => undefined);
  }
}

function sqliteOf(db: Db): SQLiteDatabase {
  const client = (db as Db & { $client?: SQLiteDatabase }).$client;
  if (!client) throw new Error('SQLite client missing');
  return client;
}

/** One writer across the foreground app and the headless background task. */
async function acquireFetchLock(db: Db, token: string): Promise<boolean> {
  const stale = Number(token) - FETCH_LOCK_MS;
  const result = await sqliteOf(db).runAsync(
    `INSERT INTO setting (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value
     WHERE CAST(setting.value AS INTEGER) < ?`,
    [SCOUR_LOCK, token, stale],
  );
  return result.changes > 0;
}

async function releaseFetchLock(db: Db, token: string): Promise<void> {
  await sqliteOf(db).runAsync(`UPDATE setting SET value = '0' WHERE key = ? AND value = ?`, [
    SCOUR_LOCK,
    token,
  ]);
}

async function scourFeedsNow(db: Db, signal?: AbortSignal): Promise<ScourResult> {
  const startedAt = Date.now();
  const batchId = Date.now();
  let fetched = 0;
  let duplicates = 0;
  let droppedBySkim = 0;
  const inserted: InsertedArticle[] = [];
  try {
    await ensureBookPosts(db, batchId, inserted);
  } catch {
    // Book posts record their own failure. They must not cancel the shelf fetch.
  }
  const topicBySource = new Map<string, string>();
  try {
    const found = await discoverFeeds(db);
    for (const item of found.sources) {
      if (item.topicId) topicBySource.set(item.id, item.topicId);
    }
  } catch {
    // discoverFeeds already recorded why. Saved feeds still update.
  }
  const sources = (await db.select().from(source).where(eq(source.active, true))).filter(
    (row) => !isSocialSource(row.id),
  );

  let failed = 0;

  for (let i = 0; i < sources.length; i += CONCURRENCY) {
    signal?.throwIfAborted();
    const batch = sources.slice(i, i + CONCURRENCY);
    const reports = await Promise.all(
      batch.map((row) =>
        readFeed(row.feedUrl, signal)
          .then((report) => ({ row, report }))
          .catch(() => ({ row, report: null })),
      ),
    );

    for (const { row, report } of reports) {
      if (!report) {
        failed++;
        continue;
      }
      fetched += report.fetched;
      droppedBySkim += report.droppedBySkim;
      let room = MAX_PER_SOURCE;
      for (const entry of report.entries) {
        const topic = topicBySource.get(row.id);
        const stored = await storeEntry(db, row.id, entry, room > 0, {
          batchId,
          sink: inserted,
          ...(topic ? { topic } : {}),
        });
        if (stored.status === 'added') room--;
        else if (stored.status === 'duplicate') duplicates++;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  try {
    await prepareReadingFeed(db);
  } catch {
    // Language classification can wait for the next Wi-Fi pass.
  }

  // The list is read only after classification has committed. Rows Okuma does
  // not return — English, swiped away, or outside the list — are not announced.
  const decision = await decideNewArticles(db, batchId, {
    fetched,
    duplicates,
    droppedBySkim,
    inserted,
  });
  await retainShownBatch(db, batchId, decision.visibleIds);
  console.log(`[scour] ${formatFeedTally(decision.tally)}`);

  try {
    await pretranslatePending(db);
  } catch {
    // An unfinished paragraph stays uncached and is sent on the next Wi-Fi pass.
  }

  await recordAgentRun(db, {
    agent: AGENT,
    startedAt,
    status: failed === sources.length && sources.length > 0 ? 'error' : 'ok',
    itemsIn: sources.length,
    itemsOut: decision.tally.notified,
    errorText: failed ? `${failed} kaynak okunamadı.` : null,
  });

  let announced = false;
  if (decision.notice) {
    await announceNewArticles(decision.tally.notified);
    announced = true;
  }

  return {
    sources: sources.length,
    added: decision.tally.notified,
    failed,
    announced,
  };
}

async function decideNewArticles(
  db: Db,
  batchId: number,
  counts: { fetched: number; duplicates: number; droppedBySkim: number; inserted: InsertedArticle[] },
) {
  const readShown = async () => {
    const listed = await listArticles(db);
    const ids = [...new Set(listed.filter((row) => row.batchId === batchId).map((row) => row.id))];
    const skimmed = await idsWithExcerpt(db, ids);
    const inserted = counts.inserted.map((row) => ({
      ...row,
      skimmed: row.skimmed && skimmed.has(row.id),
    }));
    const shown = new Set(ids);
    const seen = new Set<string>();
    const visibleIds: string[] = [];
    for (const row of inserted) {
      if (!row.url || seen.has(row.url)) continue;
      seen.add(row.url);
      if (row.skimmed && shown.has(row.id)) visibleIds.push(row.id);
    }
    return {
      ...reconcileNewArticles({ ...counts, inserted, shownIds: ids }),
      visibleIds,
    };
  };
  const first = await readShown();
  const second = await readShown();
  if (second.tally.notified !== first.tally.notified) {
    console.error(
      `[scour] assertion failed: notified ${first.tally.notified} != Okuma ${second.tally.notified}`,
    );
  }
  return second;
}

async function idsWithExcerpt(db: Db, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db
    .select({ articleId: excerpt.articleId })
    .from(excerpt)
    .where(inArray(excerpt.articleId, ids));
  return new Set(rows.map((row) => row.articleId));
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
    const parsed = parser.parse(await readBody(res)) as Record<string, unknown> | null;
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
  const run = await latestAgentRun(db, AGENT);
  if (!run) return null;
  return run.endedAt ?? run.startedAt;
}

/** A successful fetch has finished at or after `since`. A failed pass stays owed. */
export async function scourDoneSince(db: Db, since: number): Promise<boolean> {
  const run = await latestAgentRun(db, AGENT);
  if (!run || run.status !== 'ok') return false;
  return (run.endedAt ?? run.startedAt) >= since;
}

interface FeedReport {
  fetched: number;
  droppedBySkim: number;
  entries: FeedEntry[];
}

async function readFeed(url: string, signal?: AbortSignal): Promise<FeedReport> {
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
    const xml = await readBody(res);
    const report: FeedReport = { fetched: 0, droppedBySkim: 0, entries: [] };
    for (const item of feedItems(parser.parse(xml))) {
      report.fetched++;
      const classified = classifyFeedItem(item);
      if (classified.fate === 'skim') report.droppedBySkim++;
      if (classified.entry) report.entries.push(classified.entry);
    }
    return report;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fetchFeed(url: string, signal?: AbortSignal): Promise<FeedEntry[]> {
  return (await readFeed(url, signal)).entries;
}

/** Turkish posts from a feed. Empty when every item was too short or English. */
export function loadFeedEntries(url: string, signal?: AbortSignal): Promise<FeedEntry[]> {
  return fetchFeed(url, signal);
}

async function readBody(res: Response): Promise<string> {
  return decodeDocument(await res.arrayBuffer(), res.headers.get('content-type'));
}

/**
 * Inserts a new article, or rewrites one whose saved text is still garbled.
 * A healthy existing row is left alone, so read state and likes survive.
 * Returns whether this call used one of the source's new-article slots.
 */
type StoredEntry = { status: 'added'; id: string } | { status: 'duplicate' } | { status: 'kept' };

async function storeEntry(
  db: Db,
  sourceId: string,
  entry: FeedEntry,
  allowInsert: boolean,
  opts?: { lead?: boolean; topic?: string; batchId?: number; sink?: InsertedArticle[] },
): Promise<StoredEntry> {
  const existing = await db
    .select({ id: article.id, title: article.title, rawText: article.rawText, summary: article.summary })
    .from(article)
    .where(eq(article.url, entry.url))
    .limit(1);
  const prior = existing[0];
  if (prior) {
    const saved = brokenScore(prior.title) + brokenScore(prior.rawText) + brokenScore(prior.summary);
    const fresh = brokenScore(entry.title) + brokenScore(entry.text) + brokenScore(entry.summary);
    if (saved > 0 && fresh < saved) await replaceArticleText(db, prior.id, entry);
    return { status: 'duplicate' };
  }
  if (!allowInsert) return { status: 'kept' };

  // Inherit the topic of any earlier article from the same source.
  const topicRow = await db
    .select({ topic: article.topic })
    .from(article)
    .where(eq(article.sourceId, sourceId))
    .limit(1);
  const topic = opts?.topic ?? topicRow[0]?.topic ?? null;

  const id = newId();
  const skimmed = entry.excerpts.length > 0;
  try {
    await sqliteOf(db).withTransactionAsync(async () => {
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
        lead: opts?.lead ?? false,
        batchId: opts?.batchId ?? null,
      });
      for (let i = 0; i < entry.excerpts.length; i++) {
        const piece = entry.excerpts[i];
        await db.insert(excerpt).values({
          id: `${id}-${i}`,
          articleId: id,
          text: piece.text,
          difficulty: piece.difficulty,
          glossJson: JSON.stringify({ hard: piece.hard }),
        });
      }
    });
  } catch (err) {
    if (!isUniqueConstraint(err)) throw err;
    return { status: 'duplicate' };
  }

  opts?.sink?.push({ id, url: entry.url, skimmed });
  return { status: 'added', id };
}

function isUniqueConstraint(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.includes('UNIQUE');
}

async function replaceArticleText(db: Db, id: string, entry: FeedEntry): Promise<void> {
  await db
    .update(article)
    .set({
      title: entry.title,
      author: entry.author,
      publishedAt: entry.publishedAt,
      rawText: entry.text,
      summary: entry.summary,
      difficulty: entry.difficulty,
      fetchedAt: Date.now(),
    })
    .where(eq(article.id, id));
  await db.delete(excerpt).where(eq(excerpt.articleId, id));
  for (let i = 0; i < entry.excerpts.length; i++) {
    const piece = entry.excerpts[i];
    await db.insert(excerpt).values({
      id: `${id}-${i}`,
      articleId: id,
      text: piece.text,
      difficulty: piece.difficulty,
      glossJson: JSON.stringify({ hard: piece.hard }),
    });
  }
}

const BOOK_AGENT = 'book-posts';
const BOOK_DAY_KEY = 'book_posts_day';
const BOOK_EACH = 5;

export interface BookPostResult {
  added: number;
  error: string | null;
}

let leading: Promise<BookPostResult> | null = null;

/**
 * Keeps the book newsletters stocked.
 * A previous launch used to set `lead_feeds_v1` and then clear the pin, so the
 * posts fell out of the ranked window and never loaded again. Success is now
 * "enough posts are stored", and a failed fetch is recorded instead of skipped.
 */
export function ensureBookPosts(
  db: Db,
  batchId?: number,
  sink?: InsertedArticle[],
): Promise<BookPostResult> {
  if (leading) return leading;
  leading = ensureBookPostsNow(db, batchId, sink).finally(() => {
    leading = null;
  });
  return leading;
}

export async function latestBookPostError(db: Db): Promise<string | null> {
  const run = await latestAgentRun(db, BOOK_AGENT);
  if (!run || run.status !== 'error') return null;
  return run.errorText;
}

async function ensureBookPostsNow(
  db: Db,
  batchId = Date.now(),
  sink?: InsertedArticle[],
): Promise<BookPostResult> {
  const startedAt = Date.now();
  const today = isoDate();
  const active: (typeof BOOK_FEEDS)[number][] = [];
  for (const feed of BOOK_FEEDS) {
    const existing = await db
      .select({ id: source.id, active: source.active })
      .from(source)
      .where(eq(source.id, feed.id))
      .limit(1);
    if (existing[0] && !existing[0].active) continue;
    if (!existing[0]) {
      await db.insert(source).values({
        id: feed.id,
        title: feed.title,
        feedUrl: feed.feedUrl,
        siteUrl: feed.siteUrl,
        addedBy: 'agent',
        active: true,
      });
    }
    active.push(feed);
  }

  const short: (typeof BOOK_FEEDS)[number][] = [];
  for (const feed of active) {
    if ((await visibleBookCount(db, feed.id)) < BOOK_EACH) short.push(feed);
  }
  const freshToday = (await getSetting(db, BOOK_DAY_KEY)) === today;
  if (!short.length && freshToday) return { added: 0, error: null };
  if (!(await isUnmetered())) {
    if (!short.length) return { added: 0, error: null };
    const error = 'Kitap yazıları alınamadı: Wi-Fi yok.';
    await recordAgentRun(db, {
      agent: BOOK_AGENT,
      startedAt,
      status: 'error',
      itemsIn: short.length,
      itemsOut: 0,
      errorText: error,
    });
    return { added: 0, error };
  }

  const targets = freshToday ? short : active;
  const problems: string[] = [];
  let added = 0;
  for (const feed of targets) {
    let entries: FeedEntry[];
    try {
      entries = await fetchFeed(feed.feedUrl);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'akış açılmadı';
      problems.push(`${feed.title} alınamadı (${detail}).`);
      continue;
    }
    if (!entries.length) {
      problems.push(`${feed.title}: akışta okunacak yazı çıkmadı.`);
      continue;
    }
    let room = BOOK_EACH;
    for (const entry of entries) {
      if (room <= 0) break;
      const stored = await storeEntry(db, feed.id, entry, true, { topic: 'literature', batchId, sink });
      if (stored.status === 'added') {
        added += 1;
        room -= 1;
      }
    }
  }

  const stillShort: string[] = [];
  for (const feed of active) {
    const visible = await visibleBookCount(db, feed.id);
    if (visible >= BOOK_EACH) continue;
    const fetched = targets.find((item) => item.id === feed.id);
    if (!fetched) {
      stillShort.push(feed.title);
      continue;
    }
    // A short feed is fine once every post it offered is stored.
    if (visible > 0 && !problems.some((line) => line.startsWith(feed.title))) continue;
    stillShort.push(feed.title);
  }

  if (!stillShort.length && !problems.length) await setSetting(db, BOOK_DAY_KEY, today);
  if (!sink) {
    // Same gate as the daily fetch: classify first, then keep this batch only
    // on rows the Okuma list returns with a readable excerpt.
    try {
      await prepareReadingFeed(db);
    } catch {
      // Language classification can wait for the next Wi-Fi pass.
    }
    const shown = await shownBatchIds(db, batchId);
    const skimmed = await idsWithExcerpt(db, shown);
    await retainShownBatch(
      db,
      batchId,
      shown.filter((id) => skimmed.has(id)),
    );
  }
  const error = stillShort.length
    ? problems.join(' ') || `${stillShort.join(', ')} için yeterli yazı yok.`
    : problems.join(' ') || null;
  await recordAgentRun(db, {
    agent: BOOK_AGENT,
    startedAt,
    status: error ? 'error' : 'ok',
    itemsIn: targets.length,
    itemsOut: added,
    errorText: error,
  });
  return { added, error };
}

async function visibleBookCount(db: Db, sourceId: string): Promise<number> {
  const rows = await db
    .select({ id: article.id })
    .from(article)
    .where(
      and(
        eq(article.sourceId, sourceId),
        notInArray(article.readState, ['dismissed', 'uninterested']),
        or(isNull(article.lang), ne(article.lang, 'en')),
      ),
    );
  return rows.length;
}

/** Fetches publications just added by discovery, so they reach Okuma the same day. */
export async function fetchSourceFeeds(
  db: Db,
  sources: { id: string; topicId: string | null }[],
): Promise<number> {
  const batchId = Date.now();
  for (const item of sources) {
    const rows = await db.select().from(source).where(eq(source.id, item.id)).limit(1);
    const row = rows[0];
    if (!row?.active) continue;
    let entries: FeedEntry[];
    try {
      entries = await fetchFeed(row.feedUrl);
    } catch {
      continue;
    }
    let room = MAX_PER_SOURCE;
    for (const entry of entries) {
      if (room <= 0) break;
      const stored = await storeEntry(db, row.id, entry, true, {
        batchId,
        ...(item.topicId ? { topic: item.topicId } : {}),
      });
      if (stored.status === 'added') room -= 1;
    }
  }
  try {
    await prepareReadingFeed(db);
  } catch {
    // Language classification can wait for the next Wi-Fi pass.
  }
  const shown = await shownBatchIds(db, batchId);
  const skimmed = await idsWithExcerpt(db, shown);
  const visible = shown.filter((id) => skimmed.has(id));
  await retainShownBatch(db, batchId, visible);
  return visible.length;
}
