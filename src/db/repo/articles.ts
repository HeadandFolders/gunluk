import { and, asc, desc, eq, gt, inArray, isNull, like, ne, notInArray, or, sql } from 'drizzle-orm';

import { BOOK_SOURCE_IDS } from '../../agents/book-sources';
import { restorePlainText, type FeedEntry } from '../../corpus/extract';
import { isThreadsUrl } from '../../lib/threads';
import { foldTr } from '../../lib/turkish';
import type { Db } from '../client';
import { suggestionQueries } from './suggestions';
import { article, excerpt, interest, source } from '../schema';

/** Newly discovered publications stay visible for a week, then join normal ranking. */
const FRESH_SOURCE_MS = 7 * 24 * 60 * 60 * 1000;

export type ReadState = (typeof article.$inferSelect)['readState'];

export interface ArticleListItem {
  id: string;
  title: string;
  url: string;
  sourceTitle: string | null;
  sourceId: string | null;
  topic: string | null;
  difficulty: string | null;
  readState: ReadState;
  liked: boolean;
  /** Bookmark. Not the same column as readState. */
  saved: boolean;
  preview: string | null;
  batchId: number | null;
  /** Set only when this article belongs to the newest visible fetch. */
  fresh: boolean;
}

/** What Okuma actually shows. English, dismissed, and uninterested rows do not count. */
export function visibleInFeed() {
  return and(
    notInArray(article.readState, ['dismissed', 'uninterested']),
    or(isNull(article.lang), ne(article.lang, 'en')),
  );
}

/** Newest fetch that still has a visible article. Null until the first such fetch. */
export async function latestVisibleBatch(db: Db): Promise<number | null> {
  const rows = await db
    .select({ batchId: article.batchId })
    .from(article)
    .where(and(visibleInFeed(), sql`${article.batchId} IS NOT NULL`))
    .orderBy(desc(article.batchId))
    .limit(1);
  return rows[0]?.batchId ?? null;
}

/** Ids from this batch that the current Okuma list actually returns. */
export async function shownBatchIds(db: Db, batchId: number): Promise<string[]> {
  const listed = await listArticles(db);
  return [...new Set(listed.filter((row) => row.batchId === batchId).map((row) => row.id))];
}

/**
 * Leaves the highlight on the previous batch when `visibleIds` is empty.
 * Otherwise only those rows keep this batch id.
 */
export async function retainShownBatch(
  db: Db,
  batchId: number,
  visibleIds: readonly string[],
): Promise<void> {
  if (!visibleIds.length) {
    await db.update(article).set({ batchId: null }).where(eq(article.batchId, batchId));
    return;
  }
  await db
    .update(article)
    .set({ batchId: null })
    .where(and(eq(article.batchId, batchId), notInArray(article.id, [...visibleIds])));
}

export interface Topic {
  id: string;
  label: string;
}

export interface ExcerptView {
  id: string;
  text: string;
  difficulty: string | null;
  hard: string[];
}

export async function listTopics(db: Db): Promise<Topic[]> {
  const rows = await db
    .select({ id: interest.topicId, label: interest.label })
    .from(interest)
    .where(eq(interest.active, true))
    .orderBy(desc(interest.weight));
  return rows.filter((r): r is Topic => r.id !== null && !r.id.startsWith('user:'));
}

export async function listArticles(
  db: Db,
  filter: { topic?: string | null; saved?: boolean } = {},
  limit = 80,
  pinLead = false,
): Promise<ArticleListItem[]> {
  // Kaydedilenler is the bookmark column only. Language, rank, and read_state
  // decide the main feed; they must not hide a saved article.
  if (filter.saved) {
    const rows = await selectArticles(db)
      .where(eq(article.saved, true))
      .orderBy(desc(article.publishedAt), desc(article.fetchedAt))
      .limit(limit);
    const latest = await latestVisibleBatch(db);
    return rows.map((row) => {
      const item = toListItem(row);
      return latest != null && item.batchId === latest ? { ...item, fresh: true } : item;
    });
  }

  const conditions = [
    // Same rule as a new-article notice: hidden English and swiped-away rows do not count.
    visibleInFeed(),
  ];
  if (filter.topic) conditions.push(eq(article.topic, filter.topic));

  const rows = await selectArticles(db)
    .where(and(...conditions))
    // Unread first, then the live interest weight (swipes train this), then
    // the original curator score, then newest. Weight is a subquery so two
    // interest rows for one topic cannot duplicate the article.
    .orderBy(
      sql`${article.readState} = 'read'`,
      sql`(SELECT MAX(weight) FROM interest WHERE topic_id = ${article.topic}) DESC`,
      desc(article.relevanceScore),
      desc(article.publishedAt),
    )
    .limit(limit);

  // The ranked window is capped. Book posts and publications found this week
  // are loaded beside it so a cold start cannot drop them off the end.
  const feature = !filter.topic && !filter.saved;
  const bookRows = feature
    ? await selectArticles(db)
        .where(and(...conditions, inArray(article.sourceId, BOOK_SOURCE_IDS)))
        .orderBy(desc(article.publishedAt))
        .limit(10)
    : [];
  const freshRows = feature
    ? await selectArticles(db)
        .where(
          and(
            ...conditions,
            like(article.sourceId, 'found:%'),
            gt(article.fetchedAt, Date.now() - FRESH_SOURCE_MS),
          ),
        )
        .orderBy(desc(article.publishedAt))
        .limit(8)
    : [];

  const showLead = pinLead && feature;
  const lead = showLead
    ? (
        await selectArticles(db).where(
          and(eq(article.lead, true), notInArray(article.readState, ['dismissed', 'uninterested'])),
        )
      ).sort(
        (a, b) =>
          (a.sourceTitle ?? '').localeCompare(b.sourceTitle ?? '', 'tr') ||
          (b.publishedAt ?? 0) - (a.publishedAt ?? 0),
      )
    : [];
  const leadIds = new Set(lead.map((row) => row.id));
  const bookIds = new Set(bookRows.map((row) => row.id));
  const freshIds = new Set(freshRows.map((row) => row.id));
  const held = new Set([...leadIds, ...bookIds, ...freshIds]);
  const readable = rows.filter((row) => !held.has(row.id)).map(toListItem);

  const threads = readable.filter((row) => isThreadsUrl(row.url));
  const rest = readable.filter((row) => !isThreadsUrl(row.url));
  const books = bookRows.filter((row) => !leadIds.has(row.id)).map(toListItem);
  const fresh = freshRows
    .filter((row) => !leadIds.has(row.id) && !bookIds.has(row.id))
    .map(toListItem);
  const ordered =
    filter.topic || filter.saved
      ? [...threads, ...rest]
      : [...threads, ...books, ...fresh, ...promoteMatches(rest, await suggestionQueries(db))];
  const latest = await latestVisibleBatch(db);
  const listed = lead.length ? [...lead.map(toListItem), ...ordered] : ordered;
  if (latest == null) return listed;
  return listed.map((row) => (row.batchId === latest ? { ...row, fresh: true } : row));
}

function selectArticles(db: Db) {
  return db
    .select({
      id: article.id,
      title: article.title,
      url: article.url,
      sourceTitle: source.title,
      sourceId: article.sourceId,
      topic: article.topic,
      difficulty: article.difficulty,
      readState: article.readState,
      liked: article.liked,
      saved: article.saved,
      publishedAt: article.publishedAt,
      batchId: article.batchId,
      // The publication's standfirst. Null when the piece opens with newsletter
      // boilerplate, in which case the feed shows the title alone.
      preview: article.summary,
    })
    .from(article)
    .leftJoin(source, eq(source.id, article.sourceId));
}

function toListItem(row: {
  id: string;
  title: string;
  url: string;
  sourceTitle: string | null;
  sourceId: string | null;
  topic: string | null;
  difficulty: string | null;
  readState: ReadState;
  liked: boolean;
  saved: boolean;
  preview: string | null;
  batchId: number | null;
}): ArticleListItem {
  return {
    id: row.id,
    title: restorePlainText(row.title),
    url: row.url,
    sourceTitle: row.sourceTitle,
    sourceId: row.sourceId,
    topic: row.topic,
    difficulty: row.difficulty,
    readState: row.readState,
    liked: row.liked,
    saved: row.saved,
    preview: row.preview ? restorePlainText(row.preview) : null,
    batchId: row.batchId,
    fresh: false,
  };
}

/** Drops the one-time pin after the reader has seen that feed. */
export async function clearLead(db: Db): Promise<void> {
  await db.update(article).set({ lead: false }).where(eq(article.lead, true));
}

export async function getArticle(db: Db, id: string) {
  const rows = await db
    .select({
      id: article.id,
      title: article.title,
      author: article.author,
      url: article.url,
      publishedAt: article.publishedAt,
      rawText: article.rawText,
      summary: article.summary,
      topic: article.topic,
      difficulty: article.difficulty,
      readState: article.readState,
      liked: article.liked,
      saved: article.saved,
      sourceTitle: source.title,
    })
    .from(article)
    .leftJoin(source, eq(source.id, article.sourceId))
    .where(eq(article.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return undefined;

  const excerpts = await db
    .select()
    .from(excerpt)
    .where(eq(excerpt.articleId, id))
    .orderBy(asc(excerpt.id));

  return {
    ...row,
    title: restorePlainText(row.title),
    author: row.author ? restorePlainText(row.author) : null,
    rawText: row.rawText ? restorePlainText(row.rawText) : null,
    summary: row.summary ? restorePlainText(row.summary) : null,
    excerpts: excerpts.map<ExcerptView>((e) => ({
      id: e.id,
      text: restorePlainText(e.text),
      difficulty: e.difficulty,
      hard: parseHard(e.glossJson).map(restorePlainText),
    })),
  };
}

export type ArticleDetail = NonNullable<Awaited<ReturnType<typeof getArticle>>>;

export async function setReadState(db: Db, id: string, readState: ReadState): Promise<void> {
  await db.update(article).set({ readState }).where(eq(article.id, id));
}

/** Bookmark. Does not change read_state, except clearing a legacy 'saved' value. */
export async function setArticleSaved(db: Db, id: string, saved: boolean): Promise<void> {
  await db.update(article).set({ saved }).where(eq(article.id, id));
  if (!saved) {
    await db
      .update(article)
      .set({ readState: 'new' })
      .where(and(eq(article.id, id), eq(article.readState, 'saved')));
  }
}

/**
 * Rewrites the stored text of an article the feed already has.
 * The id, bookmark, and read state stay. A refresh must not mint a new row.
 */
export async function replaceArticleText(db: Db, id: string, entry: FeedEntry): Promise<void> {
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

/**
 * Record that this article was worth reading, or take that back.
 * The article stays in the feed; its topic ranks higher (or lower again) afterwards.
 * Returns the new liked state.
 */
export async function toggleLike(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .select({ topic: article.topic, liked: article.liked })
    .from(article)
    .where(eq(article.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return false;

  const next = !row.liked;
  await db.update(article).set({ liked: next }).where(eq(article.id, id));

  if (!row.topic) return next;
  await db
    .update(interest)
    .set({
      weight: next
        ? sql`MIN(${WEIGHT_CEILING}, ${interest.weight} + ${LIKE_STEP})`
        : sql`MAX(${WEIGHT_FLOOR}, ${interest.weight} - ${LIKE_STEP})`,
    })
    .where(eq(interest.topicId, row.topic));
  return next;
}

/** How much one "uninterested" swipe lowers that topic's recommender weight. */
const UNINTERESTED_STEP = 0.1;
/** How much one like, or one accepted share, raises that topic's recommender weight. */
const LIKE_STEP = 0.1;

/** Raise a topic once. Sharing the same URL again does not call this. */
export async function raiseTopicWeight(db: Db, topicId: string): Promise<void> {
  await db
    .update(interest)
    .set({
      weight: sql`MIN(${WEIGHT_CEILING}, ${interest.weight} + ${LIKE_STEP})`,
    })
    .where(eq(interest.topicId, topicId));
}
const WEIGHT_FLOOR = 0.05;
/** Headroom above the strongest seed weight (1.0) so likes can still reorder topics. */
const WEIGHT_CEILING = 1.5;

/**
 * Hide an article and teach the recommender that its topic is less wanted.
 * The article leaves the feed; later articles in the same topic rank lower.
 */
export async function markUninterested(db: Db, id: string): Promise<void> {
  const rows = await db
    .select({ topic: article.topic, liked: article.liked })
    .from(article)
    .where(eq(article.id, id))
    .limit(1);
  const topic = rows[0]?.topic ?? null;
  const wasLiked = rows[0]?.liked ?? false;

  await db
    .update(article)
    .set({ readState: 'uninterested', liked: false })
    .where(eq(article.id, id));

  if (!topic) return;
  // Drop the like bump as well, so a rejected article does not keep boosting its topic.
  const drop = UNINTERESTED_STEP + (wasLiked ? LIKE_STEP : 0);
  await db
    .update(interest)
    .set({
      weight: sql`MAX(${WEIGHT_FLOOR}, ${interest.weight} - ${drop})`,
    })
    .where(eq(interest.topicId, topic));
}

/** Pull articles that mention a user topic ahead of the others, without dropping the rest. */
function promoteMatches(rows: ArticleListItem[], queries: string[]): ArticleListItem[] {
  const folded = queries.map((q) => foldTr(q)).filter((q) => q.length >= 3);
  if (!folded.length) return rows;
  const hit = (row: ArticleListItem) => {
    const hay = foldTr(`${row.title} ${row.preview ?? ''}`);
    return folded.some((q) => hay.includes(q));
  };
  const lift = (list: ArticleListItem[]) => [...list.filter(hit), ...list.filter((row) => !hit(row))];
  return [...lift(rows.filter((row) => row.readState !== 'read')), ...lift(rows.filter((row) => row.readState === 'read'))];
}

function parseHard(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as { hard?: unknown };
    return Array.isArray(parsed.hard) ? parsed.hard.filter((w) => typeof w === 'string') : [];
  } catch {
    return [];
  }
}
