import type { Db } from '../db/client';
import { getSetting, setSetting } from '../db/repo/settings';

const HIGH_SCORE_KEY = 'guess_high_score';
const SOUND_KEY = 'guess_sound';

export async function getHighScore(db: Db): Promise<number> {
  const raw = await getSetting(db, HIGH_SCORE_KEY);
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export async function setHighScore(db: Db, score: number): Promise<number> {
  const next = Math.max(0, Math.floor(score));
  const prev = await getHighScore(db);
  if (next > prev) {
    await setSetting(db, HIGH_SCORE_KEY, String(next));
    return next;
  }
  return prev;
}

/** Sound on by default. */
export async function isGameSoundOn(db: Db): Promise<boolean> {
  return (await getSetting(db, SOUND_KEY)) !== '0';
}

export async function setGameSoundOn(db: Db, on: boolean): Promise<void> {
  await setSetting(db, SOUND_KEY, on ? '1' : '0');
}
