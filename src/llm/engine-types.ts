import type { LlmMessage } from './types';

export interface EngineRequest {
  messages: LlmMessage[];
  temperature: number;
  maxTokens: number;
  jsonSchema?: object;
}

export interface EngineResult {
  text: string;
  tokens: number;
}

export interface LoadedModel {
  complete(request: EngineRequest): Promise<EngineResult>;
}
