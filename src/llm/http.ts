import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from './types';

export interface HttpProviderConfig {
  /** Base URL including the version segment, e.g. https://api.openai.com/v1 */
  baseUrl: string;
  model: string;
  apiKey?: string;
  label?: string;
}

/**
 * Talks the OpenAI chat-completions protocol.
 *
 * Deliberately one implementation for three very different backends: OpenAI
 * itself, Ollama on the desktop (`http://<lan-ip>:11434/v1`), and llama.cpp's
 * server. They all expose the same endpoint shape, so pointing the app at a
 * local Turkish model is a settings change rather than a code change.
 */
export function createHttpProvider(config: HttpProviderConfig): LlmProvider {
  const base = config.baseUrl.replace(/\/+$/, '');

  return {
    id: 'http',
    label: config.label ?? config.model,
    requiresNetwork: true,

    async complete(req: LlmRequest): Promise<LlmResponse> {
      if (!base) throw new LlmError('Model adresi ayarlanmamış.', 'config');
      if (!config.model) throw new LlmError('Model adı ayarlanmamış.', 'config');

      const body: Record<string, unknown> = {
        model: config.model,
        messages: req.messages,
        temperature: req.temperature ?? 0.2,
      };
      if (req.maxTokens) body.max_tokens = req.maxTokens;

      // Local servers commonly reject the json_schema response_format, so we
      // ask for it but never depend on it — parseJsonLoose covers the rest.
      if (req.jsonSchema) {
        body.response_format = {
          type: 'json_schema',
          json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: false },
        };
      }

      let res: Response;
      try {
        res = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
          },
          body: JSON.stringify(body),
          signal: req.signal,
        });
      } catch (cause) {
        throw new LlmError(
          `Modele ulaşılamadı (${base}). Ağ bağlantısını ve adresi kontrol et.`,
          'network',
        );
      }

      if (res.status === 401 || res.status === 403) {
        throw new LlmError('API anahtarı reddedildi.', 'auth');
      }

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        // Retry without the structured-output hint, which is the usual culprit
        // when a local server 400s on an otherwise valid request.
        if (res.status === 400 && req.jsonSchema) {
          return createHttpProvider(config).complete({ ...req, jsonSchema: undefined });
        }
        throw new LlmError(`Model hatası (${res.status}): ${detail.slice(0, 200)}`, 'protocol');
      }

      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
        usage?: { total_tokens?: number };
      };

      const text = json.choices?.[0]?.message?.content;
      if (typeof text !== 'string') {
        throw new LlmError('Model boş yanıt döndürdü.', 'protocol');
      }

      return { text, tokensUsed: json.usage?.total_tokens ?? 0 };
    },
  };
}

/**
 * Small models wrap JSON in prose or code fences even when told not to, so we
 * recover the first balanced object or array rather than trusting JSON.parse
 * on the whole response.
 */
export function parseJsonLoose<T>(raw: string): T {
  const trimmed = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // fall through to scanning
  }

  const start = trimmed.search(/[[{]/);
  if (start === -1) throw new LlmError('Yanıt JSON içermiyor.', 'parse');

  const open = trimmed[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < trimmed.length; i++) {
    const ch = trimmed[i];

    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(trimmed.slice(start, i + 1)) as T;
        } catch {
          throw new LlmError('Yanıt geçerli JSON değil.', 'parse');
        }
      }
    }
  }

  throw new LlmError('Yanıttaki JSON tamamlanmamış.', 'parse');
}
