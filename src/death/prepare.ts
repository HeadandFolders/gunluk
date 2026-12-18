import type { Db } from '../db/client';
import { parseJsonLoose } from '../llm/http';
import { LlmError } from '../llm/types';
import { isUnmetered } from '../agents/wifi';
import { cooldownMs, RateLimitError } from '../translate/rate-limit';

import { resetDeathPace, deathChat } from './gate';
import { markTatoebaUsed, takeTatoebaPairs } from './tatoeba';
import {
  blankPrepModes,
  clearPrepMode,
  clearPreparing,
  clearStalePrep,
  hasSentence,
  readPrepModes,
  READY_MIN,
  readyCount,
  saveGenerated,
  saveTatoeba,
  setPreparing,
  writePrepMode,
  type DeathKind,
  type PrepMode,
} from './store';

/** One Prepare click fills the selected mode up to this many ready items. */
export const PREPARE_TARGET = 30;

export interface PrepState {
  running: boolean;
  kind: DeathKind | null;
  ready: number;
  error: string | null;
  /** Progress of the current Prepare click, kept per mode. */
  modes: Record<DeathKind, PrepMode>;
  /** Prepare stays faded until this time after a per-minute rate limit. */
  cooldownUntil: number | null;
}

const EMPTY_MODE: PrepMode = { added: 0, running: false, error: null, complete: false };
const SUCCESS_HOLD_MS = 800;

let inflight: Promise<void> | null = null;
let preparing = false;
let booted = false;
let state: PrepState = {
  running: false,
  kind: null,
  ready: 0,
  error: null,
  modes: blankPrepModes(),
  cooldownUntil: null,
};
let runToken = 0;
const listeners = new Set<(next: PrepState) => void>();

export function prepSnapshot(): PrepState {
  return state;
}

export function subscribePrep(listener: (next: PrepState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
}

/**
 * A killed process leaves `preparing` set in SQLite. The next launch clears it
 * so a new run can start. A run that is still going in this process is left alone.
 */
export async function resetOrphanedPrep(db: Db): Promise<void> {
  if (booted) return;
  booted = true;
  if (inflight || preparing) return;
  await clearPreparing(db);
  await clearStalePrep(db);
}

/** Loads the last run's bar after the screen is created again. A live run is left as it is. */
export async function hydratePrep(db: Db): Promise<void> {
  if (inflight || preparing) return;
  const modes = await readPrepModes(db);
  publish({ ...state, modes });
}

/**
 * Prepares only `kind`. A second call while one run is active does nothing.
 * The caller must already be on Wi-Fi; the loop also stops if Wi-Fi drops.
 */
export function prepareSelected(db: Db, kind: DeathKind): Promise<void> {
  if (preparing || inflight) return inflight ?? Promise.resolve();
  if (state.cooldownUntil != null && Date.now() < state.cooldownUntil) return Promise.resolve();
  preparing = true;
  inflight = run(db, kind).finally(() => {
    preparing = false;
    inflight = null;
  });
  return inflight;
}

async function run(db: Db, kind: DeathKind): Promise<void> {
  const token = ++runToken;
  resetDeathPace();
  const started = await readyCount(db, kind);
  console.warn(`[deathmode] prepare start kind=${kind} ready=${started}`);
  let error: string | null = null;
  let added = 0;
  const saved = { added: 0 };
  let cooldownUntil = state.cooldownUntil;
  await show(db, kind, { added: 0, running: true, error: null, complete: false }, started);
  try {
    await setPreparing(db, true);
    const online = await isUnmetered();
    console.warn(`[deathmode] wifi=${online}`);
    if (kind !== 'sentence' && !online) {
      error = 'No Wi-Fi.';
      return;
    }
    if (kind === 'sentence') {
      const filled = await fillSentences(db, started, saved, cooldownUntil);
      added = saved.added;
      cooldownUntil = filled.cooldownUntil;
      error = filled.error;
    } else {
      let slot = 0;
      let misses = 0;
      while ((await readyCount(db, kind)) < PREPARE_TARGET) {
        if (!(await isUnmetered())) {
          console.warn('[deathmode] wifi dropped');
          error = 'No Wi-Fi.';
          break;
        }
        slot += 1;
        const outcome = await addParagraph(db, slot);
        const ready = await readyCount(db, kind);
        if (outcome === 'saved') {
          misses = 0;
          added += 1;
          await show(db, kind, { added, running: true, error: null, complete: false }, ready, cooldownUntil);
          continue;
        }
        misses += 1;
        if (outcome === 'duplicate' && misses < 4) continue;
        error = 'No valid paragraph found.';
        console.warn(`[deathmode] stopped kind=${kind} outcome=${outcome} ready=${ready} added=${added}`);
        break;
      }
    }
  } catch (err) {
    added = Math.max(added, saved.added);
    logFail('pool refill stopped', err);
    if (err instanceof RateLimitError) {
      error = err.daily ? err.reason : err.message;
      if (!err.daily) cooldownUntil = Date.now() + cooldownMs(err.retryAfterSeconds);
    } else {
      const wifiDown = err instanceof LlmError && err.kind === 'network' && !(await isUnmetered());
      error = wifiDown ? 'No Wi-Fi.' : prepFailureMessage(err);
    }
  } finally {
    if (token !== runToken) return;
    try {
      await clearPreparing(db);
    } catch (err) {
      logFail('could not clear preparing flag', err);
      error = error ?? 'Storage error.';
    }
    const ready = await readyCount(db, kind).catch(() => state.ready);
    if (token !== runToken) return;
    if (error) {
      await show(db, kind, { added, running: false, error, complete: false }, ready, cooldownUntil);
      return;
    }
    if (ready < PREPARE_TARGET) {
      publish({
        running: false,
        kind: null,
        ready,
        error: null,
        modes: { ...state.modes, [kind]: { added, running: false, error: null, complete: false } },
        cooldownUntil,
      });
      return;
    }
    await show(db, kind, { added: PREPARE_TARGET, running: false, error: null, complete: true }, ready, cooldownUntil);
    await delay(SUCCESS_HOLD_MS);
    if (token !== runToken) return;
    try {
      await clearPrepMode(db, kind);
    } catch (err) {
      logFail('could not clear prepare progress', err);
    }
    publish({
      running: false,
      kind: null,
      ready,
      error: null,
      modes: { ...state.modes, [kind]: EMPTY_MODE },
      cooldownUntil,
    });
  }
}

async function show(
  db: Db,
  kind: DeathKind,
  mode: PrepMode,
  ready: number,
  cooldownUntil: number | null = state.cooldownUntil,
): Promise<void> {
  await writePrepMode(db, kind, mode);
  publish({
    running: mode.running,
    kind: mode.running ? kind : null,
    ready,
    error: mode.error,
    modes: { ...state.modes, [kind]: mode },
    cooldownUntil,
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const NO_SENTENCES = 'No Tatoeba sentences left.';

/** Copies Tatoeba pairs into the sentence pool. No network and no rate limit. */
export async function stockTatoeba(db: Db, target = READY_MIN): Promise<number> {
  let guard = 0;
  while ((await readyCount(db, 'sentence')) < target && guard < 8) {
    guard += 1;
    const batch = await takeTatoebaPairs(Math.max(target, 40));
    if (batch.length === 0) break;
    let stored = 0;
    for (const pair of batch) {
      if ((await readyCount(db, 'sentence')) >= target) break;
      if (await hasSentence(db, 'sentence', pair.english)) {
        markTatoebaUsed(pair.engId);
        continue;
      }
      if (!(await saveTatoeba(db, pair))) {
        markTatoebaUsed(pair.engId);
        continue;
      }
      markTatoebaUsed(pair.engId);
      stored += 1;
    }
    console.warn(`[deathmode] tatoeba stock stored=${stored} ready=${await readyCount(db, 'sentence')}`);
  }
  return readyCount(db, 'sentence');
}

type SlotOutcome = 'saved' | 'duplicate' | 'empty';

/** Copies unused Tatoeba English–Turkish pairs into the ready pool. */
async function fillSentences(
  db: Db,
  started: number,
  saved: { added: number },
  cooldownUntil: number | null,
): Promise<{ error: string | null; cooldownUntil: number | null }> {
  let error: string | null = null;
  let empty = 0;
  while ((await readyCount(db, 'sentence')) < PREPARE_TARGET && saved.added < PREPARE_TARGET) {
    const batch = await takeTatoebaPairs(40);
    if (batch.length === 0) {
      error = NO_SENTENCES;
      break;
    }
    let stored = 0;
    for (const pair of batch) {
      if ((await readyCount(db, 'sentence')) >= PREPARE_TARGET || saved.added >= PREPARE_TARGET) break;
      if (await hasSentence(db, 'sentence', pair.english)) {
        markTatoebaUsed(pair.engId);
        continue;
      }
      if (!(await saveTatoeba(db, pair))) {
        markTatoebaUsed(pair.engId);
        continue;
      }
      markTatoebaUsed(pair.engId);
      stored += 1;
      saved.added += 1;
      await show(
        db,
        'sentence',
        { added: saved.added, running: true, error: null, complete: false },
        await readyCount(db, 'sentence'),
        cooldownUntil,
      );
    }
    console.warn(`[deathmode] tatoeba batch=${batch.length} stored=${stored}`);
    if (stored === 0) {
      empty += 1;
      if (empty >= 5) {
        error = NO_SENTENCES;
        break;
      }
    } else {
      empty = 0;
    }
  }
  if (!error && started < PREPARE_TARGET && saved.added === 0) error = NO_SENTENCES;
  return { error, cooldownUntil };
}

async function addParagraph(db: Db, slot: number): Promise<SlotOutcome> {
  const english = await originalParagraph(db, slot);
  if (!english) return 'empty';
  return (await saveGenerated(db, 'paragraph', english)) ? 'saved' : 'duplicate';
}

async function originalParagraph(db: Db, slot: number): Promise<string | null> {
  try {
    const raw = await deathChat(db, {
      maxTokens: 1200,
      temperature: 0.7,
      messages: [
        {
          role: 'system',
          content:
            'Write one original English paragraph of 3 to 5 sentences at intermediate level, on an everyday topic. Not from a news article. No title. Reply with ONLY JSON {"english":"..."}.',
        },
        { role: 'user', content: `Paragraph ${slot}. Make it different from any earlier paragraph.` },
      ],
    });
    const english = englishOf(raw);
    const shaped = english ? shapeParagraph(english) : null;
    if (!shaped) {
      console.warn(`[deathmode] generated paragraph rejected preview=${(english ?? raw).slice(0, 220)}`);
      return null;
    }
    return shaped;
  } catch (err) {
    logFail('generated paragraph failed', err);
    if (err instanceof RateLimitError || (err instanceof LlmError && err.kind !== 'parse')) throw err;
    return null;
  }
}

/** 3 to 5 sentences. A longer reply keeps its first five sentences. */
export function shapeParagraph(text: string): string | null {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.split(/\s+/).filter(Boolean).length >= 1);
  if (sentences.length < 3) return null;
  return sentences.slice(0, 5).join(' ');
}

/** Short message for the Prepare button. The full error is logged by the caller. */
export function prepFailureMessage(err: unknown): string {
  if (err instanceof LlmError) {
    if (err.kind === 'config') return 'API key or model not set.';
    const status = err.status ?? (err.kind === 'auth' ? 401 : undefined);
    return status ? `API error (${status}).` : 'API error.';
  }
  const message = err instanceof Error ? err.message : String(err);
  if (/no such table|no such column|sqlite|constraint/i.test(message)) return 'Storage error.';
  return 'Storage error.';
}

function englishOf(raw: string): string | null {
  try {
    const parsed = parseJsonLoose<unknown>(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const english = (parsed as { english?: unknown }).english;
    return typeof english === 'string' ? english.replace(/\s+/g, ' ').trim() : null;
  } catch (err) {
    if (!(err instanceof LlmError)) logFail('generated text was not JSON', err);
    return null;
  }
}

function publish(next: PrepState): void {
  state = next;
  for (const listener of listeners) listener(state);
}

function logFail(reason: string, err?: unknown): void {
  const detail = err instanceof Error ? err.message : '';
  console.warn(`[deathmode] ${reason}${detail ? `: ${detail}` : ''}`);
}
