import type { Db } from '../db/client';
import { effectiveSetting, getDeepApiKey, getSetting, SETTING_KEYS } from '../db/repo/settings';
import { BACKOFF_MS, MAX_429_RETRIES, RateLimitError, sleep } from '../translate/rate-limit';
import { LlmError } from './types';
import { chatCompletionsBase, createCloudProvider } from './providers';

export interface CloudSettings {
  apiKey: string;
  model: string;
  baseUrl: string;
  host: string;
}

/** The address and model saved under Ayarlar → Düzeltme modeli. Any OpenAI-compatible host. */
export async function loadCloudSettings(db: Db): Promise<CloudSettings> {
  const [key, modelRaw, baseRaw] = await Promise.all([
    getDeepApiKey(),
    getSetting(db, SETTING_KEYS.deepModel),
    getSetting(db, SETTING_KEYS.deepBaseUrl),
  ]);
  const apiKey = key?.trim() ?? '';
  const model = effectiveSetting(SETTING_KEYS.deepModel, modelRaw).trim();
  const baseUrl = chatCompletionsBase(effectiveSetting(SETTING_KEYS.deepBaseUrl, baseRaw));
  if (baseUrl.includes('{account_id}')) {
    throw new LlmError('Adresteki {account_id} kısmını kendi hesap numaranla değiştir.', 'config');
  }
  let host = 'invalid';
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    host = 'invalid';
  }
  if (!apiKey || !model || host === 'invalid') {
    console.warn(`[deathmode] cloud settings rejected host=${host} modelSet=${Boolean(model)} keySet=${Boolean(apiKey)}`);
    throw new LlmError('API key or model not set.', 'config');
  }
  return { apiKey, model, baseUrl, host };
}

export function supportsWebSearch(settings: CloudSettings): boolean {
  return settings.host === 'openrouter.ai';
}

/** One chat completion on the saved address, with the same 429 backoff Prepare uses. */
export async function askCloud(
  db: Db,
  input: {
    messages: { role: 'system' | 'user'; content: string }[];
    maxTokens: number;
    temperature?: number;
  },
): Promise<string> {
  const settings = await loadCloudSettings(db);
  const provider = createCloudProvider(settings);
  console.warn(`[deathmode] request model=${settings.model} host=${settings.host} web=false maxTokens=${input.maxTokens}`);
  for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
    try {
      const reply = await provider.complete({
        messages: input.messages,
        maxTokens: input.maxTokens,
        temperature: input.temperature ?? 0,
      });
      return reply.text;
    } catch (err) {
      if (!(err instanceof RateLimitError)) throw err;
      if (err.daily || attempt === MAX_429_RETRIES) throw err;
      const pause = err.retryAfterSeconds != null ? err.retryAfterSeconds * 1000 : BACKOFF_MS[attempt];
      await sleep(pause);
    }
  }
  throw new RateLimitError(false, 'Rate limit reached. Try again in a minute.', null);
}
