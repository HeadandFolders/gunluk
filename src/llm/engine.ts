import type { LoadedModel } from './engine-types';

export type { EngineRequest, EngineResult, LoadedModel } from './engine-types';

/** Phone builds replace this with `engine.native.ts`. */
export async function loadContext(
  _modelPath: string,
  _onProgress: (progress: number) => void,
): Promise<LoadedModel> {
  throw new Error('Düzeltme modeli yalnızca telefonda çalışır.');
}
