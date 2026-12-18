export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  /** When set, the provider should constrain output to this JSON Schema. */
  jsonSchema?: { name: string; schema: object };
  signal?: AbortSignal;
}

export interface LlmResponse {
  text: string;
  tokensUsed: number;
}

export interface LlmProvider {
  id: string;
  label: string;
  /** False for on-device providers; the pipeline uses this to explain failures. */
  requiresNetwork: boolean;
  complete(req: LlmRequest): Promise<LlmResponse>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly kind: 'config' | 'network' | 'auth' | 'protocol' | 'parse',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}
