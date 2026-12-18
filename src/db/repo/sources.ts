import { and, asc, eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import type { Db } from '../client';
import { article, source } from '../schema';

/** Same publication, whether the saved address is http, https, or has a trailing slash. */
export function feedKey(raw: string): string {
  let trimmed = raw.trim();
  if (trimmed.startsWith('feed/')) trimmed = trimmed.slice('feed/'.length);
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const path = url.pathname.replace(/\/$/, '') || '/';
    return `${host}${path}${url.search}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export type SourceRow = {
  id: string;
  title: string;
  feedUrl: string;
  active: boolean;
  addedBy: 'user' | 'agent';
  removable: boolean;
};

export async function listSources(db: Db): Promise<SourceRow[]> {
  const rows = await db.select().from(source).orderBy(asc(source.title));
  return rows
    .filter((row) => row.id !== 'social' && !row.id.startsWith('social:'))
    .map((row) => ({
    id: row.id,
    title: row.title,
    feedUrl: row.feedUrl,
    active: row.active,
    addedBy: row.addedBy,
    removable: row.id.startsWith('user:') || row.id.startsWith('found:'),
  }));
}

export async function setSourceActive(db: Db, id: string, active: boolean): Promise<void> {
  await db.update(source).set({ active }).where(eq(source.id, id));
}

/**
 * Insert a feed the learner or the finder added.
 * A source the learner switched off stays off when the finder sees it again.
 * The learner typing the same address turns it back on.
 */
export async function addSource(
  db: Db,
  input: { title: string; feedUrl: string; addedBy: 'user' | 'agent' },
): Promise<{ status: 'added' | 'enabled' | 'skipped' | 'exists'; id: string }> {
  const feedUrl = input.feedUrl.trim();
  const title = input.title.trim() || feedUrl;
  const key = feedKey(feedUrl);
  const rows = await db.select().from(source);
  const existing = rows.find((row) => feedKey(row.feedUrl) === key);
  if (existing) {
    if (!existing.active) {
      if (input.addedBy !== 'user') return { status: 'skipped', id: existing.id };
      await db.update(source).set({ active: true, title }).where(eq(source.id, existing.id));
      return { status: 'enabled', id: existing.id };
    }
    return { status: 'exists', id: existing.id };
  }
  const id = `${input.addedBy === 'user' ? 'user' : 'found'}:${newId()}`;
  await db.insert(source).values({
    id,
    title,
    feedUrl,
    addedBy: input.addedBy,
    active: true,
  });
  return { status: 'added', id };
}

export async function removeSource(db: Db, id: string): Promise<void> {
  if (!id.startsWith('user:') && !id.startsWith('found:')) return;
  // source.id is ON DELETE CASCADE. Detach bookmarks first so a removed
  // publication does not take the learner's saved articles with it.
  await db
    .update(article)
    .set({ sourceId: null })
    .where(and(eq(article.sourceId, id), eq(article.saved, true)));
  await db.delete(source).where(eq(source.id, id));
}
