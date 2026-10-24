import { DeviceEventEmitter } from 'react-native';

import type { Db } from '../db/client';
import { startScourKeepAlive, stopScourKeepAlive } from './keep-alive';
import { announceFeedReady } from './schedule';
import { scourFeeds } from './scour';

/** Read screens listen for this to reload after a fetch. */
export const ARTICLES_CHANGED = 'articles-changed';

let running: Promise<void> | null = null;

/**
 * Starts the feed fetch and returns immediately. A foreground notice keeps it
 * going after the app is left, and a second notice arrives when it finishes.
 */
export function startUserScour(db: Db): void {
  if (running) return;
  running = (async () => {
    try {
      await startScourKeepAlive();
    } catch {
      // The fetch still runs while the app stays open.
    }
    try {
      const result = await scourFeeds(db);
      if (result.busy) return;
      DeviceEventEmitter.emit(ARTICLES_CHANGED);
      // The fetch already posted the count when new rows are on the Okuma list.
      if (!result.announced) await announceFeedReady(result.added);
    } catch {
      // A thrown pass does not mean the search is over. The Wi-Fi background
      // task runs it again while today's fetch is still owed.
    } finally {
      await stopScourKeepAlive();
    }
  })().finally(() => {
    running = null;
  });
}
