import { DeviceEventEmitter } from 'react-native';

import { VOCAB_CHANGED } from './VocabWifiListener';
import type { Db } from '../db/client';
import { refillQuestions } from './questions';
import { suggestSharedReads } from './share-reads';
import { processPendingShares } from './shares';
import { fillMissingTopics } from './topics';
import { prepareDeathPool } from '../death/prepare';
import { prepareReadingFeed } from './prepare-feed';
import { drainVocabCorrections, prepareVocabLessons } from './vocab-lessons';
import { isUnmetered } from './wifi';

let pending: Promise<void> | null = null;

/**
 * Vocabulary corrections run on any connection, or on the phone's own model.
 * New lessons, the question list, and topic work stay on Wi-Fi.
 */
export function runWifiTasks(db: Db): Promise<void> {
  if (pending) return pending;
  pending = (async () => {
    await drainVocabCorrections(db);
    if (!(await isUnmetered())) return;
    await prepareVocabLessons(db);
    DeviceEventEmitter.emit(VOCAB_CHANGED);
    await refillQuestions(db);
    await processPendingShares(db);
    await suggestSharedReads(db);
    await fillMissingTopics(db);
    await prepareReadingFeed(db);
    await prepareDeathPool(db);
  })().finally(() => {
    pending = null;
  });
  return pending;
}
