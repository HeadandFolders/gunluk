import { and, asc, desc, eq, gt, inArray, notInArray, or, sql } from 'drizzle-orm';

import { newId } from '../../lib/id';
import { lowerTr } from '../../lib/turkish';
import { OPEN_LESSON_STATUSES } from '../../vocab/lesson-counts';
import type { Db } from '../client';
import { vocabItem, vocabLesson } from '../schema';
import { rememberPracticedWord } from './vocab';

export type LessonStatus = (typeof vocabLesson.$inferSelect)['status'];
export type CorrectionQueueStatus = (typeof vocabLesson.$inferSelect)['correctionStatus'];

export type LessonAssessment = 'correct' | 'partial' | 'incorrect';

export type LessonCorrection = {
  assessment: LessonAssessment;
  correctedSentence: string;
  mistakes: string;
  naturalness: string;
  comparison: string;
  alternative: string | null;
  targetWordUsage: string;
};

export type VocabLesson = typeof vocabLesson.$inferSelect & {
  correction: LessonCorrection | null;
};

export type LessonDraft = {
  word: string;
  partOfSpeech: string;
  englishMeaning: string;
  bilingualExplanation: string;
  pronunciation?: string | null;
  exampleTurkish: string;
  exampleEnglish: string;
  challengePrompt: string;
  referenceAnswer: string;
  correctionGuidance?: string | null;
};

const DAILY_CAP = 10;
const MAX_RETRIES = 6;
/** Lessons waiting to be practiced. The tutor must be able to open offline. */
export const LESSON_STOCK = 20;

export function lessonLemma(word: string): string {
  return lowerTr(word.trim().replace(/\s+/g, ' '));
}

function withCorrection(row: typeof vocabLesson.$inferSelect): VocabLesson {
  return { ...row, correction: parseCorrection(row.correctionJson) };
}

export function parseCorrection(raw: string | null): LessonCorrection | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LessonCorrection>;
    if (
      value.assessment !== 'correct' &&
      value.assessment !== 'partial' &&
      value.assessment !== 'incorrect'
    ) {
      return null;
    }
    if (typeof value.correctedSentence !== 'string' || !value.correctedSentence.trim()) return null;
    return {
      assessment: value.assessment,
      correctedSentence: value.correctedSentence.trim(),
      mistakes: textOrEmpty(value.mistakes),
      naturalness: textOrEmpty(value.naturalness),
      comparison: textOrEmpty(value.comparison),
      alternative: typeof value.alternative === 'string' && value.alternative.trim() ? value.alternative.trim() : null,
      targetWordUsage: textOrEmpty(value.targetWordUsage),
    };
  } catch {
    return null;
  }
}

function textOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function listByDate(db: Db, batchDate: string): Promise<VocabLesson[]> {
  const rows = await db
    .select()
    .from(vocabLesson)
    .where(eq(vocabLesson.batchDate, batchDate))
    .orderBy(asc(vocabLesson.position));
  return rows.map(withCorrection);
}

export async function countByDate(db: Db, batchDate: string): Promise<number> {
  const rows = await db
    .select({ id: vocabLesson.id })
    .from(vocabLesson)
    .where(eq(vocabLesson.batchDate, batchDate));
  return rows.length;
}

const OPEN_STATUS = OPEN_LESSON_STATUSES;

export async function countOpenLessons(db: Db): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(vocabLesson)
    .where(inArray(vocabLesson.status, [...OPEN_STATUS]));
  return Number(rows[0]?.n ?? 0);
}

/** Every vocab lesson row saved on the phone, finished or not. */
export async function countStoredLessons(db: Db): Promise<number> {
  const rows = await db.select({ n: sql<number>`count(*)` }).from(vocabLesson);
  return Number(rows[0]?.n ?? 0);
}

/** Lessons the learner has not finished, oldest first, from any day. */
export async function listOpenLessons(db: Db): Promise<VocabLesson[]> {
  const rows = await db
    .select()
    .from(vocabLesson)
    .where(inArray(vocabLesson.status, [...OPEN_STATUS]))
    .orderBy(asc(vocabLesson.createdAt), asc(vocabLesson.position));
  return rows.map(withCorrection);
}

export async function listReviewedLessons(db: Db, limit = 12): Promise<VocabLesson[]> {
  const rows = await db
    .select()
    .from(vocabLesson)
    .where(inArray(vocabLesson.status, ['answered', 'mastered']))
    .orderBy(desc(vocabLesson.lastReviewedAt))
    .limit(limit);
  return rows.map(withCorrection);
}

/** Every stored lesson, waiting ones first. */
export async function listLessons(db: Db): Promise<VocabLesson[]> {
  const rows = await db.select().from(vocabLesson).orderBy(asc(vocabLesson.createdAt));
  const open = new Set<string>(OPEN_STATUS);
  return rows
    .map(withCorrection)
    .sort((a, b) => Number(open.has(b.status)) - Number(open.has(a.status)) || a.createdAt - b.createdAt);
}

/** Lemmas already taught, plus words the learner has marked as known in review. */
export async function lemmasToAvoid(db: Db): Promise<Set<string>> {
  const [taught, known] = await Promise.all([
    db.select({ lemma: vocabLesson.lemma }).from(vocabLesson),
    db
      .select({ lemma: vocabItem.lemma })
      .from(vocabItem)
      .where(gt(vocabItem.timesSeen, 0)),
  ]);
  const avoid = new Set<string>();
  for (const row of taught) avoid.add(row.lemma);
  for (const row of known) avoid.add(lessonLemma(row.lemma));
  return avoid;
}

/**
 * Stores lessons that are not already on the phone.
 * With `stock`, filling stops once that many lessons are still waiting.
 * Otherwise a single day stops at the daily cap.
 */
export async function insertLessons(
  db: Db,
  batchDate: string,
  drafts: LessonDraft[],
  opts?: { stock?: number },
): Promise<number> {
  const avoid = await lemmasToAvoid(db);
  let saved = 0;

  for (const draft of drafts) {
    if (opts?.stock != null) {
      if ((await countOpenLessons(db)) >= opts.stock) break;
    } else if ((await countByDate(db, batchDate)) >= DAILY_CAP) {
      break;
    }
    const word = draft.word.trim().replace(/\s+/g, ' ');
    const lemma = lessonLemma(word);
    if (!word || !lemma || avoid.has(lemma)) continue;
    const position = await countByDate(db, batchDate);

    try {
      await db.insert(vocabLesson).values({
        id: newId(),
        word,
        lemma,
        partOfSpeech: draft.partOfSpeech,
        englishMeaning: draft.englishMeaning.trim(),
        bilingualExplanation: draft.bilingualExplanation.trim(),
        pronunciation: draft.pronunciation?.trim() || null,
        exampleTurkish: draft.exampleTurkish.trim(),
        exampleEnglish: draft.exampleEnglish.trim(),
        challengePrompt: draft.challengePrompt.trim(),
        referenceAnswer: draft.referenceAnswer.trim(),
        correctionGuidance: draft.correctionGuidance?.trim() || null,
        createdAt: Date.now(),
        batchDate,
        position,
        status: 'new',
        correctionStatus: 'not_submitted',
        retryCount: 0,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (/unique|constraint/i.test(message)) {
        avoid.add(lemma);
        continue;
      }
      throw err;
    }
    avoid.add(lemma);
    saved += 1;
  }

  return saved;
}

/** Keeps a typed answer on the phone before it is submitted. */
export async function saveDraft(db: Db, id: string, answer: string): Promise<void> {
  const rows = await db.select().from(vocabLesson).where(eq(vocabLesson.id, id)).limit(1);
  const row = rows[0];
  if (!row) return;
  if (row.status !== 'new' && row.status !== 'in_progress') return;
  if (!answer.trim() && row.status === 'new') return;
  await db
    .update(vocabLesson)
    .set({
      userAnswer: answer,
      status: 'in_progress',
      lastReviewedAt: Date.now(),
    })
    .where(and(eq(vocabLesson.id, id), inArray(vocabLesson.status, ['new', 'in_progress'])));
}

/**
 * Stores the submission first. The caller asks for a correction only after this returns.
 * A completed or in-flight correction is left alone.
 */
export async function submitAnswer(db: Db, id: string, answer: string): Promise<boolean> {
  const text = answer.trim();
  if (!text) return false;
  const rows = await db.select().from(vocabLesson).where(eq(vocabLesson.id, id)).limit(1);
  const row = rows[0];
  if (!row) return false;
  if (row.status === 'skipped' || row.status === 'mastered') return false;
  if (
    row.correctionStatus === 'pending' ||
    row.correctionStatus === 'processing' ||
    row.correctionStatus === 'completed'
  ) {
    return false;
  }

  await db
    .update(vocabLesson)
    .set({
      userAnswer: text,
      status: 'answered',
      submittedAt: Date.now(),
      correctionStatus: 'pending',
      correctionJson: null,
      retryCount: 0,
      lastAttemptAt: null,
      lastReviewedAt: Date.now(),
    })
    .where(eq(vocabLesson.id, id));
  await rememberPracticedWord(db, row.word, row.englishMeaning, row.createdAt);
  return true;
}

/** Sends the saved sentence for correction again, without asking the learner to retype. */
export async function requeueCorrection(db: Db, id: string): Promise<void> {
  await db
    .update(vocabLesson)
    .set({
      correctionStatus: 'pending',
      retryCount: 0,
      lastAttemptAt: null,
    })
    .where(
      and(
        eq(vocabLesson.id, id),
        inArray(vocabLesson.correctionStatus, ['pending', 'processing', 'failed']),
      ),
    );
}

/** Already known. This is not mastery; the word is simply not taught again. */
export async function skipLesson(db: Db, id: string): Promise<void> {
  await db
    .update(vocabLesson)
    .set({
      status: 'skipped',
      lastReviewedAt: Date.now(),
      correctionStatus: 'not_submitted',
      retryCount: 0,
    })
    .where(
      and(eq(vocabLesson.id, id), inArray(vocabLesson.status, ['new', 'in_progress'])),
    );
}

export async function masterLesson(db: Db, id: string): Promise<void> {
  await db
    .update(vocabLesson)
    .set({ status: 'mastered', lastReviewedAt: Date.now() })
    .where(and(eq(vocabLesson.id, id), eq(vocabLesson.status, 'answered')));
}

export async function resetStuckCorrections(db: Db): Promise<void> {
  await db
    .update(vocabLesson)
    .set({ correctionStatus: 'pending' })
    .where(eq(vocabLesson.correctionStatus, 'processing'));
}

export async function listQueuedCorrections(db: Db): Promise<VocabLesson[]> {
  const rows = await db
    .select()
    .from(vocabLesson)
    .where(
      and(
        eq(vocabLesson.status, 'answered'),
        or(eq(vocabLesson.correctionStatus, 'pending'), eq(vocabLesson.correctionStatus, 'failed')),
      ),
    )
    .orderBy(asc(vocabLesson.submittedAt));
  return rows.map(withCorrection).filter((row) => row.retryCount < MAX_RETRIES);
}

export async function claimCorrection(db: Db, id: string): Promise<VocabLesson | null> {
  const rows = await db.select().from(vocabLesson).where(eq(vocabLesson.id, id)).limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.correctionStatus !== 'pending' && row.correctionStatus !== 'failed') return null;
  if (row.retryCount >= MAX_RETRIES) return null;
  if (!row.userAnswer?.trim()) return null;

  await db
    .update(vocabLesson)
    .set({
      correctionStatus: 'processing',
      lastAttemptAt: Date.now(),
      retryCount: row.retryCount + 1,
    })
    .where(
      and(
        eq(vocabLesson.id, id),
        inArray(vocabLesson.correctionStatus, ['pending', 'failed']),
      ),
    );

  const claimed = await db.select().from(vocabLesson).where(eq(vocabLesson.id, id)).limit(1);
  const next = claimed[0];
  if (!next || next.correctionStatus !== 'processing') return null;
  return withCorrection(next);
}

export async function saveCorrection(db: Db, id: string, correction: LessonCorrection): Promise<void> {
  await db
    .update(vocabLesson)
    .set({
      correctionStatus: 'completed',
      correctionJson: JSON.stringify(correction),
      lastReviewedAt: Date.now(),
    })
    .where(and(eq(vocabLesson.id, id), notInArray(vocabLesson.correctionStatus, ['completed'])));
}

/**
 * A dropped connection should not use up the attempt budget.
 * A bad model answer does, and after several of those the row is marked failed.
 */
export async function releaseCorrection(
  db: Db,
  id: string,
  retryCount: number,
  kind: 'soft' | 'hard',
): Promise<void> {
  const exhausted = kind === 'hard' && retryCount >= MAX_RETRIES;
  await db
    .update(vocabLesson)
    .set({
      correctionStatus: exhausted ? 'failed' : 'pending',
      retryCount: kind === 'soft' ? Math.max(0, retryCount - 1) : retryCount,
    })
    .where(and(eq(vocabLesson.id, id), eq(vocabLesson.correctionStatus, 'processing')));
}
