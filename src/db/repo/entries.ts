import { desc, eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import { countWords, foldTr } from '../../lib/turkish';
import type { Db } from '../client';
import { entry, type Entry } from '../schema';

export async function listEntries(db: Db, limit = 200): Promise<Entry[]> {
  return db.select().from(entry).orderBy(desc(entry.createdAt)).limit(limit);
}

export async function getEntry(db: Db, id: string): Promise<Entry | undefined> {
  const rows = await db.select().from(entry).where(eq(entry.id, id)).limit(1);
  return rows[0];
}

export async function createEntry(
  db: Db,
  init: { bodyTr?: string; source?: Entry['source']; promptId?: string | null } = {},
): Promise<string> {
  const id = newId();
  const now = Date.now();
  const body = init.bodyTr ?? '';

  await db.insert(entry).values({
    id,
    createdAt: now,
    updatedAt: now,
    bodyTr: body,
    source: init.source ?? 'typed',
    promptId: init.promptId ?? null,
    wordCount: countWords(body),
    status: 'draft',
  });

  return id;
}

export async function updateEntryBody(db: Db, id: string, bodyTr: string): Promise<void> {
  await db
    .update(entry)
    .set({ bodyTr, wordCount: countWords(bodyTr), updatedAt: Date.now() })
    .where(eq(entry.id, id));
}

/** The learner's own-language note. Empty clears it. Does not change the Turkish word count. */
export async function updateEntryNative(db: Db, id: string, bodyNative: string): Promise<void> {
  const text = bodyNative.trim();
  await db
    .update(entry)
    .set({ bodyNative: text ? bodyNative : null, updatedAt: Date.now() })
    .where(eq(entry.id, id));
}

export async function setEntryStatus(db: Db, id: string, status: Entry['status']): Promise<void> {
  await db.update(entry).set({ status, updatedAt: Date.now() }).where(eq(entry.id, id));
}

export async function deleteEntry(db: Db, id: string): Promise<void> {
  await db.delete(entry).where(eq(entry.id, id));
}

/**
 * Diacritic-insensitive search, done in JS rather than SQL.
 *
 * SQLite's LIKE is ASCII-only, so it cannot match "gunluk" against "günlük" —
 * exactly the query a learner types. Filtering in JS is correct and fast enough
 * for a personal journal; if this ever holds tens of thousands of entries,
 * replace it with an FTS5 table over a pre-folded column.
 */
export async function searchEntries(db: Db, query: string, limit = 200): Promise<Entry[]> {
  const rows = await listEntries(db, limit);
  const needle = foldTr(query).trim();
  if (!needle) return rows;
  return rows.filter((row) => foldTr(row.bodyTr).includes(needle));
}
