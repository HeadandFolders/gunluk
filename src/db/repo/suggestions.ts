import { desc, eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import { foldTr } from '../../lib/turkish';
import type { Db } from '../client';
import { interest, shareSignal } from '../schema';

/** High enough to outrank seeded topics once a Turkish article matches. */
const USER_WEIGHT = 1.4;

export interface Suggestion {
  id: string;
  label: string;
  queryTr: string | null;
}

export function looksTurkish(text: string): boolean {
  return /[çğıöşüı]/i.test(text);
}

function topicIdFor(label: string): string {
  const slug = foldTr(label)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `user:${slug || 'konu'}`;
}

export async function listSuggestions(db: Db): Promise<Suggestion[]> {
  const rows = await db.select().from(interest).orderBy(desc(interest.weight));
  return rows
    .filter((row) => row.active && row.topicId?.startsWith('user:'))
    .map((row) => ({ id: row.id, label: row.label, queryTr: row.queryTr }));
}

/** How many recent shares still move the feed and the Gemini prompt. */
export const ACTIVE_SHARE_COUNT = 5;

export type ActiveShare = {
  id: string;
  url: string;
  title: string | null;
  excerpt: string | null;
  queryTr: string | null;
  topicId: string | null;
  createdAt: number;
};

/** Newest done shares. Pending and error rows stay outside this window. */
export async function latestDoneShares(db: Db, limit = ACTIVE_SHARE_COUNT): Promise<ActiveShare[]> {
  const rows = await db
    .select({
      id: shareSignal.id,
      url: shareSignal.url,
      title: shareSignal.title,
      excerpt: shareSignal.excerpt,
      queryTr: shareSignal.queryTr,
      topicId: shareSignal.topicId,
      createdAt: shareSignal.createdAt,
    })
    .from(shareSignal)
    .where(eq(shareSignal.status, 'done'))
    .orderBy(desc(shareSignal.createdAt))
    .limit(limit);
  return rows;
}

/** Turkish phrases of the latest done shares. Older phrases no longer lift articles. */
export async function suggestionQueries(db: Db): Promise<string[]> {
  const rows = await latestDoneShares(db);
  return rows
    .map((row) => row.queryTr?.trim() ?? '')
    .filter((query) => query.length >= 3);
}

/** Every URL the learner has shared, so a recommended article cannot be one of them. */
export async function sharedUrls(db: Db): Promise<string[]> {
  const rows = await db.select({ url: shareSignal.url }).from(shareSignal);
  return rows.map((row) => row.url);
}

/** Remember a topic the user is excited about. The label is what they typed. */
export async function addSuggestion(db: Db, raw: string): Promise<Suggestion | null> {
  const label = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (label.length < 2) return null;

  const topicId = topicIdFor(label);
  const existing = await db.select().from(interest).where(eq(interest.topicId, topicId)).limit(1);
  const queryTr = looksTurkish(label) ? label : null;

  if (existing[0]) {
    await db
      .update(interest)
      .set({ active: true, label, weight: USER_WEIGHT, queryTr: existing[0].queryTr ?? queryTr })
      .where(eq(interest.id, existing[0].id));
    return { id: existing[0].id, label, queryTr: existing[0].queryTr ?? queryTr };
  }

  const id = newId();
  await db.insert(interest).values({
    id,
    label,
    weight: USER_WEIGHT,
    active: true,
    topicId,
    queryTr,
  });
  return { id, label, queryTr };
}

export async function setSuggestionQuery(db: Db, id: string, queryTr: string): Promise<void> {
  const query = queryTr.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!query) return;
  await db.update(interest).set({ queryTr: query }).where(eq(interest.id, id));
}

export async function removeSuggestion(db: Db, id: string): Promise<void> {
  await db.delete(interest).where(eq(interest.id, id));
}

export async function suggestionsMissingTurkish(db: Db): Promise<Suggestion[]> {
  const rows = await listSuggestions(db);
  return rows.filter((row) => !row.queryTr?.trim());
}
