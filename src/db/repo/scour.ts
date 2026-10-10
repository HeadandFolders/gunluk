import type { Db } from '../client';
import { DEFAULT_SCHEDULE, type ScourSchedule } from '../../agents/schedule';
import { getSetting, setSetting } from './settings';

export const SCOUR_KEYS = {
  enabled: 'scour_enabled',
  hour: 'scour_hour',
  minute: 'scour_minute',
  askedAt: 'scour_asked_at',
} as const;

/**
 * On by default so the feed keeps discovering new posts. Only an explicit
 * opt-out (`'0'`) disables it; unset and `'1'` both mean enabled.
 */
export async function isScourEnabled(db: Db): Promise<boolean> {
  return (await getSetting(db, SCOUR_KEYS.enabled)) !== '0';
}

export async function setScourEnabled(db: Db, enabled: boolean): Promise<void> {
  await setSetting(db, SCOUR_KEYS.enabled, enabled ? '1' : '0');
}

export async function getScourSchedule(db: Db): Promise<ScourSchedule> {
  const [hour, minute] = await Promise.all([
    getSetting(db, SCOUR_KEYS.hour),
    getSetting(db, SCOUR_KEYS.minute),
  ]);
  return {
    hour: clamp(Number(hour), 0, 23, DEFAULT_SCHEDULE.hour),
    minute: clamp(Number(minute), 0, 59, DEFAULT_SCHEDULE.minute),
  };
}

export async function setScourSchedule(db: Db, schedule: ScourSchedule): Promise<void> {
  await setSetting(db, SCOUR_KEYS.hour, String(schedule.hour));
  await setSetting(db, SCOUR_KEYS.minute, String(schedule.minute));
}

export async function markScourAsked(db: Db): Promise<void> {
  await setSetting(db, SCOUR_KEYS.askedAt, String(Date.now()));
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}
