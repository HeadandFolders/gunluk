import type { Db } from '../db/client';
import {
  effectiveSetting,
  getDeepApiKey,
  getSetting,
  SETTING_KEYS,
} from '../db/repo/settings';
import { createGeminiProvider } from './gemini';
import { createHttpProvider } from './http';
import { LlmError, type LlmProvider } from './types';

/** Long enough for a sleeping desktop to answer, short enough not to stall the button. */
const PROBE_TIMEOUT_MS = 1500;

export type DeepRoute = 'cloud' | 'lan' | 'none';

/**
 * Where a deep correction would go if asked right now.
 *
 * Gemini is first because it is the only tier strong enough to judge word
 * choice reliably. The desktop is the fallback for the two cases Gemini cannot
 * cover: no connection to it, or the free quota spent for the day.
 */
export async function resolveDeepRoute(db: Db): Promise<DeepRoute> {
  if (await getDeepApiKey()) return 'cloud';
  const lanUrl = await getSetting(db, SETTING_KEYS.deepLanBaseUrl);
  if (lanUrl?.trim() && (await lanReachable(lanUrl.trim()))) return 'lan';
  return 'none';
}

async function providerFor(db: Db, route: Exclude<DeepRoute, 'none'>): Promise<LlmProvider> {
  if (route === 'cloud') {
    const [key, model] = await Promise.all([
      getDeepApiKey(),
      getSetting(db, SETTING_KEYS.deepModel),
    ]);
    if (!key) throw new LlmError('Gemini anahtarı yok.', 'config');
    return createGeminiProvider({
      apiKey: key,
      model: effectiveSetting(SETTING_KEYS.deepModel, model),
    });
  }

  const [lanUrl, lanModel] = await Promise.all([
    getSetting(db, SETTING_KEYS.deepLanBaseUrl),
    getSetting(db, SETTING_KEYS.deepLanModel),
  ]);
  if (!lanUrl?.trim()) throw new LlmError('Bilgisayar adresi girilmemiş.', 'config');
  return createHttpProvider({
    baseUrl: lanUrl.trim(),
    model: effectiveSetting(SETTING_KEYS.deepLanModel, lanModel),
  });
}

/**
 * Runs `use` against the best available backend, stepping down the chain when
 * one cannot serve the request. Only quota, auth and reachability failures fall
 * through — a malformed answer is a real failure and is reported as one, since
 * retrying it elsewhere would hide a broken prompt.
 */
export async function withDeepProvider<T>(
  db: Db,
  use: (provider: LlmProvider, route: Exclude<DeepRoute, 'none'>) => Promise<T>,
  opts?: { allowCloud?: boolean },
): Promise<{ value: T; route: Exclude<DeepRoute, 'none'>; model: string }> {
  const chain: Exclude<DeepRoute, 'none'>[] = opts?.allowCloud === false ? ['lan'] : ['cloud', 'lan'];
  let last: unknown = null;

  for (const route of chain) {
    let provider: LlmProvider;
    try {
      provider = await providerFor(db, route);
    } catch (err) {
      last = err;
      continue;
    }

    try {
      return { value: await use(provider, route), route, model: provider.label };
    } catch (err) {
      last = err;
      if (err instanceof LlmError && (err.kind === 'auth' || err.kind === 'network')) continue;
      throw err;
    }
  }

  if (opts?.allowCloud === false) {
    throw new LlmError('Aylık harcama sınırına ulaşıldı.', 'config');
  }
  if (last instanceof LlmError) throw last;
  throw new LlmError(
    'Derin kontrol için Ayarlar’dan bir Gemini anahtarı ya da bilgisayar adresi gir.',
    'config',
  );
}

/** Does the desktop answer right now? Used for routing and for the button's label. */
export async function lanReachable(baseUrl: string): Promise<boolean> {
  const base = baseUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/models`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
