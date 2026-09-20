import { eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import { isoDate } from '../../lib/turkish';
import type { Db } from '../client';
import { prompt, type Prompt } from '../schema';

export async function getPromptsFor(db: Db, date = isoDate()): Promise<Prompt[]> {
  return db.select().from(prompt).where(eq(prompt.scheduledFor, date));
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
