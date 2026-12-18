import { and, asc, eq, ne, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { deathItem, deathPrep, deathRun, deathSeen, usedWord } from '../db/schema';
import { newId } from '../lib/id';

export type DeathKind = 'sentence' | 'paragraph';
export type DeathSource = 'reverso' | 'tatoeba' | 'generated';
export type DeathPhase = 'lobby' | 'prompt' | 'graded' | 'over';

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
  /** Stored items of this mode that no finished session has used. */
  ready: number;
  /** Available items under each side of the mode switch. */
  saved: Record<DeathKind, number>;
}

export const READY_MIN = 20;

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

/** Items stored for this mode that have not been used in a finished session. */
export async function readyCount(db: Db, kind: DeathKind): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(deathItem)
    .where(
      and(
        eq(deathItem.kind, kind),
        sql`${deathItem.id} not in (select item_id from death_seen where spent = 1)`,
      ),
    );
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

export async function hasSentence(db: Db, kind: DeathKind, english: string): Promise<boolean> {
  const text = english.replace(/\s+/g, ' ').trim();
  if (!text) return false;
  const rows = await db
    .select({ id: deathItem.id })
    .from(deathItem)
    .where(and(eq(deathItem.kind, kind), eq(deathItem.english, text)))
    .limit(1);
  return Boolean(rows[0]);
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

export async function saveTatoeba(
  db: Db,
  pair: { engId: number; english: string; turkish: string },
): Promise<boolean> {
  const english = pair.english.replace(/\s+/g, ' ').trim();
  const turkish = pair.turkish.replace(/\s+/g, ' ').trim();
  if (!english || !turkish) return false;
  try {
    await db.insert(deathItem).values({
      id: newId(),
      kind: 'sentence',
      english,
      turkish,
      sourceWord: null,
      sourceUrl: `https://tatoeba.org/en/sentences/show/${pair.engId}`,
      source: 'tatoeba',
      fetchedAt: Date.now(),
    });
    return true;
  } catch (err) {
    if (!unique(err)) throw err;
    return false;
  }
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

export async function loadDeath(db: Db): Promise<DeathView> {
  await ensureRun(db);
  let run = await mustRun(db);
  const opened = run.itemId ? await readItem(db, run.itemId) : null;
  // A prompt or grade with no sentence cannot be played. A round that just
  // started has a sentence, and must stay on that sentence.
  if ((run.phase === 'prompt' || run.phase === 'graded') && !opened) {
    await sendToLobby(db, run.kind, run.bestCleared);
    run = await mustRun(db);
  }
  const item = run.itemId ? (opened?.id === run.itemId ? opened : await readItem(db, run.itemId)) : null;
  return {
    kind: run.kind,
    mistakes: run.mistakes,
    cleared: run.cleared,
    bestCleared: run.bestCleared,
    phase: run.phase,
    answer: run.answer ?? '',
    grade: parseGrade(run.gradeJson),
    item,
    ready: await readyCount(db, run.kind),
    saved: {
      sentence: await readyCount(db, 'sentence'),
      paragraph: await readyCount(db, 'paragraph'),
    },
  };
}

/**
 * Starts a run for the selected mode.
 * Refuses, and leaves the player on the lobby, when fewer than 20 items are ready.
 */
export async function startRun(db: Db): Promise<boolean> {
  let run = await mustRun(db);
  if (run.phase !== 'lobby' && run.phase !== 'over') {
    const opened = run.itemId ? await readItem(db, run.itemId) : null;
    if (opened) return false;
    await sendToLobby(db, run.kind, run.bestCleared);
    run = await mustRun(db);
  }
  const ready = await readyCount(db, run.kind);
  if (ready < READY_MIN) {
    await sendToLobby(db, run.kind, run.bestCleared);
    return false;
  }
  await db.delete(deathSeen).where(eq(deathSeen.spent, 0));
  const item = await pickItem(db, run.kind, null);
  if (!item || (await readyCount(db, run.kind)) < READY_MIN) {
    await sendToLobby(db, run.kind, run.bestCleared);
    return false;
  }
  await markSeen(db, item.id);
  await db
    .update(deathRun)
    .set({
      kind: run.kind,
      mistakes: 0,
      cleared: 0,
      bestCleared: run.bestCleared,
      phase: 'prompt',
      itemId: item.id,
      answer: null,
      gradeJson: null,
      lastItemId: null,
    })
    .where(eq(deathRun.id, RUN_ID));
  return true;
}

export async function switchKind(db: Db, kind: DeathKind): Promise<void> {
  const run = await mustRun(db);
  if (run.phase !== 'lobby' && run.phase !== 'over') return;
  if (run.kind === kind && run.phase === 'lobby') return;
  if (run.phase === 'over') await spendSession(db);
  await sendToLobby(db, kind, run.bestCleared);
}

export async function goNext(db: Db): Promise<void> {
  const run = await mustRun(db);
  if (run.phase !== 'graded') return;
  await showNext(db, run.kind, run.itemId, run.bestCleared, run.mistakes, run.cleared);
}

export async function returnToLobby(db: Db): Promise<void> {
  const run = await mustRun(db);
  if (run.phase === 'over') await spendSession(db);
  await sendToLobby(db, run.kind, run.bestCleared);
}

export async function recordGrade(db: Db, answer: string, grade: DeathGrade): Promise<void> {
  const run = await mustRun(db);
  if (run.phase !== 'prompt') return;
  const mistakes = Math.min(MISTAKE_CAP, run.mistakes + grade.mistakes);
  const cleared = run.cleared + 1;
  const over = mistakes >= MISTAKE_CAP;
  if (over) await spendSession(db);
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
  if (!item) {
    await sendToLobby(db, kind, bestCleared);
    return;
  }
  await markSeen(db, item.id);
  await db
    .update(deathRun)
    .set({
      kind,
      mistakes,
      cleared,
      bestCleared,
      phase: 'prompt',
      itemId: item.id,
      answer: null,
      gradeJson: null,
      lastItemId: previousId,
    })
    .where(eq(deathRun.id, RUN_ID));
}

async function sendToLobby(db: Db, kind: DeathKind, bestCleared: number): Promise<void> {
  await db
    .update(deathRun)
    .set({
      kind,
      phase: 'lobby',
      mistakes: 0,
      cleared: 0,
      bestCleared,
      itemId: null,
      answer: null,
      gradeJson: null,
      lastItemId: null,
    })
    .where(eq(deathRun.id, RUN_ID));
}

async function spendSession(db: Db): Promise<void> {
  await db.update(deathSeen).set({ spent: 1 }).where(eq(deathSeen.spent, 0));
}

async function ensureRun(db: Db): Promise<void> {
  const rows = await db.select({ id: deathRun.id }).from(deathRun).where(eq(deathRun.id, RUN_ID)).limit(1);
  if (rows[0]) return;
  await db.insert(deathRun).values({
    id: RUN_ID,
    mistakes: 0,
    cleared: 0,
    bestCleared: 0,
    phase: 'lobby',
    kind: 'sentence',
    itemId: null,
    answer: null,
    gradeJson: null,
    lastItemId: null,
    preparing: 0,
  });
}

/** In-process lock. A killed run leaves this at 1 until the next launch clears it. */
export async function setPreparing(db: Db, on: boolean): Promise<void> {
  await ensureRun(db);
  await db.update(deathRun).set({ preparing: on ? 1 : 0 }).where(eq(deathRun.id, RUN_ID));
}

export async function clearPreparing(db: Db): Promise<void> {
  await setPreparing(db, false);
}

export interface PrepMode {
  added: number;
  running: boolean;
  error: string | null;
  complete: boolean;
}

export async function writePrepMode(db: Db, kind: DeathKind, mode: PrepMode): Promise<void> {
  const row = {
    kind,
    added: mode.added,
    running: mode.running ? 1 : 0,
    error: mode.error,
    complete: mode.complete ? 1 : 0,
  };
  await db
    .insert(deathPrep)
    .values(row)
    .onConflictDoUpdate({
      target: deathPrep.kind,
      set: { added: row.added, running: row.running, error: row.error, complete: row.complete },
    });
}

export async function readPrepModes(db: Db): Promise<Record<DeathKind, PrepMode>> {
  const modes = blankPrepModes();
  const rows = await db.select().from(deathPrep);
  for (const row of rows) {
    if (row.kind !== 'sentence' && row.kind !== 'paragraph') continue;
    modes[row.kind] = {
      added: row.added,
      running: row.running === 1,
      error: row.error,
      complete: row.complete === 1,
    };
  }
  return modes;
}

/** A killed process must not leave a run looking active, or a success flash stuck on screen. */
export async function clearStalePrep(db: Db): Promise<void> {
  await db.delete(deathPrep).where(eq(deathPrep.running, 1));
  await db.delete(deathPrep).where(eq(deathPrep.complete, 1));
  await db.delete(deathPrep).where(sql`${deathPrep.error} is not null`);
}

export async function clearPrepMode(db: Db, kind: DeathKind): Promise<void> {
  await db.delete(deathPrep).where(eq(deathPrep.kind, kind));
}

export function blankPrepModes(): Record<DeathKind, PrepMode> {
  return {
    sentence: { added: 0, running: false, error: null, complete: false },
    paragraph: { added: 0, running: false, error: null, complete: false },
  };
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
    .where(
      and(
        eq(deathItem.kind, kind),
        eq(deathSeen.spent, 0),
        avoidId ? ne(deathItem.id, avoidId) : undefined,
      ),
    )
    .orderBy(asc(deathSeen.seenAt))
    .limit(1);
  if (seen[0]?.item) return seen[0].item;

  const ready = await db
    .select()
    .from(deathItem)
    .where(
      and(
        eq(deathItem.kind, kind),
        sql`${deathItem.id} not in (select item_id from death_seen where spent = 1)`,
        avoidId ? ne(deathItem.id, avoidId) : undefined,
      ),
    )
    .orderBy(asc(deathItem.fetchedAt))
    .limit(1);
  return ready[0] ?? null;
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
    .values({ itemId, seenAt: Date.now(), spent: 0 })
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
