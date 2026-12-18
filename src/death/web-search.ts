import { LlmError } from '../llm/types';
import type { CloudSettings } from '../llm/ask-cloud';
import { sendWith429Retry, sleep } from '../translate/rate-limit';
import type { OpenRouterReply } from '../translate/openrouter';

import { readSearchReply } from './search-reply';

type SearchCall = {
  messages: { role: 'system' | 'user'; content: string }[];
  maxTokens: number;
  temperature?: number;
};

/**
 * Reverso search for a saved address that is not OpenRouter.
 * The provider's own web-search tool returns the excerpts. A sentence is kept
 * only when it appears in those excerpts.
 */
export async function providerWebSearch(settings: CloudSettings, input: SearchCall): Promise<OpenRouterReply> {
  const prompt = input.messages.map((message) => message.content).join('\n\n');
  console.warn(`[deathmode] reverso search host=${settings.host} model=${settings.model}`);
  const payload = await postSearch(settings, prompt, input.maxTokens);
  const reply = readSearchReply(payload);
  console.warn(`[deathmode] reverso search citations=${reply.citations.length} answerChars=${reply.text.length}`);
  return reply;
}

async function postSearch(settings: CloudSettings, prompt: string, maxTokens: number): Promise<unknown> {
  if (settings.host === 'api.mistral.ai') return mistralSearch(settings, prompt, maxTokens);
  if (settings.host === 'generativelanguage.googleapis.com') return geminiSearch(settings, prompt, maxTokens);
  if (settings.host === 'api.openai.com') return openaiSearch(settings, prompt, maxTokens);
  if (settings.host === 'api.x.ai') return xaiSearch(settings, prompt, maxTokens);
  return chatToolSearch(settings, prompt, maxTokens);
}

async function mistralSearch(settings: CloudSettings, prompt: string, maxTokens: number): Promise<unknown> {
  const url = `${apiRoot(settings.baseUrl)}/conversations`;
  try {
    return await postJson(url, settings.apiKey, {
      model: settings.model,
      inputs: [{ role: 'user', content: prompt }],
      tools: [{ type: 'web_search' }],
      completion_args: { temperature: 0, max_tokens: maxTokens },
    });
  } catch (err) {
    if (!(err instanceof LlmError) || err.status !== 400) throw err;
    console.warn('[deathmode] mistral search retry without completion_args');
    return postJson(url, settings.apiKey, {
      model: settings.model,
      inputs: prompt,
      tools: [{ type: 'web_search' }],
    });
  }
}

async function geminiSearch(settings: CloudSettings, prompt: string, maxTokens: number): Promise<unknown> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model)}:generateContent`;
  return postJson(
    url,
    settings.apiKey,
    {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 1, maxOutputTokens: maxTokens },
    },
    { 'x-goog-api-key': settings.apiKey },
  );
}

async function openaiSearch(settings: CloudSettings, prompt: string, maxTokens: number): Promise<unknown> {
  return postJson('https://api.openai.com/v1/responses', settings.apiKey, {
    model: settings.model,
    input: prompt,
    tools: [{ type: 'web_search' }],
    max_output_tokens: maxTokens,
  });
}

async function xaiSearch(settings: CloudSettings, prompt: string, maxTokens: number): Promise<unknown> {
  return postJson(`${apiRoot(settings.baseUrl)}/chat/completions`, settings.apiKey, {
    model: settings.model,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: maxTokens,
    temperature: 0,
    search_parameters: { mode: 'on', return_citations: true, max_search_results: 8 },
  });
}

async function chatToolSearch(settings: CloudSettings, prompt: string, maxTokens: number): Promise<unknown> {
  return postJson(`${apiRoot(settings.baseUrl)}/chat/completions`, settings.apiKey, {
    model: settings.model,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: maxTokens,
    temperature: 0,
    tools: [{ type: 'web_search' }],
  });
}

async function postJson(
  url: string,
  apiKey: string,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Promise<unknown> {
  let res: Response;
  try {
    res = await sendWith429Retry(
      () =>
        fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            ...extraHeaders,
          },
          body: JSON.stringify(body),
        }),
      sleep,
      (responseBody) => console.warn(`[deathmode] HTTP 429\n${responseBody}`),
    );
  } catch (err) {
    if (err instanceof LlmError) throw err;
    throw new LlmError(`Modele ulaşılamadı (${url}).`, 'network');
  }
  if (res.status === 401 || res.status === 403) {
    throw new LlmError('API anahtarı reddedildi.', 'auth', res.status);
  }
  const raw = await res.text();
  if (!res.ok) {
    console.warn(`[deathmode] reverso search HTTP ${res.status} host=${safeHost(url)}\n${raw.slice(0, 2000)}`);
    throw new LlmError(`Model hatası (${res.status}): ${raw.slice(0, 200)}`, 'protocol', res.status);
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new LlmError('Model boş yanıt döndürdü.', 'protocol', res.status);
  }
}

function apiRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'invalid';
  }
}
