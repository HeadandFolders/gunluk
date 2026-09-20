import { eq } from 'drizzle-orm';
import * as SecureStore from 'expo-secure-store';

import type { Db } from '../client';
import { setting } from '../schema';

export const SETTING_KEYS = {
  llmBaseUrl: 'llm_base_url',
  llmModel: 'llm_model',
} as const;

/** The API key never goes in SQLite — it lives in the OS keystore. */
const API_KEY_SLOT = 'llm_api_key';

export const DEFAULTS = {
  [SETTING_KEYS.llmBaseUrl]: 'https://api.openai.com/v1',
  [SETTING_KEYS.llmModel]: 'gpt-4.1-mini',
} as const;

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
