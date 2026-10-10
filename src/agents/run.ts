import type { Db } from '../db/client';
import { refillQuestions } from './questions';
import { pullSocialInbox } from './social-inbox';
import { processPendingShares } from './shares';
import { fillMissingTopics } from './topics';
import { isUnmetered } from './wifi';

let pending: Promise<void> | null = null;

/**
 * Tasks that run only on Wi-Fi: question list, shared-link topics, and
 * Turkish names for topics that were saved before the model could answer.
 */
export function runWifiTasks(db: Db): Promise<void> {
  if (pending) return pending;
  pending = (async () => {
    await pullSocialInbox(db);
    if (!(await isUnmetered())) return;
    await refillQuestions(db);
    await processPendingShares(db);
    await fillMissingTopics(db);
  })().finally(() => {
    pending = null;
  });
  return pending;
}
