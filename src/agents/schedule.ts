import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import { NEW_ARTICLES_ID, newArticlesNotice } from './new-articles';
import { isUnmetered } from './wifi';

/**
 * Daily article fetching.
 *
 * Android will not wake an app at an exact minute, and this phone's vendor is
 * aggressive about killing background work, so the schedule is built from two
 * pieces that each do what they are actually good at:
 *
 *  - A repeating local notification fires at the chosen time. That part is
 *    reliable, and tapping it brings the user in to fetch with one tap.
 *  - A background task runs a few times a day and, when it finds Wi-Fi and
 *    today's fetch still undone, does the fetch. This covers "I was offline
 *    at 08:00": the task cannot run without a network, so the first time it
 *    does run on Wi-Fi, the search happens in the background.
 *
 * Nothing downloads on mobile data, and nothing runs before the user has
 * granted notification permission.
 */

export const SCOUR_TASK = 'gunluk-scour';
export const SCOUR_CHANNEL = 'scour';
const DAILY_ID = 'gunluk-daily-scour';
const WIFI_ID = 'gunluk-wifi';
const DONE_CHANNEL = 'scour-done';

/** Accent on the notification while the phone is on Wi-Fi. */
export const NOTIFICATION_MINT = '#98F5C4';
const NOTIFICATION_IDLE = '#1B6EF3';

export interface ScourSchedule {
  hour: number;
  minute: number;
}

export const DEFAULT_SCHEDULE: ScourSchedule = { hour: 8, minute: 0 };

/** Android 13+ shows the permission prompt only once a channel exists. */
export async function ensureNotificationSetup(): Promise<boolean> {
  await Notifications.setNotificationChannelAsync(SCOUR_CHANNEL, {
    name: 'Yeni yazılar',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: null,
  });

  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;

  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

/**
 * Installs the daily reminder and the background worker. Safe to call on every
 * launch: the notification is replaced rather than stacked.
 */
export async function applySchedule(schedule: ScourSchedule): Promise<boolean> {
  if (!(await ensureNotificationSetup())) return false;

  await Notifications.cancelScheduledNotificationAsync(DAILY_ID).catch(() => undefined);
  await Notifications.scheduleNotificationAsync({
    identifier: DAILY_ID,
    content: {
      title: 'Yeni yazılar',
      body: 'Okuyacak yeni şeyler aramak için dokun.',
      data: { action: 'scour' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: schedule.hour,
      minute: schedule.minute,
      channelId: SCOUR_CHANNEL,
    },
  });

  const status = await BackgroundTask.getStatusAsync();
  if (status === BackgroundTask.BackgroundTaskStatus.Available) {
    const registered = await TaskManager.isTaskRegisteredAsync(SCOUR_TASK);
    if (!registered) {
      // Four windows a day: enough to catch an evening Wi-Fi connection without
      // asking the system to wake us constantly.
      await BackgroundTask.registerTaskAsync(SCOUR_TASK, { minimumInterval: 6 * 60 });
    }
  }

  return true;
}

export async function cancelSchedule(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(DAILY_ID).catch(() => undefined);
  if (await TaskManager.isTaskRegisteredAsync(SCOUR_TASK)) {
    await BackgroundTask.unregisterTaskAsync(SCOUR_TASK);
  }
}

/**
 * The notification accent follows the link the app just recognized.
 * Wi-Fi turns it mint green. Mobile data leaves the ordinary blue.
 */
export async function paintNotifications(onWifi: boolean): Promise<void> {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  const color = onWifi ? NOTIFICATION_MINT : NOTIFICATION_IDLE;
  await Notifications.setNotificationChannelAsync(SCOUR_CHANNEL, {
    name: 'Yeni yazılar',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: null,
    color,
  }).catch(() => undefined);
  await Notifications.setNotificationChannelAsync(DONE_CHANNEL, {
    name: 'Akış güncellendi',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    color,
  }).catch(() => undefined);

  const shown = await Notifications.getPresentedNotificationsAsync().catch(() => []);
  for (const item of shown) {
    if (item.request.identifier === WIFI_ID) continue;
    const content = item.request.content;
    await Notifications.scheduleNotificationAsync({
      identifier: item.request.identifier,
      content: {
        title: content.title ?? '',
        body: content.body ?? '',
        data: content.data,
        color,
      },
      trigger: null,
    }).catch(() => undefined);
  }

  if (!onWifi) {
    await Notifications.dismissNotificationAsync(WIFI_ID).catch(() => undefined);
    return;
  }

  await Notifications.setNotificationChannelAsync('wifi', {
    name: 'Wi-Fi',
    importance: Notifications.AndroidImportance.LOW,
    sound: null,
    color,
  }).catch(() => undefined);
  await Notifications.scheduleNotificationAsync({
    identifier: WIFI_ID,
    content: {
      title: 'Wi-Fi bağlı',
      body: 'Yeni yazılar bu bağlantıda alınır.',
      data: { action: 'open-read' },
      color,
    },
    trigger: { channelId: 'wifi' },
  }).catch(() => undefined);
}

/**
 * Kept for an older notification that asked before downloading. The daily
 * Wi-Fi task now fetches on its own, so nothing in the app posts this.
 */
export async function askToScour(): Promise<void> {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Wi-Fi’dasın',
      body: 'Dokun. Yazılar arkada alınır.',
      data: { action: 'scour' },
    },
    trigger: null,
  });
}

export async function announceNewArticles(count: number): Promise<void> {
  const notice = newArticlesNotice(count);
  if (!notice) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  // Same id every time: a second pass replaces the shade item instead of stacking.
  await Notifications.dismissNotificationAsync(NEW_ARTICLES_ID).catch(() => undefined);
  await Notifications.cancelScheduledNotificationAsync(NEW_ARTICLES_ID).catch(() => undefined);
  await Notifications.scheduleNotificationAsync({
    identifier: notice.id,
    content: {
      title: notice.title,
      body: notice.body,
      data: { action: 'open-read' },
      color: (await isUnmetered()) ? NOTIFICATION_MINT : NOTIFICATION_IDLE,
    },
    trigger: null,
  });
}

/** The notice after a tap-started fetch, whether or not anything new arrived. */
export async function announceFeedReady(added: number): Promise<void> {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.setNotificationChannelAsync(DONE_CHANNEL, {
    name: 'Akış güncellendi',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
  }).catch(() => undefined);
  const found = added > 0;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: found ? 'Akış güncellendi!' : 'Akış kontrol edildi',
      body: found ? 'Göz atmaya değer.' : 'Yeni yazı yok.',
      data: { action: 'open-read' },
      color: (await isUnmetered()) ? NOTIFICATION_MINT : NOTIFICATION_IDLE,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(Date.now() + 400),
      channelId: DONE_CHANNEL,
    },
  });
}

/** Wi-Fi, Ethernet or VPN. Mobile data never triggers a fetch. */
export async function onWifi(): Promise<boolean> {
  return isUnmetered();
}
