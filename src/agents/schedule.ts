import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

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
 *    today's fetch still undone, either does it or posts the prompt. This is
 *    what covers "I was offline at 08:00" — the task cannot run without a
 *    network, so the first time it does run, the user is connected.
 *
 * Nothing downloads on mobile data, and nothing runs before the user has
 * granted notification permission.
 */

export const SCOUR_TASK = 'gunluk-scour';
export const SCOUR_CHANNEL = 'scour';
const DAILY_ID = 'gunluk-daily-scour';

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
 * The "you're on Wi-Fi now, shall I look?" prompt. Posted by the background
 * task when the daily window was missed, which on a phone that spends the
 * morning on mobile data is the normal case rather than the exception.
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
  if (count <= 0) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Yeni yazılar hazır',
      body: `${count} yeni yazı eklendi.`,
      data: { action: 'open-read' },
    },
    trigger: null,
  });
}

const DONE_CHANNEL = 'scour-done';

/** The notice after a tap-started fetch, whether or not anything new arrived. */
export async function announceFeedReady(added: number | null): Promise<void> {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.setNotificationChannelAsync(DONE_CHANNEL, {
    name: 'Akış güncellendi',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
  }).catch(() => undefined);
  const found = added != null && added > 0;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: found ? 'Akış güncellendi!' : 'Akış kontrol edildi',
      body: found ? 'Göz atmaya değer.' : added == null ? 'Arama tamamlanamadı.' : 'Yeni yazı yok.',
      data: { action: 'open-read' },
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
