import type { Db } from '../db/client';
import { effectiveSetting, getApiKey, getSetting, prefersOnDeviceModel, SETTING_KEYS } from '../db/repo/settings';
import { createHttpProvider } from './http';
import { createLocalProvider } from './local';
import type { LlmProvider } from './types';

/**
 * Corrections, glosses, and question drafts use the GGUF loaded in the app.
 * A non-local address saved in settings still talks HTTP.
 */
export async function resolveProvider(db: Db): Promise<LlmProvider> {
  const [baseUrl, model, apiKey] = await Promise.all([
    getSetting(db, SETTING_KEYS.llmBaseUrl),
    getSetting(db, SETTING_KEYS.llmModel),
    getApiKey(),
  ]);

  const url = effectiveSetting(SETTING_KEYS.llmBaseUrl, baseUrl);
  if (prefersOnDeviceModel(url)) return createLocalProvider();

  return createHttpProvider({
    baseUrl: url,
    model: effectiveSetting(SETTING_KEYS.llmModel, model),
    apiKey: apiKey ?? undefined,
  });
}

export * from './types';
