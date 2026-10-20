import Constants from 'expo-constants';

import { LlmError } from '../llm/types';

const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';

export const TRANSLATION_SYSTEM_PROMPT =
  'You translate Turkish to English for a language learner. Return ONLY valid JSON, no markdown. For each sentence return: {id, translation, words: [{surface, lemma, meaning}]}. \'surface\' is the word exactly as written, \'lemma\' is its dictionary form, \'meaning\' is a short English gloss (1-3 words) for how it is used in THIS sentence.';

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

/**
 * The only place that talks to OpenRouter.
 * The model id and key come from the environment, so swapping models is a config change.
 */
export function openRouterSettings(): { model: string; apiKey: string } {
  const bag = extra();
  return {
    model: readEnv('OPENROUTER_MODEL', bag.OPENROUTER_MODEL),
    apiKey: readEnv('OPENROUTER_API_KEY', bag.OPENROUTER_API_KEY),
  };
}

export function paragraphTokenBudget(paragraph: string, sentenceCount: number): number {
  const words = paragraph.split(/\s+/).filter(Boolean).length;
  return Math.min(1400, Math.max(160, words * 24 + sentenceCount * 30));
}

export async function openRouterChat(input: {
  messages: ChatMessage[];
  maxTokens: number;
}): Promise<string> {
  const { model, apiKey } = openRouterSettings();
  if (!apiKey) throw new LlmError('OpenRouter anahtarı yok.', 'config');
  if (!model) throw new LlmError('OpenRouter modeli ayarlanmamış.', 'config');
  return complete(model, apiKey, input, true);
}

async function complete(
  model: string,
  apiKey: string,
  input: { messages: ChatMessage[]; maxTokens: number },
  withReasoningOff: boolean,
): Promise<string> {
  const body: Record<string, unknown> = {
    model,
    messages: input.messages,
    temperature: 0,
    max_tokens: input.maxTokens,
  };
  if (withReasoningOff) {
    body.reasoning = { enabled: false, effort: 'none' };
    body.reasoning_effort = 'none';
  }

  let res: Response;
  try {
    res = await fetch(CHAT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://gunluk.app',
        'X-Title': 'Bugun',
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new LlmError('OpenRouter’a ulaşılamadı.', 'network');
  }

  if (res.status === 401 || res.status === 403) {
    throw new LlmError('OpenRouter anahtarı reddedildi.', 'auth');
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (withReasoningOff && res.status === 400) {
      return complete(model, apiKey, input, false);
    }
    throw new LlmError(`OpenRouter hatası (${res.status}): ${detail.slice(0, 180)}`, 'protocol');
  }

  const json = (await res.json()) as {
    choices?: { message?: { content?: unknown; reasoning?: unknown } }[];
  };
  const text = messageText(json.choices?.[0]?.message?.content);
  if (!text) throw new LlmError('OpenRouter boş yanıt döndürdü.', 'protocol');
  return text;
}

function messageText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') return part.text;
      return '';
    })
    .join('')
    .trim();
}

function extra(): Record<string, unknown> {
  const value = Constants.expoConfig?.extra;
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function readEnv(name: string, fromExtra: unknown): string {
  const fromProcess = typeof process !== 'undefined' ? process.env[name] : undefined;
  const value = (fromProcess || (typeof fromExtra === 'string' ? fromExtra : '')).trim();
  return value;
}
