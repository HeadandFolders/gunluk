import type { Db } from '../db/client';
import { effectiveSetting, getDeepApiKey, getSetting, SETTING_KEYS } from '../db/repo/settings';
import { chatCompletionsBase } from '../llm/providers';
import { LlmError } from '../llm/types';

export const TRANSLATION_SYSTEM_PROMPT =
  'You translate Turkish to English for a language learner. Return ONLY valid JSON, no markdown. For each sentence return: {id, translation, words: [{surface, lemma, meaning}]}. \'surface\' is the word exactly as written, \'lemma\' is its dictionary form, \'meaning\' is a short English gloss (1-3 words) for how it is used in THIS sentence.';

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export interface OpenRouterSettings {
  model: string;
  apiKey: string;
  baseUrl: string;
}

/**
 * The only place that talks to OpenRouter.
 * The model id and key are whatever the user saved under Ayarlar → Düzeltme modeli.
 */
export async function openRouterSettings(db: Db): Promise<OpenRouterSettings | null> {
  const [key, modelRaw, baseRaw] = await Promise.all([
    getDeepApiKey(),
    getSetting(db, SETTING_KEYS.deepModel),
    getSetting(db, SETTING_KEYS.deepBaseUrl),
  ]);
  const baseUrl = chatCompletionsBase(effectiveSetting(SETTING_KEYS.deepBaseUrl, baseRaw));
  let host = '';
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    return null;
  }
  if (host !== 'openrouter.ai') return null;
  // Env wins when it is set. Otherwise the model saved in Ayarlar. Never a baked-in id.
  const fromEnv = process.env.EXPO_PUBLIC_OPENROUTER_MODEL?.trim() ?? '';
  const model = fromEnv || effectiveSetting(SETTING_KEYS.deepModel, modelRaw).trim();
  const apiKey = key?.trim() ?? '';
  if (!model || !apiKey) return null;
  return { model, apiKey, baseUrl };
}

export function paragraphTokenBudget(paragraph: string, sentenceCount: number): number {
  const words = paragraph.split(/\s+/).filter(Boolean).length;
  return Math.min(1400, Math.max(160, words * 24 + sentenceCount * 30));
}

export interface WebCitation {
  url: string;
  title: string;
  content: string;
}

export interface OpenRouterReply {
  text: string;
  citations: WebCitation[];
}

/** Optional web plugin. `includeDomains` is OpenRouter's domain filter. */
export interface WebSearch {
  maxResults: number;
  includeDomains?: string[];
}

export async function openRouterChat(
  db: Db,
  input: { messages: ChatMessage[]; maxTokens: number; web?: WebSearch },
): Promise<string> {
  const reply = await openRouterReply(db, input);
  return reply.text;
}

/** Same call as `openRouterChat`, plus the url_citation snippets from a web search. */
export async function openRouterReply(
  db: Db,
  input: { messages: ChatMessage[]; maxTokens: number; web?: WebSearch },
): Promise<OpenRouterReply> {
  const settings = await openRouterSettings(db);
  if (!settings) throw new LlmError('Ayarlar’da OpenRouter modeli ve anahtarı yok.', 'config');
  return complete(settings, input, true);
}

async function complete(
  settings: OpenRouterSettings,
  input: { messages: ChatMessage[]; maxTokens: number; web?: WebSearch },
  withReasoningOff: boolean,
): Promise<OpenRouterReply> {
  const body: Record<string, unknown> = {
    model: settings.model,
    messages: input.messages,
    temperature: 0,
    max_tokens: input.maxTokens,
  };
  if (input.web) {
    body.plugins = [
      {
        id: 'web',
        max_results: input.web.maxResults,
        ...(input.web.includeDomains?.length ? { include_domains: input.web.includeDomains } : {}),
      },
    ];
  }
  if (withReasoningOff) {
    body.reasoning = { enabled: false, effort: 'none' };
    body.reasoning_effort = 'none';
  }

  let res: Response;
  try {
    res = await fetch(`${settings.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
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
      return complete(settings, input, false);
    }
    if (res.status === 400 && input.web?.includeDomains?.length) {
      return complete(settings, { ...input, web: { maxResults: input.web.maxResults } }, withReasoningOff);
    }
    throw new LlmError(`OpenRouter hatası (${res.status}): ${detail.slice(0, 180)}`, 'protocol');
  }

  const json = (await res.json()) as {
    choices?: { message?: { content?: unknown; annotations?: unknown } }[];
  };
  const message = json.choices?.[0]?.message;
  const text = messageText(message?.content);
  if (!text) throw new LlmError('OpenRouter boş yanıt döndürdü.', 'protocol');
  return { text, citations: citationsOf(message?.annotations) };
}

function citationsOf(annotations: unknown): WebCitation[] {
  if (!Array.isArray(annotations)) return [];
  const out: WebCitation[] = [];
  for (const ann of annotations) {
    if (!ann || typeof ann !== 'object') continue;
    const row = ann as { type?: unknown; url_citation?: unknown };
    if (row.type !== 'url_citation' || !row.url_citation || typeof row.url_citation !== 'object') continue;
    const cite = row.url_citation as { url?: unknown; title?: unknown; content?: unknown };
    if (typeof cite.url !== 'string' || !cite.url.trim()) continue;
    out.push({
      url: cite.url.trim(),
      title: typeof cite.title === 'string' ? cite.title : '',
      content: typeof cite.content === 'string' ? cite.content : '',
    });
  }
  return out;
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
