import { desc, eq, inArray, ne, sql } from 'drizzle-orm';

import seedFile from '../../../assets/game_words_seed.json';
import { validateNoun, type NounDraft, type ValidNoun } from '../../game/validate';
import type { Db } from '../client';
import { gameRun, gameWordRun, gameWords } from '../schema';

type SeedRow = {
  english: string;
  turkish_primary: string;
  turkish_alternates?: string[];
  pos?: string;
};

const BUNDLED_SEED = seedFile as SeedRow[];
export type GameWordSource = 'seed' | 'llm';

export type GameWordRow = {
  id: string;
  english: string;
  turkishPrimary: string;
  turkishAlternates: string;
  pos: string;
};

const INSERT_CHUNK = 40;

function logReject(english: string, turkish: string, reason: string): void {
  console.warn(`[guess] reject noun ${reason}: english="${english}" turkish="${turkish}"`);
}

export async function countGameWords(db: Db): Promise<number> {
  const rows = await db.select({ n: sql<number>`count(*)` }).from(gameWords);
  return Number(rows[0]?.n ?? 0);
}

/** Load the bundled JSON when the table is still empty. Existing rows are left alone. */
export async function seedGameWords(db: Db): Promise<number> {
  if ((await countGameWords(db)) > 0) return 0;
  const drafts: NounDraft[] = BUNDLED_SEED.map((row) => ({
    english: row.english,
    turkish: row.turkish_primary,
    alternates: row.turkish_alternates ?? [],
    pos: row.pos ?? 'noun',
  }));
  const saved = await saveGameNouns(db, drafts, 'seed');
  return saved.inserted;
}

export type SaveNounsResult = { inserted: number; rejected: number; returned: number };

/** Validate and insert nouns. Duplicates and bad rows are logged and skipped. */
export async function saveGameNouns(
  db: Db,
  drafts: NounDraft[],
  source: GameWordSource,
): Promise<SaveNounsResult> {
  const existing = await db
    .select({ english: gameWords.english, turkish: gameWords.turkishPrimary })
    .from(gameWords);
  const english = new Set(existing.map((row) => row.english));
  const turkish = new Set(existing.map((row) => row.turkish));
  const { fresh, rejected } = collectNouns(drafts, english, turkish);
  if (fresh.length) {
    const now = Date.now();
    for (let i = 0; i < fresh.length; i += INSERT_CHUNK) {
      const slice = fresh.slice(i, i + INSERT_CHUNK).map((noun) => ({
        id: noun.english,
        english: noun.english,
        turkishPrimary: noun.turkish,
        turkishAlternates: JSON.stringify(noun.alternates),
        pos: noun.pos,
        source,
        createdAt: now,
      }));
      await db.insert(gameWords).values(slice).onConflictDoNothing();
    }
  }
  return { inserted: fresh.length, rejected, returned: drafts.length };
}

function collectNouns(
  drafts: NounDraft[],
  english: Set<string>,
  turkish: Set<string>,
): { fresh: ValidNoun[]; rejected: number } {
  const fresh: ValidNoun[] = [];
  let rejected = 0;
  for (const draft of drafts) {
    const result = validateNoun(draft);
    if (!result.ok) {
      rejected++;
      logReject(draft.english, draft.turkish, result.reason);
      continue;
    }
    for (const alt of result.rejectedAlternates) {
      logReject(result.noun.english, alt.value, alt.reason);
    }
    if (english.has(result.noun.english) || turkish.has(result.noun.turkish)) {
      rejected++;
      logReject(result.noun.english, result.noun.turkish, 'duplicate');
      continue;
    }
    english.add(result.noun.english);
    turkish.add(result.noun.turkish);
    fresh.push(result.noun);
  }
  return { fresh, rejected };
}

export async function listGameWordRows(db: Db): Promise<GameWordRow[]> {
  return db
    .select({
      id: gameWords.id,
      english: gameWords.english,
      turkishPrimary: gameWords.turkishPrimary,
      turkishAlternates: gameWords.turkishAlternates,
      pos: gameWords.pos,
    })
    .from(gameWords);
}

export async function startGuessRun(db: Db): Promise<string> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await db.insert(gameRun).values({ id, startedAt: Date.now() });
  return id;
}

/** Word ids used in the previous 4 runs. The current run is not included. */
export async function recentWordIds(db: Db, currentRunId: string): Promise<Set<string>> {
  const runs = await db
    .select({ id: gameRun.id })
    .from(gameRun)
    .where(ne(gameRun.id, currentRunId))
    .orderBy(desc(gameRun.startedAt))
    .limit(4);
  if (!runs.length) return new Set();
  const uses = await db
    .select({ wordId: gameWordRun.wordId })
    .from(gameWordRun)
    .where(inArray(gameWordRun.runId, runs.map((run) => run.id)));
  return new Set(uses.map((row) => row.wordId));
}

export async function markWordUsed(db: Db, wordId: string, runId: string): Promise<void> {
  await db.insert(gameWordRun).values({ wordId, runId }).onConflictDoNothing();
}

export async function listGameEnglish(db: Db): Promise<string[]> {
  const rows = await db.select({ english: gameWords.english }).from(gameWords).where(eq(gameWords.pos, 'noun'));
  return rows.map((row) => row.english);
}
