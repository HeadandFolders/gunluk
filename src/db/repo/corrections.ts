import { desc, eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import type { LocatedItem } from '../../correct/align';
import type { Db } from '../client';
import { correction, correctionItem, type CorrectionItem } from '../schema';

export type Correction = typeof correction.$inferSelect;

/** Entries that already have a review, so the journal can open that page. */
export async function listCorrectedEntryIds(db: Db): Promise<Set<string>> {
  const rows = await db.select({ entryId: correction.entryId }).from(correction);
  return new Set(rows.map((row) => row.entryId));
}

export async function getLatestCorrection(
  db: Db,
  entryId: string,
): Promise<{ correction: Correction; items: CorrectionItem[] } | null> {
  const rows = await db
    .select()
    .from(correction)
    .where(eq(correction.entryId, entryId))
    .orderBy(desc(correction.createdAt))
    .limit(1);

  const head = rows[0];
  if (!head) return null;

  const items = await db
    .select()
    .from(correctionItem)
    .where(eq(correctionItem.correctionId, head.id));

  return { correction: head, items: items.sort((a, b) => a.spanStart - b.spanStart) };
}

export async function saveCorrection(
  db: Db,
  input: {
    entryId: string;
    provider: string;
    model: string | null;
    correctedText: string;
    overallNote: string | null;
    items: LocatedItem[];
  },
): Promise<string> {
  const id = newId();

  await db.insert(correction).values({
    id,
    entryId: input.entryId,
    provider: input.provider,
    model: input.model,
    correctedText: input.correctedText,
    overallNote: input.overallNote,
    createdAt: Date.now(),
  });

  if (input.items.length) {
    await db.insert(correctionItem).values(
      input.items.map((item) => ({
        id: newId(),
        correctionId: id,
        spanStart: item.spanStart,
        spanEnd: item.spanEnd,
        original: item.original,
        replacement: item.replacement,
        category: item.category,
        severity: item.severity,
        explanation: item.explanation,
        accepted: null,
      })),
    );
  }

  return id;
}

export async function setItemAccepted(
  db: Db,
  itemId: string,
  accepted: boolean | null,
): Promise<void> {
  await db.update(correctionItem).set({ accepted }).where(eq(correctionItem.id, itemId));
}

export async function deleteCorrections(db: Db, entryId: string): Promise<void> {
  await db.delete(correction).where(eq(correction.entryId, entryId));
}
