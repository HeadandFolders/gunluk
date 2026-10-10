import { File } from 'expo-file-system';

import type { Db } from '../db/client';
import { recordAgentRun } from '../db/repo/agents';
import { budgetOpen, centsForTokens } from '../db/repo/budget';
import { effectiveSetting, getDeepApiKey, getSetting, SETTING_KEYS } from '../db/repo/settings';
import { lanReachable } from '../llm/deep';
import { DEFAULT_GEMINI_MODEL } from '../llm/gemini';
import { chatCompletionsBase, isGeminiBase } from '../llm/providers';
import { LlmError } from '../llm/types';

export type Recognition = {
  text: string;
  provider: string;
  model: string;
};

const PROMPT =
  'Transcribe the handwritten Turkish in this image. Return only the Turkish text, keeping line breaks. If nothing is readable, return an empty string.';

/**
 * Reads a page with Gemini when a key is set and the month's cap allows it,
 * otherwise with the desktop model when that machine is awake.
 */
export async function recognizeImage(db: Db, uri: string): Promise<Recognition> {
  if (!(await budgetOpen(db))) {
    throw new LlmError('Aylık harcama sınırına ulaşıldı. Metni kendin yazabilirsin.', 'config');
  }

  const file = new File(uri);
  const base64 = await file.base64();
  const mime = uri.toLowerCase().includes('.png') ? 'image/png' : 'image/jpeg';
  const key = await getDeepApiKey();

  if (key) {
    const model =
      effectiveSetting(SETTING_KEYS.deepModel, await getSetting(db, SETTING_KEYS.deepModel)) ||
      DEFAULT_GEMINI_MODEL;
    const baseUrl = chatCompletionsBase(
      effectiveSetting(SETTING_KEYS.deepBaseUrl, await getSetting(db, SETTING_KEYS.deepBaseUrl)),
    );
    const startedAt = Date.now();
    const read = isGeminiBase(baseUrl)
      ? await geminiVision(key, model, mime, base64)
      : await cloudVision(baseUrl, key, model, mime, base64);
    await recordAgentRun(db, {
      agent: 'ocr',
      startedAt,
      status: read.text ? 'ok' : 'error',
      tokensUsed: read.tokens,
      costCents: centsForTokens(read.tokens),
      errorText: read.text ? null : 'Metin okunamadı.',
    });
    if (!read.text) throw new LlmError('Yazı okunamadı. Metni kendin yazabilirsin.', 'parse');
    return { text: read.text, provider: isGeminiBase(baseUrl) ? 'gemini' : 'cloud', model };
  }

  const lanUrl = (await getSetting(db, SETTING_KEYS.deepLanBaseUrl))?.trim() ?? '';
  if (lanUrl && (await lanReachable(lanUrl))) {
    const model = effectiveSetting(SETTING_KEYS.deepLanModel, await getSetting(db, SETTING_KEYS.deepLanModel));
    const text = await lanVision(lanUrl, model, mime, base64);
    if (!text) throw new LlmError('Yazı okunamadı. Metni kendin yazabilirsin.', 'parse');
    return { text, provider: 'lan', model };
  }

  throw new LlmError(
    'Yazıyı okumak için Ayarlar’dan bir API anahtarı gerekir. Metni kendin yazabilirsin.',
    'config',
  );
}

async function geminiVision(
  apiKey: string,
  model: string,
  mime: string,
  base64: string,
): Promise<{ text: string; tokens: number }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: PROMPT },
              { inline_data: { mime_type: mime, data: base64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 1024 },
      }),
    });
  } catch {
    throw new LlmError('Modele ulaşılamadı.', 'network');
  }
  if (res.status === 401 || res.status === 403) throw new LlmError('API anahtarı kabul edilmedi.', 'auth');
  if (!res.ok) throw new LlmError('Model yazıyı okuyamadı.', 'protocol');

  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { totalTokenCount?: number };
  };
  const text = (body.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('')
    .trim();
  return { text, tokens: body.usageMetadata?.totalTokenCount ?? 0 };
}

async function cloudVision(
  baseUrl: string,
  apiKey: string,
  model: string,
  mime: string,
  base64: string,
): Promise<{ text: string; tokens: number }> {
  const text = await postVision(
    `${baseUrl.replace(/\/+$/, '')}/chat/completions`,
    model,
    mime,
    base64,
    { Authorization: `Bearer ${apiKey}` },
    'Modele ulaşılamadı.',
    'Model yazıyı okuyamadı.',
  );
  return { text, tokens: 0 };
}

async function lanVision(baseUrl: string, model: string, mime: string, base64: string): Promise<string> {
  const base = baseUrl.replace(/\/+$/, '');
  return postVision(
    `${base}/chat/completions`,
    model,
    mime,
    base64,
    {},
    'Bilgisayara ulaşılamadı.',
    'Bilgisayar yazıyı okuyamadı.',
  );
}

async function postVision(
  url: string,
  model: string,
  mime: string,
  base64: string,
  headers: Record<string, string>,
  networkMessage: string,
  protocolMessage: string,
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: PROMPT },
              { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } },
            ],
          },
        ],
      }),
    });
  } catch {
    throw new LlmError(networkMessage, 'network');
  }
  if (res.status === 401 || res.status === 403) throw new LlmError('API anahtarı kabul edilmedi.', 'auth');
  if (!res.ok) throw new LlmError(protocolMessage, 'protocol');
  const body = (await res.json()) as {
    choices?: { message?: { content?: string | { text?: string }[] } }[];
  };
  const content = body.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.map((part) => part.text ?? '').join('').trim();
  return '';
}
