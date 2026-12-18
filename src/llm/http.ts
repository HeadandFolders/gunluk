import { parseRetryAfter, rateLimitReason, RateLimitError } from '../translate/rate-limit';
import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from './types';

export interface HttpProviderConfig {
  /** Base URL including the version segment, e.g. https://api.openai.com/v1 */
  baseUrl: string;
  model: string;
  apiKey?: string;
  label?: string;
  /**
   * Overrides the caller's temperature. Gemini 3.x degrades below 1.0 — Google
   * warns it can loop — so that backend pins it rather than passing ours on.
   */
  forceTemperature?: number;
  /** Thinking budget for reasoning models that accept the OpenAI spelling. */
  reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high';
  /** Extra headers. OpenRouter wants a referer; most providers ignore this. */
  headers?: Record<string, string>;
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

  /**
   * Gemini thinking models often stop after the private thought and leave
   * `content` empty (HTTP 200, finish_reason stop). The JSON is sometimes in
   * `reasoning_content` instead. When neither holds an answer, one retry
   * without the schema usually produces the text.
   */
  async function request(req: LlmRequest, retried: boolean): Promise<LlmResponse> {
    if (!base) throw new LlmError('Model adresi ayarlanmamış.', 'config');
    if (!config.model) throw new LlmError('Model adı ayarlanmamış.', 'config');

    const body: Record<string, unknown> = {
      model: config.model,
      messages: req.messages,
      temperature: config.forceTemperature ?? req.temperature ?? 0.2,
    };
    if (req.maxTokens) body.max_tokens = req.maxTokens;
    if (config.reasoningEffort) body.reasoning_effort = config.reasoningEffort;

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
          ...config.headers,
        },
        body: JSON.stringify(body),
        signal: req.signal,
      });
    } catch (cause) {
      const local = base.includes('127.0.0.1') || base.includes('localhost');
      throw new LlmError(
        local
          ? 'Telefondaki model hazır değil. Uygulama açılınca yüklenir; biraz bekleyip tekrar dene.'
          : `Modele ulaşılamadı (${base}). Ağ bağlantısını ve adresi kontrol et.`,
        'network',
      );
    }

    if (res.status === 401 || res.status === 403) {
      throw new LlmError('API anahtarı reddedildi.', 'auth');
    }

    if (res.status === 429) {
      const body = await res.text().catch(() => '');
      console.warn(`[deathmode] HTTP 429\n${body}`);
      const parsed = rateLimitReason(body);
      throw new RateLimitError(parsed.daily, parsed.reason, parseRetryAfter(res.headers.get('Retry-After')));
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');

      // Gemini answers a bad key with 400 INVALID_ARGUMENT rather than 401,
      // so catch it here or the schema retry below burns a second request.
      if (res.status === 400 && /api key/i.test(detail)) {
        throw new LlmError('API anahtarı geçersiz. Ayarlar’dan yeniden gir.', 'auth');
      }

      // Many OpenAI-compatible hosts reject json_schema or reasoning_effort.
      // One retry without those fields; a second 400 is a real error.
      if (!retried && res.status === 400 && (req.jsonSchema || config.reasoningEffort)) {
        return createHttpProvider({ ...config, reasoningEffort: undefined }).complete({
          ...req,
          jsonSchema: undefined,
        });
      }
      throw new LlmError(`Model hatası (${res.status}): ${detail.slice(0, 200)}`, 'protocol');
    }

    const json = (await res.json()) as {
      choices?: { message?: ChatMessage; finish_reason?: string }[];
      usage?: { total_tokens?: number };
    };

    const choice = json.choices?.[0];
    const text = answerText(choice?.message);
    if (!text) {
      const reason = choice?.finish_reason ?? '';
      if (!retried && !isBlocked(reason)) {
        return request({ ...req, jsonSchema: undefined }, true);
      }
      throw new LlmError(
        reason === 'length'
          ? 'Model yanıtı yarıda kesildi. Tekrar dene.'
          : isBlocked(reason)
            ? 'Model bu yazıyı yanıtlamadı.'
            : 'Model boş yanıt döndürdü.',
        'protocol',
      );
    }

    return { text, tokensUsed: json.usage?.total_tokens ?? 0 };
  }

  return {
    id: 'http',
    label: config.label ?? config.model,
    requiresNetwork: true,

    async complete(req: LlmRequest): Promise<LlmResponse> {
      return request(req, false);
    },
  };
}

interface ChatMessage {
  content?: unknown;
  reasoning_content?: unknown;
  reasoning?: unknown;
}

/** Visible answer, or a thought trace that actually contains the JSON. */
function answerText(message: ChatMessage | undefined): string {
  const spoken = readContent(message?.content).trim();
  if (spoken) return spoken;
  const thought = readContent(message?.reasoning_content ?? message?.reasoning).trim();
  return /[\[{]/.test(thought) ? thought : '';
}

function readContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    const text = (content as { text?: unknown }).text;
    return typeof text === 'string' ? text : '';
  }
  if (!Array.isArray(content)) return '';

  const parts = content.map((part) => {
    if (!part || typeof part !== 'object') return { text: '', thought: false };
    const row = part as { text?: unknown; thought?: unknown; type?: unknown };
    const type = typeof row.type === 'string' ? row.type : '';
    return {
      text: typeof row.text === 'string' ? row.text : '',
      thought: row.thought === true || type === 'reasoning' || type === 'thinking',
    };
  });
  const spoken = parts.filter((part) => !part.thought).map((part) => part.text).join('');
  if (spoken.trim()) return spoken;
  return parts.map((part) => part.text).join('');
}

function isBlocked(reason: string): boolean {
  return /content_filter|safety|recitation/i.test(reason);
}

/**
 * Small models wrap JSON in prose or code fences even when told not to, so we
 * recover the first balanced object or array rather than trusting JSON.parse
 * on the whole response. Thinking models also truncate mid-object when the
 * shared token budget runs out — close the open string/brackets so a partial
 * answer is still usable.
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

  const slice = trimmed.slice(start);
  const balanced = firstBalancedJson(slice);
  if (balanced) {
    try {
      return JSON.parse(balanced) as T;
    } catch {
      throw new LlmError('Yanıt geçerli JSON değil.', 'parse');
    }
  }

  const repaired = repairTruncatedJson(slice);
  if (repaired) {
    try {
      return JSON.parse(repaired) as T;
    } catch {
      // fall through
    }
  }

  throw new LlmError('Yanıttaki JSON tamamlanmamış.', 'parse');
}

function firstBalancedJson(text: string): string | null {
  const open = text[0];
  if (open !== '{' && open !== '[') return null;
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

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
      if (depth === 0) return text.slice(0, i + 1);
    }
  }

  return null;
}

/** Closes a cut-off object/array so completed fields (and items) survive. */
function repairTruncatedJson(text: string): string | null {
  let inString = false;
  let escaped = false;
  const stack: string[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      if (inString) escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']');
    else if (ch === '}' || ch === ']') {
      if (!stack.length || stack[stack.length - 1] !== ch) return null;
      stack.pop();
    }
  }

  if (!stack.length) return null;

  let out = text;
  if (inString) out += '"';

  // Drop a trailing comma / colon so closers form valid JSON.
  out = out.replace(/,\s*$/, '').replace(/:\s*$/, ':null');
  // An unfinished key (`{"a":1,"b`) cannot be closed usefully — trim it.
  out = out.replace(/,\s*"[^"]*$/, '');

  while (stack.length) out += stack.pop();
  // Models often leave a comma before the point of truncation.
  return out.replace(/,\s*([}\]])/g, '$1');
}
