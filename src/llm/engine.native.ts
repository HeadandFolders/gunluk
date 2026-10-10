import { initLlama, type LlamaContext } from 'llama.rn';

import type { EngineRequest, EngineResult, LoadedModel } from './engine-types';

export type { EngineRequest, EngineResult, LoadedModel } from './engine-types';

/** Kumru-2B uses the Llama 3 turn markers, not Qwen's. */
const STOP = ['<|eot_id|>', '<|end_of_text|>', '<|start_header_id|>'];
const CHAT_TEMPLATE =
  "{% set loop_messages = messages %}{% for message in loop_messages %}{% set content = '<|start_header_id|>' + message['role'] + '<|end_header_id|>\\n\\n'+ message['content'] | trim + '<|eot_id|>' %}{% if loop.index0 == 0 %}{% set content = bos_token + content %}{% endif %}{{ content }}{% endfor %}{% if add_generation_prompt %}{{ '<|start_header_id|>assistant<|end_header_id|>\\n\\n' }}{% endif %}";

/**
 * One in-process llama.cpp context. CPU only, one sequence: a 6 GB phone
 * cannot spare the extra KV cache that parallel slots reserve.
 */
export async function loadContext(
  modelPath: string,
  onProgress: (progress: number) => void,
): Promise<LoadedModel> {
  const params = {
    model: modelPath,
    n_ctx: 2048,
    n_batch: 512,
    n_ubatch: 128,
    n_parallel: 1,
    n_threads: 4,
    n_gpu_layers: 0,
    use_mlock: false,
    use_mmap: true,
    no_extra_bufts: true,
    use_progress_callback: true,
    flash_attn_type: 'off' as const,
  };

  let ctx: LlamaContext;
  try {
    ctx = await initLlama(params, onProgress);
  } catch (first) {
    const bare = modelPath.replace(/^file:\/\//, '');
    if (bare === modelPath) throw first;
    ctx = await initLlama({ ...params, model: bare }, onProgress);
  }

  return {
    async complete(request: EngineRequest): Promise<EngineResult> {
      const run = async (schema?: object) => {
        const result = await ctx.completion({
          messages: request.messages,
          chatTemplate: CHAT_TEMPLATE,
          jinja: true,
          n_predict: request.maxTokens,
          temperature: request.temperature,
          stop: STOP,
          response_format: schema
            ? { type: 'json_schema', json_schema: { schema, strict: false } }
            : undefined,
        });
        await ctx.clearCache(false);
        return result;
      };

      let result;
      try {
        result = await run(request.jsonSchema);
      } catch (cause) {
        await ctx.clearCache(false).catch(() => undefined);
        if (!request.jsonSchema) throw cause;
        result = await run(undefined);
      }

      const text = (result.content || result.text || '').trim();
      if (!text && request.jsonSchema) {
        const plain = await run(undefined);
        return {
          text: (plain.content || plain.text || '').trim(),
          tokens: plain.tokens_predicted ?? 0,
        };
      }

      return { text, tokens: result.tokens_predicted ?? 0 };
    },
  };
}
