import { and, desc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm';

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
        source: sql`CASE WHEN ${vocabItem.source} = 'manual' THEN 'manual' WHEN ${vocabItem.source} = 'lesson' THEN 'article' ELSE ${vocabItem.source} END`,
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

/** A sentence the learner actually submitted for this word. */
async function practicedLessons(db: Db) {
  const rows = await db
    .select({
      word: vocabLesson.word,
      lemma: vocabLesson.lemma,
      gloss: vocabLesson.englishMeaning,
      createdAt: vocabLesson.createdAt,
      userAnswer: vocabLesson.userAnswer,
    })
    .from(vocabLesson)
    .where(inArray(vocabLesson.status, ['answered', 'mastered']));
  return rows.filter((row) => Boolean(row.userAnswer?.trim()));
}

/** Puts one practiced word on the Kelime list. Does not pull a word forward after "Biliyorum". */
export async function rememberPracticedWord(
  db: Db,
  word: string,
  gloss: string,
  createdAt: number,
): Promise<void> {
  const form = word.trim().replace(/\s+/g, ' ');
  const meaning = gloss.trim().replace(/\s+/g, ' ');
  const lemma = lowerTr(form);
  if (!lemma || !meaning) return;

  const now = Date.now();
  await db
    .insert(vocabItem)
    .values({
      id: newId(),
      lemma,
      surfaceForm: form,
      gloss: meaning,
      source: 'lesson',
      timesSeen: 0,
      nextReviewAt: now,
      createdAt,
    })
    .onConflictDoUpdate({
      target: vocabItem.lemma,
      set: {
        gloss: sql`CASE WHEN ${vocabItem.gloss} IS NULL OR length(trim(${vocabItem.gloss})) = 0 THEN ${meaning} ELSE ${vocabItem.gloss} END`,
        surfaceForm: sql`CASE WHEN ${vocabItem.surfaceForm} IS NULL OR length(trim(${vocabItem.surfaceForm})) = 0 THEN ${form} ELSE ${vocabItem.surfaceForm} END`,
        nextReviewAt: sql`CASE WHEN ${vocabItem.timesSeen} = 0 THEN ${now} ELSE ${vocabItem.nextReviewAt} END`,
        createdAt: sql`COALESCE(${vocabItem.createdAt}, ${createdAt})`,
      },
    });
}

/**
 * Prepared lessons stay off Kelime until the learner submits a sentence.
 * A later lookup in Okuma is stored as its own word and is not removed here.
 */
async function syncPracticedWords(db: Db): Promise<Set<string>> {
  const lessons = await practicedLessons(db);
  const lemmas = new Set<string>();
  for (const lesson of lessons) {
    lemmas.add(lesson.lemma);
    try {
      await rememberPracticedWord(db, lesson.word, lesson.gloss, lesson.createdAt);
    } catch {
      // One row must not hide the words already practiced.
    }
  }

  const copied = await db
    .select({ id: vocabItem.id, lemma: vocabItem.lemma })
    .from(vocabItem)
    .where(eq(vocabItem.source, 'lesson'));
  for (const row of copied) {
    if (!lemmas.has(row.lemma)) {
      await db.delete(vocabItem).where(eq(vocabItem.id, row.id));
    }
  }
  return lemmas;
}

function belongsOnList(
  source: VocabCard['source'],
  lemma: string,
  practiced: Set<string>,
): boolean {
  if (source === 'manual' || source === 'article') return true;
  return practiced.has(lemma);
}

/** Words the learner practiced, looked up, or added, and that are due. */
export async function listDueVocab(db: Db): Promise<VocabCard[]> {
  let practiced = new Set<string>();
  try {
    practiced = await syncPracticedWords(db);
  } catch {
    practiced = new Set((await practicedLessons(db).catch(() => [])).map((row) => row.lemma));
  }

  const now = Date.now();
  const rows = await db
    .select()
    .from(vocabItem)
    .orderBy(desc(vocabItem.createdAt), desc(vocabItem.id));

  return rows.flatMap((row) => {
    if (!belongsOnList(row.source, row.lemma, practiced)) return [];
    const gloss = row.gloss?.trim();
    if (!gloss) return [];
    if (row.nextReviewAt != null && row.nextReviewAt > now) return [];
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

/** How many of those words are waiting for a later review. */
export async function scheduledVocabCount(db: Db): Promise<number> {
  const practiced = new Set((await practicedLessons(db)).map((row) => row.lemma));
  const rows = await db
    .select({ lemma: vocabItem.lemma, source: vocabItem.source, gloss: vocabItem.gloss })
    .from(vocabItem)
    .where(and(isNotNull(vocabItem.gloss), gt(vocabItem.nextReviewAt, Date.now())));
  return rows.filter(
    (row) => Boolean(row.gloss?.trim()) && belongsOnList(row.source, row.lemma, practiced),
  ).length;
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
