import { and, asc, desc, eq, isNull, ne, notInArray, or, sql } from 'drizzle-orm';

import { restorePlainText } from '../../corpus/extract';
import { isThreadsUrl } from '../../lib/threads';
import { foldTr } from '../../lib/turkish';
import type { Db } from '../client';
import { suggestionQueries } from './suggestions';
import { article, excerpt, interest, source } from '../schema';

export type ReadState = (typeof article.$inferSelect)['readState'];

export interface ArticleListItem {
  id: string;
  title: string;
  url: string;
  sourceTitle: string | null;
  topic: string | null;
  difficulty: string | null;
  readState: ReadState;
  liked: boolean;
  preview: string | null;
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
): Promise<ArticleListItem[]> {
  const conditions = [
    notInArray(article.readState, ['dismissed', 'uninterested']),
    // Pure English is marked during the Wi-Fi feed pass. Null still shows until then.
    or(isNull(article.lang), ne(article.lang, 'en')),
  ];
  if (filter.topic) conditions.push(eq(article.topic, filter.topic));
  if (filter.saved) conditions.push(eq(article.readState, 'saved'));

  const rows = await db
    .select({
      id: article.id,
      title: article.title,
      url: article.url,
      sourceTitle: source.title,
      topic: article.topic,
      difficulty: article.difficulty,
      readState: article.readState,
      liked: article.liked,
      // The publication's standfirst. Null when the piece opens with newsletter
      // boilerplate, in which case the feed shows the title alone.
      preview: article.summary,
    })
    .from(article)
    .leftJoin(source, eq(source.id, article.sourceId))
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

  const readable = rows.map((row) => ({
    ...row,
    title: restorePlainText(row.title),
    preview: row.preview ? restorePlainText(row.preview) : null,
  }));

  const threads = readable.filter((row) => isThreadsUrl(row.url));
  const rest = readable.filter((row) => !isThreadsUrl(row.url));
  if (filter.topic || filter.saved) return [...threads, ...rest];
  return [...threads, ...promoteMatches(rest, await suggestionQueries(db))];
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
