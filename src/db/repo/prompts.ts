import { and, asc, desc, eq, gte, isNotNull, isNull } from 'drizzle-orm';

import { newId } from '../../lib/id';
import { isoDate } from '../../lib/turkish';
import type { Db } from '../client';
import { prompt, type Prompt } from '../schema';

/** Today's unanswered set. Answered and swiped-away questions stay out. */
export async function getPromptsFor(db: Db, date = isoDate()): Promise<Prompt[]> {
  return db
    .select()
    .from(prompt)
    .where(and(eq(prompt.scheduledFor, date), eq(prompt.disliked, false), isNull(prompt.usedEntryId)))
    .orderBy(asc(prompt.id));
}

export async function getPrompt(db: Db, id: string): Promise<Prompt | undefined> {
  const rows = await db.select().from(prompt).where(eq(prompt.id, id)).limit(1);
  return rows[0];
}

export async function createPrompt(
  db: Db,
  init: {
    textTr: string;
    textNative?: string | null;
    scheduledFor?: string;
    rationale?: string | null;
    origin?: Prompt['origin'];
  },
): Promise<string> {
  const id = newId();
  await db.insert(prompt).values({
    id,
    textTr: init.textTr,
    textNative: init.textNative ?? null,
    scheduledFor: init.scheduledFor ?? isoDate(),
    rationale: init.rationale ?? null,
    origin: init.origin ?? 'user',
  });
  return id;
}

export async function markPromptUsed(db: Db, id: string, entryId: string): Promise<void> {
  await db.update(prompt).set({ usedEntryId: entryId }).where(eq(prompt.id, id));
}

/** Prompts the learner has not answered and has not swiped away, oldest schedule first. */
export async function listUnusedPrompts(db: Db): Promise<Prompt[]> {
  return db
    .select()
    .from(prompt)
    .where(and(isNull(prompt.usedEntryId), eq(prompt.disliked, false)))
    .orderBy(asc(prompt.scheduledFor));
}

/** Questions the learner swiped away, newest schedule first. */
export async function listDislikedPrompts(db: Db, limit = 12): Promise<Prompt[]> {
  return db
    .select()
    .from(prompt)
    .where(eq(prompt.disliked, true))
    .orderBy(desc(prompt.scheduledFor))
    .limit(limit);
}

export async function dislikePrompt(db: Db, id: string): Promise<void> {
  await db.update(prompt).set({ disliked: true }).where(eq(prompt.id, id));
}

export async function listDislikedPromptTexts(db: Db): Promise<string[]> {
  const rows = await db
    .select({ textTr: prompt.textTr })
    .from(prompt)
    .where(eq(prompt.disliked, true));
  return rows.map((row) => row.textTr);
}

export async function listAnsweredPromptTexts(db: Db): Promise<string[]> {
  const rows = await db
    .select({ textTr: prompt.textTr })
    .from(prompt)
    .where(isNotNull(prompt.usedEntryId));
  return rows.map((row) => row.textTr);
}

/** Unused prompts scheduled on or after `from` (YYYY-MM-DD). */
export async function listUnusedFrom(db: Db, from: string): Promise<Prompt[]> {
  return db
    .select()
    .from(prompt)
    .where(and(isNull(prompt.usedEntryId), eq(prompt.disliked, false), gte(prompt.scheduledFor, from)))
    .orderBy(asc(prompt.scheduledFor));
}

export async function reschedulePrompt(db: Db, id: string, scheduledFor: string): Promise<void> {
  await db.update(prompt).set({ scheduledFor }).where(eq(prompt.id, id));
}

export async function updatePrompt(
  db: Db,
  id: string,
  textTr: string,
  textNative: string,
): Promise<void> {
  const tr = textTr.trim();
  if (!tr) return;
  await db
    .update(prompt)
    .set({ textTr: tr, textNative: textNative.trim() || null, origin: 'user' })
    .where(eq(prompt.id, id));
}

export async function deletePrompt(db: Db, id: string): Promise<void> {
  await db.delete(prompt).where(eq(prompt.id, id));
}
