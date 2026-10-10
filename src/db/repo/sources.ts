import { asc, eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import type { Db } from '../client';
import { source } from '../schema';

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

/** Insert a feed the learner or the finder added. An existing URL is turned back on. */
export async function addSource(
  db: Db,
  input: { title: string; feedUrl: string; addedBy: 'user' | 'agent' },
): Promise<'added' | 'enabled'> {
  const feedUrl = input.feedUrl.trim();
  const title = input.title.trim() || feedUrl;
  const existing = await db.select().from(source).where(eq(source.feedUrl, feedUrl)).limit(1);
  if (existing[0]) {
    await db.update(source).set({ active: true, title }).where(eq(source.id, existing[0].id));
    return 'enabled';
  }
  const prefix = input.addedBy === 'user' ? 'user' : 'found';
  await db.insert(source).values({
    id: `${prefix}:${newId()}`,
    title,
    feedUrl,
    addedBy: input.addedBy,
    active: true,
  });
  return 'added';
}

export async function removeSource(db: Db, id: string): Promise<void> {
  if (!id.startsWith('user:') && !id.startsWith('found:')) return;
  await db.delete(source).where(eq(source.id, id));
}
