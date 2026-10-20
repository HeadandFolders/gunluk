import { eq } from 'drizzle-orm';
import * as SecureStore from 'expo-secure-store';

import type { Db } from '../client';
import { DEFAULT_GEMINI_MODEL } from '../../llm/gemini';
import { GEMINI_CHAT_URL } from '../../llm/providers';
import { setting } from '../schema';

export const SETTING_KEYS = {
  llmBaseUrl: 'llm_base_url',
  llmModel: 'llm_model',
  deepModel: 'deep_model',
  deepBaseUrl: 'deep_base_url',
  deepLanBaseUrl: 'deep_lan_base_url',
  deepLanModel: 'deep_lan_model',
} as const;

/** The API key never goes in SQLite — it lives in the OS keystore. */
const API_KEY_SLOT = 'llm_api_key';
const DEEP_API_KEY_SLOT = 'deep_api_key';

/**
 * Loopback means "use the GGUF inside the app". The phone no longer needs a
 * separate llama-server. A real remote URL is still honored.
 */
export const DEFAULT_LLM_BASE_URL = 'http://127.0.0.1:8080/v1';
export const DEFAULT_LLM_MODEL = 'Kumru-2B';

/**
 * The desktop model the journal questions used before the on-phone Qwen.
 * Corrections stay on the phone; the question list goes back to this one,
 * because the phone model is slower and the questions were no better.
 */
export const FORMER_LLM_BASE_URL = 'http://192.168.1.103:1234/v1';
export const FORMER_LLM_MODEL = 'google/gemma-4-e4b';

/** Earlier builds stored the laptop LM Studio address. Treat that as unset. */
const STALE_BASE_URLS = new Set([FORMER_LLM_BASE_URL]);
const STALE_MODELS = new Set([FORMER_LLM_MODEL, 'qwen2.5-1.5b-instruct']);
/** Preview id that thinking-stops with an empty correction. */
const STALE_DEEP_MODELS = new Set(['gemini-3-flash-preview']);

/** Served by LM Studio on the desktop. Empty until the user fills it in. */
export const DEFAULT_DEEP_LAN_MODEL = 'qwen3.5-9b';

export const DEFAULTS = {
  [SETTING_KEYS.llmBaseUrl]: DEFAULT_LLM_BASE_URL,
  [SETTING_KEYS.llmModel]: DEFAULT_LLM_MODEL,
  [SETTING_KEYS.deepModel]: DEFAULT_GEMINI_MODEL,
  [SETTING_KEYS.deepBaseUrl]: GEMINI_CHAT_URL,
  [SETTING_KEYS.deepLanBaseUrl]: '',
  [SETTING_KEYS.deepLanModel]: DEFAULT_DEEP_LAN_MODEL,
} as const;

export function prefersOnDeviceModel(baseUrl: string | null): boolean {
  const trimmed = baseUrl?.trim() ?? '';
  if (!trimmed || STALE_BASE_URLS.has(trimmed)) return true;
  try {
    const host = new URL(trimmed).hostname;
    return host === '127.0.0.1' || host === 'localhost' || host === '0.0.0.0';
  } catch {
    return true;
  }
}

export function effectiveSetting(key: string, value: string | null): string {
  const trimmed = value?.trim() ?? '';
  const stale =
    (key === SETTING_KEYS.llmBaseUrl && STALE_BASE_URLS.has(trimmed)) ||
    (key === SETTING_KEYS.llmModel && STALE_MODELS.has(trimmed)) ||
    (key === SETTING_KEYS.deepModel && STALE_DEEP_MODELS.has(trimmed));
  if (trimmed && !stale) return trimmed;
  return (DEFAULTS as Record<string, string | undefined>)[key] ?? '';
}

export async function getSetting(db: Db, key: string): Promise<string | null> {
  const rows = await db.select().from(setting).where(eq(setting.key, key)).limit(1);
  const value = rows[0]?.value ?? null;
  if (value !== null) return value;
  return (DEFAULTS as Record<string, string | undefined>)[key] ?? null;
}

export async function setSetting(db: Db, key: string, value: string): Promise<void> {
  await db
    .insert(setting)
    .values({ key, value })
    .onConflictDoUpdate({ target: setting.key, set: { value } });
}

export async function getApiKey(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(API_KEY_SLOT);
  } catch {
    return null;
  }
}

export async function setApiKey(value: string): Promise<void> {
  if (value) await SecureStore.setItemAsync(API_KEY_SLOT, value);
  else await SecureStore.deleteItemAsync(API_KEY_SLOT);
}

/** Separate slot: the deep key reaches a cloud model, the other one may not. */
export async function getDeepApiKey(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(DEEP_API_KEY_SLOT);
  } catch {
    return null;
  }
}

export async function setDeepApiKey(value: string): Promise<void> {
  if (value) await SecureStore.setItemAsync(DEEP_API_KEY_SLOT, value);
  else await SecureStore.deleteItemAsync(DEEP_API_KEY_SLOT);
}
