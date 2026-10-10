import { createHttpProvider } from './http';
import type { LlmProvider } from './types';

/**
 * OpenAI-compatible hosts from the free-LLM directory. The base URL is what
 * the directory lists; a few hosts only speak chat completions on a sibling
 * path, and `chatCompletionsBase` points the request there.
 */
export type CloudProviderPreset = {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
};

export const GEMINI_CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';

export const CLOUD_PROVIDER_PRESETS: CloudProviderPreset[] = [
  { id: 'gemini', label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3-flash-preview' },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
  { id: 'nvidia', label: 'NVIDIA NIM', baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'z-ai/glm-5.3-flash' },
  { id: 'mistral', label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', model: 'open-mistral-7b' },
  { id: 'cerebras', label: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', model: 'llama3.1-70b' },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'huggingface', label: 'Hugging Face', baseUrl: 'https://router.huggingface.co/v1', model: 'meta-llama/Llama-3.1-8B-Instruct' },
  { id: 'siliconflow', label: 'SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen3-8B' },
  { id: 'sambanova', label: 'SambaNova', baseUrl: 'https://api.sambanova.ai/v1', model: 'DeepSeek-V3.1' },
  { id: 'cohere', label: 'Cohere', baseUrl: 'https://api.cohere.com/v2', model: 'command-r' },
  { id: 'xai', label: 'xAI', baseUrl: 'https://api.x.ai/v1', model: 'grok-3-mini' },
  { id: 'ollama', label: 'Ollama Cloud', baseUrl: 'https://ollama.com/api', model: 'deepseek-v4-flash' },
  { id: 'modelscope', label: 'ModelScope', baseUrl: 'https://api-inference.modelscope.cn/v1', model: 'Qwen/Qwen3.5-27B' },
  { id: 'opencode', label: 'OpenCode Zen', baseUrl: 'https://opencode.ai/zen/v1', model: 'deepseek-v4-flash-free' },
  { id: 'llm7', label: 'LLM7.io', baseUrl: 'https://api.llm7.io/v1', model: 'gpt-oss-20b' },
  { id: 'kilo', label: 'Kilo Code', baseUrl: 'https://api.kilo.ai/api/gateway', model: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
  { id: 'ovh', label: 'OVHcloud', baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', model: 'meta-llama-3_3-70b-instruct' },
  { id: 'aion', label: 'Aion Labs', baseUrl: 'https://api.aionlabs.ai/v1', model: 'aion-labs/aion-2.0' },
  { id: 'zai', label: 'Z AI', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.7-flash' },
  { id: 'agnes', label: 'Agnes AI', baseUrl: 'https://apihub.agnes-ai.com/v1', model: 'agnes-1.5-flash' },
  { id: 'alibaba', label: 'Alibaba', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'chutes', label: 'Chutes.ai', baseUrl: 'https://api.chutes.ai/v1', model: 'deepseek-ai/DeepSeek-R1' },
  { id: 'glhf', label: 'Glhf.chat', baseUrl: 'https://glhf.chat/api/openai/v1', model: 'meta-llama/Meta-Llama-3.1-70B-Instruct' },
  { id: 'ai21', label: 'AI21', baseUrl: 'https://api.ai21.com/studio/v1', model: 'jamba-mini' },
  { id: 'nscale', label: 'Nscale', baseUrl: 'https://inference.api.nscale.com/v1', model: 'llama-3.3-70b-instruct' },
  { id: 'nebius', label: 'Nebius', baseUrl: 'https://api.studio.nebius.com/v1', model: 'Qwen/Qwen3-235B-A22B' },
  { id: 'cloudflare', label: 'Cloudflare', baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' },
];

/** Which preset matches a saved address, including the chat-completions path. */
export function presetForBaseUrl(baseUrl: string): CloudProviderPreset | undefined {
  const folded = baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  return CLOUD_PROVIDER_PRESETS.find((preset) => {
    const listed = preset.baseUrl.replace(/\/+$/, '').toLowerCase();
    const chat = chatCompletionsBase(preset.baseUrl).replace(/\/+$/, '').toLowerCase();
    return folded === listed || folded === chat;
  });
}

/**
 * Chat-completions URL for a directory base.
 * Gemini, Cohere, and Ollama Cloud list a native root; their OpenAI-compatible
 * path is the one this app calls.
 */
export function chatCompletionsBase(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return GEMINI_CHAT_URL;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }
  const host = url.hostname;
  if (host === 'generativelanguage.googleapis.com' && !url.pathname.includes('/openai')) {
    return `${trimmed}/openai`;
  }
  if (host === 'api.cohere.com' || host === 'api.cohere.ai') {
    return 'https://api.cohere.com/compatibility/v1';
  }
  if (host === 'ollama.com') return 'https://ollama.com/v1';
  return trimmed;
}

export function isGeminiBase(baseUrl: string): boolean {
  try {
    return new URL(chatCompletionsBase(baseUrl)).hostname === 'generativelanguage.googleapis.com';
  } catch {
    return false;
  }
}

export function createCloudProvider(config: {
  apiKey: string;
  model: string;
  baseUrl: string;
}): LlmProvider {
  const baseUrl = chatCompletionsBase(config.baseUrl);
  const gemini = isGeminiBase(baseUrl);
  let host = '';
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    host = '';
  }
  return createHttpProvider({
    baseUrl,
    model: config.model,
    apiKey: config.apiKey,
    label: config.model,
    forceTemperature: gemini ? 1 : undefined,
    reasoningEffort: gemini ? 'minimal' : undefined,
    headers:
      host === 'openrouter.ai'
        ? { 'HTTP-Referer': 'https://gunluk.app', 'X-Title': 'Bugun' }
        : undefined,
  });
}
