import { createHttpProvider } from './http';
import type { LlmProvider } from './types';

/**
 * Gemini speaks the OpenAI chat protocol on this path, so the deep pass reuses
 * the HTTP provider instead of carrying a second request format.
 */
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';

/**
 * Free tier at the time of writing. Kept in settings as well, because Google
 * retires preview ids and the app should survive that without a new build.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

export const GEMINI_MODEL_CHOICES = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash — en iyi sonuç' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite — daha hızlı' },
] as const;

export function createGeminiProvider(config: { apiKey: string; model: string }): LlmProvider {
  return createHttpProvider({
    baseUrl: GEMINI_BASE_URL,
    model: config.model,
    apiKey: config.apiKey,
    label: config.model,
    // Gemini 3.x cannot disable thinking. "low" is the lowest level the
    // current Flash models accept; "minimal" is rejected and the model then
    // spends the whole reply thinking, which comes back as an empty answer.
    reasoningEffort: 'low',
    forceTemperature: 1,
  });
}
