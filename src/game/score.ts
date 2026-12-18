import type { Db } from '../db/client';
import { getSetting, setSetting } from '../db/repo/settings';

import type { GuessDirection } from './types';

const HIGH_SCORE_EN_TR = 'guess_high_score_en_tr';
const HIGH_SCORE_TR_EN = 'guess_high_score_tr_en';
/** Earlier builds stored one score, which was always En → Tr. */
const LEGACY_HIGH_SCORE = 'guess_high_score';
const DIRECTION_KEY = 'guess_direction';
const SOUND_KEY = 'guess_sound';

function scoreKey(direction: GuessDirection): string {
  return direction === 'tr-en' ? HIGH_SCORE_TR_EN : HIGH_SCORE_EN_TR;
}

export async function getGuessDirection(db: Db): Promise<GuessDirection> {
  return (await getSetting(db, DIRECTION_KEY)) === 'tr-en' ? 'tr-en' : 'en-tr';
}

export async function setGuessDirection(db: Db, direction: GuessDirection): Promise<void> {
  await setSetting(db, DIRECTION_KEY, direction);
}

export async function getHighScore(db: Db, direction: GuessDirection = 'en-tr'): Promise<number> {
  const raw = await getSetting(db, scoreKey(direction));
  if (raw == null && direction === 'en-tr') {
    const legacy = Number(await getSetting(db, LEGACY_HIGH_SCORE));
    return Number.isFinite(legacy) && legacy > 0 ? Math.floor(legacy) : 0;
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export async function setHighScore(
  db: Db,
  score: number,
  direction: GuessDirection = 'en-tr',
): Promise<number> {
  const next = Math.max(0, Math.floor(score));
  const prev = await getHighScore(db, direction);
  if (next > prev) {
    await setSetting(db, scoreKey(direction), String(next));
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
