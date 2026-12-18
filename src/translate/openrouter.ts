import type { Db } from '../db/client';
import { effectiveSetting, getDeepApiKey, getSetting, SETTING_KEYS } from '../db/repo/settings';
import { chatCompletionsBase } from '../llm/providers';
import { LlmError } from '../llm/types';
import { isFreeTierModel, RateLimitError, sendWith429Retry } from './rate-limit';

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
    host = 'invalid';
  }
  // Env wins when it is set. Otherwise the model saved in Ayarlar. Never a baked-in id.
  const fromEnv = process.env.EXPO_PUBLIC_OPENROUTER_MODEL?.trim() ?? '';
  const model = fromEnv || effectiveSetting(SETTING_KEYS.deepModel, modelRaw).trim();
  const apiKey = key?.trim() ?? '';
  if (host !== 'openrouter.ai' || !model || !apiKey) {
    console.warn(
      `[deathmode] openrouter settings rejected host=${host} modelSet=${Boolean(model)} keySet=${Boolean(apiKey)}`,
    );
    return null;
  }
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

type ChatInput = {
  messages: ChatMessage[];
  maxTokens: number;
  web?: WebSearch;
  temperature?: number;
  /** Deathmode preparation: retry 429s instead of failing the first one. */
  rateLimit?: boolean;
};

let notedFreeModel = false;

export async function openRouterChat(db: Db, input: ChatInput): Promise<string> {
  const reply = await openRouterReply(db, input);
  return reply.text;
}

/** Same call as `openRouterChat`, plus the url_citation snippets from a web search. */
export async function openRouterReply(db: Db, input: ChatInput): Promise<OpenRouterReply> {
  const settings = await openRouterSettings(db);
  if (!settings) throw new LlmError('Ayarlar’da OpenRouter modeli ve anahtarı yok.', 'config');
  if (input.rateLimit && !notedFreeModel && isFreeTierModel(settings.model)) {
    notedFreeModel = true;
    console.warn(`[deathmode] configured model looks free-tier: ${settings.model}`);
  }
  return complete(settings, input, true);
}

async function complete(
  settings: OpenRouterSettings,
  input: ChatInput,
  withReasoningOff: boolean,
): Promise<OpenRouterReply> {
  const body: Record<string, unknown> = {
    model: settings.model,
    messages: input.messages,
    temperature: input.temperature ?? 0,
    max_tokens: input.maxTokens,
  };
  if (input.web) {
    body.plugins = [
      {
        id: 'web',
        engine: 'exa',
        max_results: input.web.maxResults,
        ...(input.web.includeDomains?.length ? { include_domains: input.web.includeDomains } : {}),
      },
    ];
  }
  if (withReasoningOff) {
    body.reasoning = { enabled: false, effort: 'none' };
    body.reasoning_effort = 'none';
  }

  const url = `${settings.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  console.warn(
    `[deathmode] request model=${settings.model} url=${url} web=${Boolean(input.web)} maxTokens=${input.maxTokens}`,
  );

  const send = () =>
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
        'HTTP-Referer': 'https://gunluk.app',
        'X-Title': 'Bugun',
      },
      body: JSON.stringify(body),
    });

  let res: Response;
  try {
    res = input.rateLimit
      ? await sendWith429Retry(send, (ms) => new Promise((resolve) => setTimeout(resolve, ms)), (body) =>
          console.warn(`[deathmode] HTTP 429\n${body}`),
        )
      : await send();
  } catch (err) {
    if (err instanceof RateLimitError) throw err;
    console.warn(`[deathmode] request failed: ${err instanceof Error ? err.message : 'network'}`);
    throw new LlmError('OpenRouter’a ulaşılamadı.', 'network');
  }

  if (res.status === 401 || res.status === 403) {
    const detail = await res.text().catch(() => '');
    console.warn(`[deathmode] HTTP ${res.status} ${detail.slice(0, 500)}`);
    throw new LlmError('OpenRouter anahtarı reddedildi.', 'auth', res.status);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.warn(`[deathmode] HTTP ${res.status} ${detail.slice(0, 500)}`);
    if (withReasoningOff && res.status === 400) {
      return complete(settings, input, false);
    }
    if (res.status === 400 && input.web?.includeDomains?.length) {
      return complete(settings, { ...input, web: { maxResults: input.web.maxResults } }, withReasoningOff);
    }
    throw new LlmError(`OpenRouter hatası (${res.status}): ${detail.slice(0, 180)}`, 'protocol', res.status);
  }

  const json = (await res.json()) as {
    choices?: { message?: unknown; finish_reason?: string }[];
    error?: { message?: string };
  };
  const message = json.choices?.[0]?.message;
  const text = assistantText(message);
  const citations = readWebCitations(message);
  console.warn(
    `[deathmode] HTTP 200 textChars=${text.length} citations=${citations.length} excerptChars=${citations.map((cite) => cite.content.length).join(',') || 'none'} finish=${json.choices?.[0]?.finish_reason ?? ''}`,
  );
  if (!text) {
    console.warn(`[deathmode] empty reply ${JSON.stringify(json).slice(0, 800)}`);
    throw new LlmError('OpenRouter boş yanıt döndürdü.', 'protocol', 200);
  }
  if (input.web && citations.length > 0 && citations.every((cite) => !cite.content)) {
    console.warn(`[deathmode] citations have no excerpts ${JSON.stringify(message).slice(0, 800)}`);
  }
  return { text, citations };
}

/** Search excerpts from an assistant message. A title alone is not an excerpt. */
export function readWebCitations(message: unknown): WebCitation[] {
  if (!message || typeof message !== 'object') return [];
  const row = message as Record<string, unknown>;
  const found: WebCitation[] = [];
  collectCitations(found, row.annotations);
  collectCitations(found, row.citations);
  if (Array.isArray(row.content)) {
    for (const part of row.content) {
      if (!part || typeof part !== 'object') continue;
      const item = part as Record<string, unknown>;
      if (item.type === 'url_citation') collectCitations(found, [item]);
      if (Array.isArray(item.annotations)) collectCitations(found, item.annotations);
    }
  }
  return found;
}

function collectCitations(found: WebCitation[], annotations: unknown): void {
  if (!Array.isArray(annotations)) return;
  for (const item of annotations) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const nested =
      row.url_citation && typeof row.url_citation === 'object'
        ? (row.url_citation as Record<string, unknown>)
        : row;
    const url = typeof nested.url === 'string' ? nested.url.trim() : '';
    if (!url) continue;
    const content = excerptOf(nested);
    if (!content) {
      console.warn(`[deathmode] citation has no excerpt keys=${Object.keys(nested).join(',')} url=${url.slice(0, 140)}`);
    }
    found.push({
      url,
      title: typeof nested.title === 'string' ? nested.title : '',
      content,
    });
  }
}

function excerptOf(row: Record<string, unknown>): string {
  const bits: string[] = [];
  for (const key of ['content', 'snippet', 'text', 'highlight', 'highlights']) {
    pushExcerpt(bits, row[key]);
  }
  return bits.join('\n');
}

function pushExcerpt(bits: string[], value: unknown): void {
  if (typeof value === 'string') {
    if (value.trim()) bits.push(value);
    return;
  }
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (typeof item === 'string') {
      if (item.trim()) bits.push(item);
    } else if (item && typeof item === 'object') {
      const text = (item as { text?: unknown }).text;
      if (typeof text === 'string' && text.trim()) bits.push(text);
    }
  }
}

/**
 * Visible reply. Reasoning models often leave `content` empty and put the
 * JSON in `reasoning` once the token budget is spent on thinking.
 */
export function assistantText(message: unknown): string {
  if (!message || typeof message !== 'object') return '';
  const row = message as Record<string, unknown>;
  const spoken = readParts(row.content).trim();
  const thought = readParts(row.reasoning_content ?? row.reasoning).trim();
  if (spoken && (/[\[{]/.test(spoken) || !thought)) return spoken;
  if (thought) return thought;
  if (spoken) return spoken;
  if (!Array.isArray(row.reasoning_details)) return '';
  return row.reasoning_details
    .map((detail) => {
      if (!detail || typeof detail !== 'object') return '';
      const item = detail as Record<string, unknown>;
      return readParts(item.text ?? item.content ?? item.summary);
    })
    .join('')
    .trim();
}

function readParts(content: unknown): string {
  if (typeof content === 'string') return content;
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    const row = content as Record<string, unknown>;
    if (typeof row.text === 'string') return row.text;
    if (typeof row.content === 'string') return row.content;
    return '';
  }
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (!part || typeof part !== 'object') return '';
      const text = (part as { text?: unknown }).text;
      return typeof text === 'string' ? text : '';
    })
    .join('');
}
