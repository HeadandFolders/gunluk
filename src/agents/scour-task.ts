import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { openDbOutsideReact } from '../db/client';
import { getScourSchedule, isScourEnabled } from '../db/repo/scour';
import { onWifi, SCOUR_TASK } from './schedule';
import { scourDoneSince, scourFeeds } from './scour';

/**
 * The background half of the daily fetch. Defined at module scope because the
 * system starts the app headless to run it, with no React tree.
 *
 * It does as little as possible: check whether today's fetch is still owed,
 * confirm Wi-Fi, then fetch. Mobile data returns without downloading.
 */
TaskManager.defineTask(SCOUR_TASK, async () => {
  try {
    const db = await openDbOutsideReact();

    if (!(await isScourEnabled(db))) return BackgroundTask.BackgroundTaskResult.Success;
    if (!(await dueToday(db))) return BackgroundTask.BackgroundTaskResult.Success;

    // The system only runs us when a network is up, but it may be mobile data.
    if (!(await onWifi())) return BackgroundTask.BackgroundTaskResult.Success;

    // On Wi-Fi the fetch itself runs. Asking first was leaving the search
    // unfinished: the tap started it, then the process died and reported failure.
    // The fetch posts its own notice after the Okuma count is committed.
    // Announcing here as well stacked a second copy of the same number.
    await scourFeeds(db);

    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

type Db = Awaited<ReturnType<typeof openDbOutsideReact>>;

/** Owed once today's hour has passed and no successful fetch has finished since. */
async function dueToday(db: Db): Promise<boolean> {
  const windowStart = await windowStartToday(db);
  if (Date.now() < windowStart) return false;
  return !(await scourDoneSince(db, windowStart));
}

async function windowStartToday(db: Db): Promise<number> {
  const schedule = await getScourSchedule(db);
  const start = new Date();
  start.setHours(schedule.hour, schedule.minute, 0, 0);
  return start.getTime();
}

export {};
