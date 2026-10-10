import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';

import { useDb } from '../db/client';
import { getScourSchedule, isScourEnabled } from '../db/repo/scour';
import { announceNewArticles, applySchedule, askToScour, onWifi } from './schedule';
import { lastScourAt, scourFeeds } from './scour';
import { markScourAsked } from '../db/repo/scour';

/** Read screens listen for this to reload after a fetch. */
export const ARTICLES_CHANGED = 'articles-changed';

/**
 * The foreground half of the daily fetch.
 *
 * Handles the notification tap — which is the user granting permission, so the
 * fetch runs immediately — and catches up on launch when the phone was offline
 * at the scheduled time. Re-applying the schedule here keeps it alive after the
 * vendor's battery manager has cleared it.
 */
export function ScourListener() {
  const db = useDb();

  useEffect(() => {
    let alive = true;

    async function run() {
      const result = await scourFeeds(db);
      if (!alive) return;
      DeviceEventEmitter.emit(ARTICLES_CHANGED);
      await announceNewArticles(result.added);
    }

    (async () => {
      if (!(await isScourEnabled(db))) return;
      await applySchedule(await getScourSchedule(db));

      if (!(await onWifi())) return;

      const last = await lastScourAt(db);
      // First ever fetch: don't wait for the morning window — the seed pack
      // alone is not a discovery surface.
      if (last === null) {
        await run().catch(() => undefined);
        return;
      }

      const schedule = await getScourSchedule(db);
      const windowStart = new Date();
      windowStart.setHours(schedule.hour, schedule.minute, 0, 0);
      if (Date.now() < windowStart.getTime()) return;
      if (last >= windowStart.getTime()) return;

      const minutesPast = (Date.now() - windowStart.getTime()) / 60_000;
      if (minutesPast <= 90) {
        // Still in the morning window: fetch without asking.
        await run().catch(() => undefined);
      } else {
        // Missed the window earlier: ask, don't download by surprise.
        await askToScour();
        await markScourAsked(db);
      }
    })();

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const action = response.notification.request.content.data?.action;
      if (action === 'scour') {
        router.navigate('/(tabs)/read');
        void run().catch(() => undefined);
      } else if (action === 'open-read') {
        router.navigate('/(tabs)/read');
      }
    });

    return () => {
      alive = false;
      sub.remove();
    };
  }, [db]);

  return null;
}
