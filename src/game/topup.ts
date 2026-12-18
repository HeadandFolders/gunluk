import { isUnmetered, isWifi } from '../agents/wifi';
import type { Db } from '../db/client';
import { countGameWords, listGameEnglish, saveGameNouns } from '../db/repo/game-words';
import { getSetting, setSetting } from '../db/repo/settings';
import { isoDate } from '../lib/turkish';
import { openRouterChat, openRouterSettings } from '../translate/openrouter';

import {
  DAILY_TOPUP_COUNT,
  emptyReport,
  enqueueTopup,
  executeTopup,
  topupPrompt,
  type TopupIO,
  type TopupReport,
} from './topup-job';

const LAST_TOPUP_KEY = 'game_words_last_topup';
const RUNNING_KEY = 'game_words_seed_running';

export type { TopupReport };

type SeedUi = { seq: number; running: boolean; note: string | null };

let runningDepth = 0;
let noteSeq = 0;
let note: string | null = null;
let bootCleared = false;
const listeners = new Set<(ui: SeedUi) => void>();

function seedUi(): SeedUi {
  return { seq: noteSeq, running: runningDepth > 0, note };
}

function emitSeedUi(): void {
  const ui = seedUi();
  for (const listener of listeners) listener(ui);
}

/** Live running flag for the start-screen button. Includes the daily top-up. */
export function subscribeSeedRun(listener: (ui: SeedUi) => void): () => void {
  listeners.add(listener);
  listener(seedUi());
  return () => listeners.delete(listener);
}

/** A killed run must not leave the button stuck on the next launch. */
export async function resetStuckSeedRun(db: Db): Promise<void> {
  if (bootCleared || runningDepth > 0) return;
  bootCleared = true;
  await setSetting(db, RUNNING_KEY, '0');
}

async function trackRun<T>(db: Db, manual: boolean, job: () => Promise<T>): Promise<T> {
  await resetStuckSeedRun(db);
  runningDepth += 1;
  emitSeedUi();
  try {
    await setSetting(db, RUNNING_KEY, '1');
    const value = await job();
    const next = value instanceof Object && 'inserted' in value ? noteFor(value as TopupReport, manual) : null;
    if (next) {
      noteSeq += 1;
      note = next;
    }
    return value;
  } catch (error) {
    noteSeq += 1;
    note = 'Eklenemedi';
    throw error;
  } finally {
    runningDepth = Math.max(0, runningDepth - 1);
    if (runningDepth === 0) await setSetting(db, RUNNING_KEY, '0').catch(() => undefined);
    emitSeedUi();
  }
}

function noteFor(report: TopupReport, manual: boolean): string | null {
  if (report.skipped === 'already-today') return null;
  if (report.skipped === 'wifi') return manual ? 'Wi-Fi yok' : null;
  if (report.skipped === 'no-model') return 'Anahtar yok';
  if (report.skipped === 'full') return 'Dolu';
  return `+${report.inserted}`;
}

async function liveIO(db: Db): Promise<TopupIO> {
  const [wifi, lastDate, wordCount, known, settings] = await Promise.all([
    isWifi(),
    getSetting(db, LAST_TOPUP_KEY),
    countGameWords(db),
    listGameEnglish(db),
    openRouterSettings(db),
  ]);
  return {
    today: isoDate(),
    wifi,
    wordCount,
    lastDate,
    hasModel: settings != null,
    known,
    setLastDate: (day) => setSetting(db, LAST_TOPUP_KEY, day),
    ask: (count, sample) =>
      openRouterChat(db, {
        maxTokens: Math.min(4000, count * 80 + 200),
        messages: [
          {
            role: 'system',
            content: 'You list English-Turkish nouns. Reply with a JSON array only.',
          },
          { role: 'user', content: topupPrompt(count, sample) },
        ],
      }),
    save: async (drafts) => {
      const saved = await saveGameNouns(db, drafts, 'llm');
      return { inserted: saved.inserted, rejected: saved.rejected };
    },
  };
}

/** Once per calendar day, on a real Wi-Fi connection. Safe to call from every launch. */
export function maybeDailyTopup(db: Db): Promise<TopupReport> {
  return enqueueTopup(() =>
    trackRun(db, false, async () => executeTopup(await liveIO(db), { count: DAILY_TOPUP_COUNT, manual: false })),
  );
}

/**
 * On-demand run of the same pipeline. Shares the daily job's lock.
 * The gate matches the green status bar: Wi-Fi, Ethernet, or VPN, not cellular.
 */
export function seedNow(db: Db, count = 50): Promise<TopupReport> {
  return enqueueTopup(() =>
    trackRun(db, true, async () => {
      const [io, unmetered] = await Promise.all([liveIO(db), isUnmetered()]);
      if (!unmetered) return emptyReport(count, 'wifi');
      return executeTopup({ ...io, wifi: true }, { count, manual: true });
    }),
  );
}
