import { and, asc, eq, ne, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { deathItem, deathRun, deathSeen, usedWord } from '../db/schema';
import { newId } from '../lib/id';

export type DeathKind = 'sentence' | 'paragraph';
export type DeathSource = 'reverso' | 'generated';
export type DeathPhase = 'prompt' | 'graded' | 'over';

export interface DeathGrade {
  mistakes: number;
  corrected: string;
  notes: string;
}

export interface DeathView {
  kind: DeathKind;
  mistakes: number;
  cleared: number;
  bestCleared: number;
  phase: DeathPhase;
  answer: string;
  grade: DeathGrade | null;
  item: {
    id: string;
    english: string;
    turkish: string | null;
    source: DeathSource;
  } | null;
}

const RUN_ID = 'current';
const MISTAKE_CAP = 10;

export async function listUsedWords(db: Db): Promise<string[]> {
  const rows = await db.select({ word: usedWord.word }).from(usedWord).orderBy(asc(usedWord.usedAt));
  return rows.map((row) => row.word);
}

export async function itemCount(db: Db, kind: DeathKind): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(deathItem)
    .where(eq(deathItem.kind, kind));
  return Number(rows[0]?.n ?? 0);
}

export async function unseenCount(db: Db, kind: DeathKind): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(deathItem)
    .where(
      and(
        eq(deathItem.kind, kind),
        sql`${deathItem.id} not in (select item_id from death_seen)`,
      ),
    );
  return Number(rows[0]?.n ?? 0);
}

export async function saveReverso(
  db: Db,
  pair: { word: string; english: string; turkish: string; sourceUrl: string },
): Promise<boolean> {
  const english = pair.english.replace(/\s+/g, ' ').trim();
  const word = pair.word.trim().toLowerCase();
  if (!english || !word) return false;
  try {
    await db.insert(deathItem).values({
      id: newId(),
      kind: 'sentence',
      english,
      turkish: pair.turkish.replace(/\s+/g, ' ').trim(),
      sourceWord: word,
      sourceUrl: pair.sourceUrl.trim(),
      source: 'reverso',
      fetchedAt: Date.now(),
    });
  } catch (err) {
    if (!unique(err)) throw err;
    return false;
  }
  await db
    .insert(usedWord)
    .values({ word, usedAt: Date.now() })
    .onConflictDoUpdate({ target: usedWord.word, set: { usedAt: Date.now() } });
  return true;
}

export async function saveGenerated(
  db: Db,
  kind: DeathKind,
  english: string,
): Promise<boolean> {
  const text = english.replace(/\s+/g, ' ').trim();
  if (!text) return false;
  try {
    await db.insert(deathItem).values({
      id: newId(),
      kind,
      english: text,
      turkish: null,
      sourceWord: null,
      sourceUrl: null,
      source: 'generated',
      fetchedAt: Date.now(),
    });
    return true;
  } catch (err) {
    if (!unique(err)) throw err;
    return false;
  }
}

/** Picks a stored prompt when the run is waiting and the pool was empty at launch. */
export async function attachIfIdle(db: Db): Promise<void> {
  const run = await mustRun(db);
  if (run.phase !== 'prompt' || run.itemId) return;
  const item = await pickItem(db, run.kind, run.lastItemId);
  if (!item) return;
  await markSeen(db, item.id);
  await db.update(deathRun).set({ itemId: item.id }).where(eq(deathRun.id, RUN_ID));
}

export async function loadDeath(db: Db): Promise<DeathView> {
  await ensureRun(db);
  const run = await mustRun(db);
  const item = run.itemId ? await readItem(db, run.itemId) : null;
  return {
    kind: run.kind,
    mistakes: run.mistakes,
    cleared: run.cleared,
    bestCleared: run.bestCleared,
    phase: run.phase,
    answer: run.answer ?? '',
    grade: parseGrade(run.gradeJson),
    item,
  };
}

export async function switchKind(db: Db, kind: DeathKind): Promise<void> {
  const run = await mustRun(db);
  if (run.phase === 'over') {
    await db.update(deathRun).set({ kind }).where(eq(deathRun.id, RUN_ID));
    return;
  }
  if (run.kind === kind && run.phase === 'prompt') return;
  await showNext(db, kind, run.itemId, run.bestCleared, run.mistakes, run.cleared);
}

export async function goNext(db: Db): Promise<void> {
  const run = await mustRun(db);
  if (run.phase !== 'graded') return;
  await showNext(db, run.kind, run.itemId, run.bestCleared, run.mistakes, run.cleared);
}

export async function restartRun(db: Db): Promise<void> {
  const run = await mustRun(db);
  await showNext(db, run.kind, run.itemId, run.bestCleared, 0, 0);
}

export async function recordGrade(db: Db, answer: string, grade: DeathGrade): Promise<void> {
  const run = await mustRun(db);
  if (run.phase !== 'prompt') return;
  const mistakes = Math.min(MISTAKE_CAP, run.mistakes + grade.mistakes);
  const cleared = run.cleared + 1;
  const over = mistakes >= MISTAKE_CAP;
  await db
    .update(deathRun)
    .set({
      mistakes,
      cleared,
      bestCleared: over ? Math.max(run.bestCleared, cleared) : run.bestCleared,
      phase: over ? 'over' : 'graded',
      answer: answer.trim(),
      gradeJson: JSON.stringify(grade),
    })
    .where(eq(deathRun.id, RUN_ID));
}

async function showNext(
  db: Db,
  kind: DeathKind,
  previousId: string | null,
  bestCleared: number,
  mistakes: number,
  cleared: number,
): Promise<void> {
  const item = await pickItem(db, kind, previousId);
  if (item) await markSeen(db, item.id);
  await db
    .update(deathRun)
    .set({
      kind,
      mistakes,
      cleared,
      bestCleared,
      phase: 'prompt',
      itemId: item?.id ?? null,
      answer: null,
      gradeJson: null,
      lastItemId: previousId,
    })
    .where(eq(deathRun.id, RUN_ID));
}

async function ensureRun(db: Db): Promise<void> {
  const rows = await db.select({ id: deathRun.id }).from(deathRun).where(eq(deathRun.id, RUN_ID)).limit(1);
  if (rows[0]) return;
  const item = await pickItem(db, 'sentence', null);
  if (item) await markSeen(db, item.id);
  await db.insert(deathRun).values({
    id: RUN_ID,
    mistakes: 0,
    cleared: 0,
    bestCleared: 0,
    phase: 'prompt',
    kind: 'sentence',
    itemId: item?.id ?? null,
    answer: null,
    gradeJson: null,
    lastItemId: null,
  });
}

async function mustRun(db: Db) {
  await ensureRun(db);
  const rows = await db.select().from(deathRun).where(eq(deathRun.id, RUN_ID)).limit(1);
  const run = rows[0];
  if (!run) throw new Error('death run missing');
  return run;
}

async function pickItem(db: Db, kind: DeathKind, avoidId: string | null) {
  const unseen = await db
    .select()
    .from(deathItem)
    .where(
      and(
        eq(deathItem.kind, kind),
        sql`${deathItem.id} not in (select item_id from death_seen)`,
        avoidId ? ne(deathItem.id, avoidId) : undefined,
      ),
    )
    .orderBy(asc(deathItem.fetchedAt))
    .limit(1);
  if (unseen[0]) return unseen[0];

  const seen = await db
    .select({ item: deathItem })
    .from(deathItem)
    .innerJoin(deathSeen, eq(deathSeen.itemId, deathItem.id))
    .where(and(eq(deathItem.kind, kind), avoidId ? ne(deathItem.id, avoidId) : undefined))
    .orderBy(asc(deathSeen.seenAt))
    .limit(1);
  return seen[0]?.item ?? null;
}

async function readItem(db: Db, id: string) {
  const rows = await db
    .select({
      id: deathItem.id,
      english: deathItem.english,
      turkish: deathItem.turkish,
      source: deathItem.source,
    })
    .from(deathItem)
    .where(eq(deathItem.id, id))
    .limit(1);
  return rows[0] ?? null;
}

async function markSeen(db: Db, itemId: string): Promise<void> {
  await db
    .insert(deathSeen)
    .values({ itemId, seenAt: Date.now() })
    .onConflictDoUpdate({ target: deathSeen.itemId, set: { seenAt: Date.now() } });
}

function parseGrade(raw: string | null): DeathGrade | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DeathGrade>;
    if (typeof parsed.corrected !== 'string' || typeof parsed.mistakes !== 'number') return null;
    return {
      mistakes: parsed.mistakes,
      corrected: parsed.corrected,
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
  } catch {
    return null;
  }
}

function unique(err: unknown): boolean {
  const message = err instanceof Error ? err.message : '';
  return /unique|constraint/i.test(message);
}
