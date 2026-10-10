import { and, desc, eq, gt, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';

import { newId } from '../../lib/id';
import { lowerTr } from '../../lib/turkish';
import type { Db } from '../client';
import { vocabItem, vocabLesson } from '../schema';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days until the next review after each "I know this" swipe. */
const INTERVALS = [1, 3, 7, 21, 45];

export type VocabCard = {
  id: string;
  phrase: string;
  gloss: string;
  source: 'correction' | 'article' | 'manual' | 'lesson';
  timesSeen: number;
};

/** Previously saved English gloss for this surface form, if any. */
export async function getStoredGloss(db: Db, lemma: string): Promise<string | null> {
  const rows = await db
    .select({ gloss: vocabItem.gloss })
    .from(vocabItem)
    .where(eq(vocabItem.lemma, lemma))
    .limit(1);
  const gloss = rows[0]?.gloss?.trim();
  return gloss ? gloss : null;
}

/**
 * Remember a gloss and put the word in the review queue.
 * A word already scheduled for later stays on that date.
 * A meaning the learner typed themselves is left alone.
 */
export async function saveGloss(
  db: Db,
  lemma: string,
  gloss: string,
  surface?: string,
): Promise<void> {
  const meaning = gloss.trim();
  if (!lemma || !meaning) return;
  const form = (surface ?? lemma).trim() || lemma;
  const now = Date.now();

  await db
    .insert(vocabItem)
    .values({
      id: newId(),
      lemma,
      surfaceForm: form,
      gloss: meaning,
      source: 'article',
      timesSeen: 0,
      nextReviewAt: now,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: vocabItem.lemma,
      set: {
        gloss: sql`CASE WHEN ${vocabItem.source} = 'manual' AND ${vocabItem.gloss} IS NOT NULL THEN ${vocabItem.gloss} ELSE ${meaning} END`,
        surfaceForm: sql`CASE WHEN ${vocabItem.source} = 'manual' THEN ${vocabItem.surfaceForm} ELSE ${form} END`,
        nextReviewAt: sql`COALESCE(${vocabItem.nextReviewAt}, ${now})`,
      },
    });
}

/** A word or phrase the learner typed, with the English they gave it. */
export async function addPhrase(db: Db, phrase: string, gloss: string): Promise<boolean> {
  const form = phrase.trim().replace(/\s+/g, ' ');
  const meaning = gloss.trim().replace(/\s+/g, ' ');
  const lemma = lowerTr(form);
  if (lemma.length < 1 || meaning.length < 1) return false;

  const now = Date.now();
  await db
    .insert(vocabItem)
    .values({
      id: newId(),
      lemma,
      surfaceForm: form,
      gloss: meaning,
      source: 'manual',
      timesSeen: 0,
      nextReviewAt: now,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: vocabItem.lemma,
      set: {
        surfaceForm: form,
        gloss: meaning,
        source: 'manual',
        nextReviewAt: now,
      },
    });
  return true;
}

/**
 * Puts a Günün kelimesi into the Kelime list. A word already saved there
 * keeps its gloss and review date.
 */
export async function rememberLessonWord(
  db: Db,
  word: string,
  gloss: string,
  createdAt: number,
): Promise<void> {
  const form = word.trim().replace(/\s+/g, ' ');
  const meaning = gloss.trim().replace(/\s+/g, ' ');
  const lemma = lowerTr(form);
  if (!lemma || !meaning) return;

  await db
    .insert(vocabItem)
    .values({
      id: newId(),
      lemma,
      surfaceForm: form,
      gloss: meaning,
      source: 'lesson',
      timesSeen: 0,
      nextReviewAt: Date.now(),
      createdAt,
    })
    .onConflictDoNothing({ target: vocabItem.lemma });
}

/** Copies daily-lesson words that are not yet in the Kelime list. */
export async function syncLessonWords(db: Db): Promise<void> {
  const lessons = await db
    .select({
      word: vocabLesson.word,
      gloss: vocabLesson.englishMeaning,
      createdAt: vocabLesson.createdAt,
    })
    .from(vocabLesson);
  for (const lesson of lessons) {
    await rememberLessonWord(db, lesson.word, lesson.gloss, lesson.createdAt);
  }
}

/** Words and phrases that are due, including ones never reviewed. */
export async function listDueVocab(db: Db): Promise<VocabCard[]> {
  const rows = await db
    .select()
    .from(vocabItem)
    .where(
      and(
        isNotNull(vocabItem.gloss),
        or(isNull(vocabItem.nextReviewAt), lte(vocabItem.nextReviewAt, Date.now())),
      ),
    )
    .orderBy(desc(vocabItem.createdAt), desc(vocabItem.id));

  return rows.flatMap((row) => {
    const gloss = row.gloss?.trim();
    if (!gloss) return [];
    return [
      {
        id: row.id,
        phrase: row.surfaceForm?.trim() || row.lemma,
        gloss,
        source: row.source,
        timesSeen: row.timesSeen,
      },
    ];
  });
}

/** How many items are waiting for a later review. */
export async function scheduledVocabCount(db: Db): Promise<number> {
  const rows = await db
    .select({ id: vocabItem.id })
    .from(vocabItem)
    .where(and(isNotNull(vocabItem.gloss), gt(vocabItem.nextReviewAt, Date.now())));
  return rows.length;
}

/**
 * The learner swiped "I know this".
 * The first swipe comes back tomorrow; later swipes wait longer.
 */
/**
 * A short fix the learner accepted. Long rewrites stay out of the deck.
 * Missing it brings the card back to the front of the queue.
 */
export async function rememberCorrection(
  db: Db,
  phrase: string,
  gloss: string | null,
  entryId: string,
): Promise<void> {
  const form = phrase.trim().replace(/\s+/g, ' ');
  const words = form.split(/\s+/);
  if (form.length < 2 || form.length > 48 || words.length > 4) return;
  const lemma = lowerTr(form);
  const meaning = (gloss?.trim() || form).replace(/\s+/g, ' ').slice(0, 160);
  const now = Date.now();

  await db
    .insert(vocabItem)
    .values({
      id: newId(),
      lemma,
      surfaceForm: form,
      gloss: meaning,
      firstSeenEntryId: entryId,
      source: 'correction',
      timesSeen: 0,
      nextReviewAt: now,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: vocabItem.lemma,
      set: {
        gloss: sql`CASE WHEN ${vocabItem.source} = 'manual' AND ${vocabItem.gloss} IS NOT NULL THEN ${vocabItem.gloss} ELSE ${meaning} END`,
        surfaceForm: sql`CASE WHEN ${vocabItem.source} = 'manual' THEN ${vocabItem.surfaceForm} ELSE ${form} END`,
        source: sql`CASE WHEN ${vocabItem.source} = 'manual' THEN 'manual' ELSE 'correction' END`,
        firstSeenEntryId: sql`COALESCE(${vocabItem.firstSeenEntryId}, ${entryId})`,
        timesSeen: 0,
        nextReviewAt: now,
      },
    });
}

export async function markKnown(db: Db, id: string): Promise<void> {
  const rows = await db.select().from(vocabItem).where(eq(vocabItem.id, id)).limit(1);
  const row = rows[0];
  if (!row) return;

  // A null date is a word saved before reviews existed. Treat that swipe as the first.
  const reviews = row.nextReviewAt == null ? 0 : row.timesSeen;
  const days = INTERVALS[Math.min(reviews, INTERVALS.length - 1)] ?? 45;
  await db
    .update(vocabItem)
    .set({
      timesSeen: reviews + 1,
      nextReviewAt: Date.now() + days * DAY_MS,
    })
    .where(eq(vocabItem.id, id));
}
