import { eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import { countWords } from '../../lib/turkish';
import type { Db } from '../client';
import { entry, entryImage, ocrResult } from '../schema';

/** A photographed or finger-written page, plus the text the learner confirmed. */
export async function createCapturedEntry(
  db: Db,
  input: {
    source: 'scanned' | 'ink';
    imageUri: string;
    bodyTr: string;
    ocr: { provider: string; model: string | null; rawText: string } | null;
  },
): Promise<string> {
  const id = newId();
  const now = Date.now();
  const body = input.bodyTr.trim();
  const imageId = newId();

  await db.insert(entry).values({
    id,
    createdAt: now,
    updatedAt: now,
    bodyTr: body,
    source: input.source,
    wordCount: countWords(body),
    status: 'draft',
  });

  await db.insert(entryImage).values({
    id: imageId,
    entryId: id,
    localUri: input.imageUri,
    pageIndex: 0,
    capturedAt: now,
  });

  if (input.ocr?.rawText.trim()) {
    await db.insert(ocrResult).values({
      id: newId(),
      entryImageId: imageId,
      provider: input.ocr.provider,
      model: input.ocr.model,
      rawText: input.ocr.rawText,
      createdAt: now,
    });
  }

  return id;
}

export async function getEntryImageUri(db: Db, entryId: string): Promise<string | null> {
  const rows = await db
    .select({ uri: entryImage.localUri })
    .from(entryImage)
    .where(eq(entryImage.entryId, entryId))
    .limit(1);
  return rows[0]?.uri ?? null;
}
