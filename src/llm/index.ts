import type { Db } from '../db/client';
import { getApiKey, getSetting, SETTING_KEYS } from '../db/repo/settings';
import { createHttpProvider } from './http';
import type { LlmProvider } from './types';

/**
 * Resolves the correction backend from settings.
 *
 * Today this is always the HTTP provider, which covers OpenAI and any
 * OpenAI-compatible local server (Ollama, llama.cpp). The on-device llama.rn
 * provider will register here too, selected by a setting, so nothing upstream
 * of this function changes when it lands.
 */
export async function resolveProvider(db: Db): Promise<LlmProvider> {
  const [baseUrl, model, apiKey] = await Promise.all([
    getSetting(db, SETTING_KEYS.llmBaseUrl),
    getSetting(db, SETTING_KEYS.llmModel),
    getApiKey(),
  ]);

  return createHttpProvider({
    baseUrl: baseUrl ?? '',
    model: model ?? '',
    apiKey: apiKey ?? undefined,
  });
}

export * from './types';
