import { useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';

import { useDb } from '../db/client';
import { maybeDailyTopup } from '../game/topup';
import { drainVocabCorrections, prepareVocabLessons } from './vocab-lessons';
import { subscribeWifi } from './wifi';

/** The lesson card listens for this and shows the correction once it is saved. */
export const VOCAB_CHANGED = 'vocab-changed';

/** Starts a queued Günün kelimesi correction when Wi-Fi comes on. */
export function VocabWifiListener() {
  const db = useDb();

  useEffect(() => {
    return subscribeWifi(() => {
      void (async () => {
        await drainVocabCorrections(db);
        await prepareVocabLessons(db);
        await maybeDailyTopup(db);
        DeviceEventEmitter.emit(VOCAB_CHANGED);
      })().catch(() => undefined);
    });
  }, [db]);

  return null;
}
