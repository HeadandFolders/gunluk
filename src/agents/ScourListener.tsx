import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';

import { useDb } from '../db/client';
import { getScourSchedule, isScourEnabled } from '../db/repo/scour';
import { applySchedule, onWifi, paintNotifications } from './schedule';
import { subscribeUnmetered } from './wifi';
import { discoverFeeds } from './discover';
import { ensureBookPosts, fetchSourceFeeds, scourDoneSince, scourFeeds } from './scour';
import { pretranslatePending } from '../translate/pretranslate';
import { ARTICLES_CHANGED, startUserScour } from './user-scour';

export { ARTICLES_CHANGED };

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
    let lastWifi: boolean | null = null;
    const stopTint = subscribeUnmetered((up) => {
      if (!alive || lastWifi === up) return;
      lastWifi = up;
      void paintNotifications(up);
    });
    void ensureBookPosts(db).then((result) => {
      if (alive && (result.added > 0 || result.error)) DeviceEventEmitter.emit(ARTICLES_CHANGED);
    });

    async function discoverOnly() {
      if (!(await onWifi())) return;
      try {
        const found = await discoverFeeds(db);
        if (!alive || !found.sources.length) return;
        const added = await fetchSourceFeeds(db, found.sources);
        if (alive && added > 0) DeviceEventEmitter.emit(ARTICLES_CHANGED);
      } catch {
        // discoverFeeds already recorded why the search failed.
      }
    }

    async function run() {
      const result = await scourFeeds(db);
      if (!alive || result.busy) return;
      DeviceEventEmitter.emit(ARTICLES_CHANGED);
    }

    (async () => {
      if (!(await isScourEnabled(db))) return;
      await applySchedule(await getScourSchedule(db));

      if (!(await onWifi())) return;

      const schedule = await getScourSchedule(db);
      const windowStart = new Date();
      windowStart.setHours(schedule.hour, schedule.minute, 0, 0);
      // First ever fetch: don't wait for the morning window — the seed pack
      // alone is not a discovery surface.
      if (!(await scourDoneSince(db, 0))) {
        await run().catch(() => undefined);
        return;
      }
      if (Date.now() < windowStart.getTime()) {
        await discoverOnly();
        void pretranslatePending(db);
        return;
      }
      if (await scourDoneSince(db, windowStart.getTime())) {
        await discoverOnly();
        void pretranslatePending(db);
        return;
      }

      // Wi-Fi is up and today's fetch has not finished, so do it here.
      await run().catch(() => undefined);
    })();

    const seen = new Set<string>();

    function openFromTap(response: Notifications.NotificationResponse) {
      const action = response.notification.request.content.data?.action;
      if (action === 'open-read') {
        router.navigate('/(tabs)/read');
        return;
      }
      if (action !== 'scour') return;
      const id = response.notification.request.identifier;
      if (seen.has(id)) return;
      seen.add(id);
      void Notifications.dismissNotificationAsync(id).catch(() => undefined);
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      router.navigate('/(tabs)/read');
      startUserScour(db);
    }

    void Notifications.getLastNotificationResponseAsync().then((last) => {
      if (!last) return;
      const age = Date.now() - last.notification.date;
      if (age > 2 * 60_000) return;
      openFromTap(last);
    });

    const sub = Notifications.addNotificationResponseReceivedListener(openFromTap);

    return () => {
      alive = false;
      stopTint();
      sub.remove();
    };
  }, [db]);

  return null;
}
