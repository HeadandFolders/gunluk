import type { WebCitation } from '../translate/openrouter';

const SEARCH_KEYS = new Set([
  'annotations',
  'citations',
  'groundingMetadata',
  'groundingChunks',
  'search_results',
  'raw_search_results',
  'tool_calls',
  'sources',
  'web',
  'retrievedContext',
]);

const EXCERPT_KEYS = ['content', 'snippet', 'snippets', 'description', 'text', 'highlight', 'highlights', 'excerpt'];

/** The model's JSON, plus excerpts taken from the search payload and not from the answer itself. */
export function readSearchReply(payload: unknown): { text: string; citations: WebCitation[] } {
  return { text: answerFrom(payload), citations: citationsFrom(payload) };
}

function answerFrom(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const row = payload as Record<string, unknown>;
  const fromOutputs = outputsText(row.outputs);
  if (fromOutputs) return fromOutputs;
  const fromResponses = outputsText(row.output);
  if (fromResponses) return fromResponses;
  const choice = Array.isArray(row.choices) ? row.choices[0] : undefined;
  if (choice && typeof choice === 'object') {
    const message = (choice as { message?: unknown }).message;
    const text = messageText(message);
    if (text) return text;
  }
  const candidates = Array.isArray(row.candidates) ? row.candidates[0] : undefined;
  if (candidates && typeof candidates === 'object') {
    const content = (candidates as { content?: { parts?: unknown } }).content;
    const parts = content && typeof content === 'object' ? content.parts : undefined;
    const text = joinText(parts);
    if (text) return text;
  }
  return '';
}

function outputsText(outputs: unknown): string {
  if (!Array.isArray(outputs)) return '';
  const bits: string[] = [];
  for (const entry of outputs) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (row.type !== 'message.output' && row.type !== 'message' && row.role !== 'assistant') continue;
    const text = joinText(row.content);
    if (text) bits.push(text);
  }
  return bits.join('\n');
}

function messageText(message: unknown): string {
  if (!message || typeof message !== 'object') return '';
  return joinText((message as { content?: unknown }).content);
}

function joinText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  const bits: string[] = [];
  for (const part of content) {
    if (typeof part === 'string') {
      if (part.trim()) bits.push(part);
      continue;
    }
    if (!part || typeof part !== 'object') continue;
    const row = part as Record<string, unknown>;
    if (row.type === 'tool_reference' || row.type === 'url_citation') continue;
    if (typeof row.text === 'string' && row.text.trim()) bits.push(row.text);
  }
  return bits.join('').trim();
}

function citationsFrom(payload: unknown): WebCitation[] {
  const found: WebCitation[] = [];
  walk(payload, false, found);
  return found;
}

function walk(node: unknown, inSearch: boolean, found: WebCitation[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, inSearch, found);
    return;
  }
  const row = node as Record<string, unknown>;
  const type = typeof row.type === 'string' ? row.type : '';
  const name = typeof row.name === 'string' ? row.name : '';
  const searchHere =
    inSearch ||
    type === 'tool.execution' ||
    type === 'tool_result' ||
    type === 'url_citation' ||
    name === 'web_search' ||
    name === 'web_search_premium';

  if (!searchHere && (type === 'message.output' || row.role === 'assistant')) {
    for (const key of ['annotations', 'citations']) walk(row[key], true, found);
    return;
  }

  if (searchHere && typeof row.content === 'string') {
    try {
      walk(JSON.parse(row.content), true, found);
    } catch {
      /* The string is a snippet, not a JSON document. */
    }
  }

  const nested = row.url_citation && typeof row.url_citation === 'object' ? (row.url_citation as Record<string, unknown>) : row;
  const url = httpUrl(nested);
  const content = excerptOf(nested);
  if (searchHere && url && content) {
    found.push({ url, title: typeof nested.title === 'string' ? nested.title : '', content });
  }

  for (const [key, value] of Object.entries(row)) {
    if (key === 'content' && typeof value === 'string') continue;
    if (key === 'url_citation') continue;
    walk(value, searchHere || SEARCH_KEYS.has(key), found);
  }
}

function httpUrl(row: Record<string, unknown>): string {
  for (const key of ['url', 'uri', 'link', 'source_url']) {
    const value = row[key];
    if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) return value.trim();
  }
  return '';
}

function excerptOf(row: Record<string, unknown>): string {
  const bits: string[] = [];
  for (const key of EXCERPT_KEYS) pushExcerpt(bits, row[key]);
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
