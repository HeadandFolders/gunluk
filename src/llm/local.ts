import type { LlmProvider } from './types';
import { LOCAL_MODEL_ID, completeWithLocalModel, startLocalModel } from './runtime';

/**
 * On-device completions. The model starts with the app; this waits if it is still coming up.
 */
export function createLocalProvider(): LlmProvider {
  return {
    id: 'local',
    label: LOCAL_MODEL_ID,
    requiresNetwork: false,
    async complete(req) {
      await startLocalModel();
      return completeWithLocalModel(req);
    },
  };
}
