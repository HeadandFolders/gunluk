import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { openDbOutsideReact } from '../db/client';
import { getScourSchedule, isScourEnabled, markScourAsked } from '../db/repo/scour';
import { announceNewArticles, askToScour, onWifi, SCOUR_TASK } from './schedule';
import { lastScourAt, scourFeeds } from './scour';

/**
 * The background half of the daily fetch. Defined at module scope because the
 * system starts the app headless to run it, with no React tree.
 *
 * It does as little as possible: check whether today's fetch is still owed,
 * confirm Wi-Fi, then either fetch or ask. Everything else waits for the user.
 */
TaskManager.defineTask(SCOUR_TASK, async () => {
  try {
    const db = await openDbOutsideReact();

    if (!(await isScourEnabled(db))) return BackgroundTask.BackgroundTaskResult.Success;
    if (!(await dueToday(db))) return BackgroundTask.BackgroundTaskResult.Success;

    // The system only runs us when a network is up, but it may be mobile data.
    if (!(await onWifi())) return BackgroundTask.BackgroundTaskResult.Success;

    // Near the chosen hour: fetch. Later in the day means the morning was
    // missed, so ask — the user said they want to grant that, not wake up to
    // a surprise download.
    if (await nearScheduledWindow(db)) {
      const result = await scourFeeds(db);
      if (result.added > 0) await announceNewArticles(result.added);
    } else {
      await askToScour();
      await markScourAsked(db);
    }

    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

type Db = Awaited<ReturnType<typeof openDbOutsideReact>>;

/** Owed if the chosen time has passed today and no fetch has happened since. */
async function dueToday(db: Db): Promise<boolean> {
  const windowStart = await windowStartToday(db);
  if (Date.now() < windowStart) return false;

  const last = await lastScourAt(db);
  return last === null || last < windowStart;
}

/** Roughly the hour the user picked. Outside this, we ask instead of fetching. */
async function nearScheduledWindow(db: Db): Promise<boolean> {
  const windowStart = await windowStartToday(db);
  const minutesPast = (Date.now() - windowStart) / 60_000;
  return minutesPast >= 0 && minutesPast <= 90;
}

async function windowStartToday(db: Db): Promise<number> {
  const schedule = await getScourSchedule(db);
  const start = new Date();
  start.setHours(schedule.hour, schedule.minute, 0, 0);
  return start.getTime();
}

export {};
