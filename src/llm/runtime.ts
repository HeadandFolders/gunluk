import { Directory, File, Paths } from 'expo-file-system';

import { loadContext, type LoadedModel } from './engine';
import { LlmError, type LlmRequest, type LlmResponse } from './types';

export const LOCAL_MODEL_ID = 'Kumru-2B';
const MODEL_FILE = 'kumru-2b-Q4_K_M.gguf';
const MODEL_URL =
  'https://huggingface.co/icecubetr/Kumru-2B-GGUF/resolve/main/kumru-2b-Q4_K_M.gguf?download=true';

/** Q4_K_M is about 1.46 GB. Anything smaller is a partial download. */
const MIN_MODEL_BYTES = 1_300_000_000;
const DOWNLOAD_HEADROOM_BYTES = 1_700_000_000;

/** Left behind by the previous on-phone model. Removed so Kumru has room. */
const RETIRED_FILES = ['qwen2.5-1.5b-instruct-q4_k_m.gguf', 'qwen2.5-1.5b-instruct-q4_k_m.gguf.part'];

const SHARED_COPIES = [
  `file:///storage/emulated/0/Download/${MODEL_FILE}`,
  `file:///sdcard/Download/${MODEL_FILE}`,
];

export type ModelPhase = 'idle' | 'downloading' | 'loading' | 'ready' | 'error';

export interface ModelStatus {
  phase: ModelPhase;
  /** 0–1 while downloading or loading. */
  progress: number;
  message: string;
}

const listeners = new Set<(status: ModelStatus) => void>();
let status: ModelStatus = { phase: 'idle', progress: 0, message: '' };
let boot: Promise<void> | null = null;
let context: LoadedModel | null = null;
let queue: Promise<unknown> = Promise.resolve();

export function getModelStatus(): ModelStatus {
  return status;
}

export function subscribeModel(listener: (status: ModelStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setStatus(next: ModelStatus) {
  status = next;
  for (const listener of listeners) listener(status);
}

export function localModelReady(): boolean {
  return status.phase === 'ready' && context !== null;
}

/** Starts the download and loads the GGUF. Safe to call more than once. */
export function startLocalModel(): Promise<void> {
  if (status.phase === 'ready' && context) return Promise.resolve();
  if (!boot) {
    boot = runBoot().catch((error) => {
      boot = null;
      throw error;
    });
  }
  return boot;
}

export function retryLocalModel(): Promise<void> {
  if (status.phase === 'error') boot = null;
  return startLocalModel();
}

export async function ensureLocalModel(): Promise<void> {
  try {
    await startLocalModel();
  } catch (error) {
    if (error instanceof LlmError) throw error;
    throw new LlmError(status.message || 'Model yüklenemedi.', 'config');
  }
}

/** One completion at a time. The context holds a single sequence. */
export function completeWithLocalModel(req: LlmRequest): Promise<LlmResponse> {
  const job = queue.then(async () => {
    if (!context) {
      throw new LlmError(status.message || 'Model hazır değil.', 'config');
    }
    try {
      const result = await context.complete({
        messages: req.messages,
        temperature: req.temperature ?? 0.2,
        maxTokens: req.maxTokens ?? 512,
        jsonSchema: req.jsonSchema?.schema,
      });
      if (!result.text) throw new LlmError('Model boş yanıt döndürdü.', 'protocol');
      return { text: result.text, tokensUsed: result.tokens };
    } catch (error) {
      if (error instanceof LlmError) throw error;
      const detail = error instanceof Error ? error.message.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
      throw new LlmError(detail ? `Model yanıt veremedi. ${detail}` : 'Model yanıt veremedi.', 'protocol');
    }
  });
  queue = job.then(
    () => undefined,
    () => undefined,
  );
  return job;
}

async function runBoot(): Promise<void> {
  try {
    const file = await ensureModelFile();
    setStatus({ phase: 'loading', progress: 0, message: 'Model yükleniyor…' });
    context = await loadContext(file.uri, (value) => {
      const progress = value > 1 ? value / 100 : value;
      const pct = Math.min(99, Math.round(progress * 100));
      setStatus({ phase: 'loading', progress, message: `Model yükleniyor… ${pct}%` });
    });
    setStatus({ phase: 'ready', progress: 1, message: 'Model hazır' });
  } catch (error) {
    context = null;
    const message = messageFor(error);
    setStatus({ phase: 'error', progress: 0, message });
    throw new LlmError(message, 'config');
  }
}

function messageFor(error: unknown): string {
  const detail = error instanceof Error ? error.message.replace(/\s+/g, ' ').trim() : '';
  if (status.phase === 'downloading' || /indir|network|unable to download/i.test(detail)) {
    return 'Model indirilemedi. İnternet açıkken tekrar dene.';
  }
  if (/boş alan|yeterli alan/i.test(detail)) return detail;
  const short = detail.slice(0, 140);
  return short ? `Model yüklenemedi. ${short}` : 'Model yüklenemedi.';
}

/** Whether the correction GGUF is already on disk. Does not start a download. */
export function localModelSnapshot(): { name: string; bytes: number; uri: string | null; ready: boolean } {
  try {
    const dest = new File(modelDir(), MODEL_FILE);
    if (dest.exists && dest.size >= MIN_MODEL_BYTES) {
      return { name: LOCAL_MODEL_ID, bytes: dest.size, uri: dest.uri, ready: true };
    }
  } catch {
    // Documents can be unreadable for a moment while the app is starting.
  }
  return { name: LOCAL_MODEL_ID, bytes: 0, uri: null, ready: false };
}

function modelDir(): Directory {
  const dir = new Directory(Paths.document, 'models');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function retirePreviousModel(): void {
  const dir = modelDir();
  for (const name of RETIRED_FILES) {
    try {
      const old = new File(dir, name);
      if (old.exists) old.delete();
    } catch {
      // A locked leftover must not block the new download.
    }
  }
}

async function ensureModelFile(): Promise<File> {
  retirePreviousModel();
  const dest = new File(modelDir(), MODEL_FILE);
  if (dest.exists && dest.size >= MIN_MODEL_BYTES) return dest;
  if (dest.exists) dest.delete();

  if (await importSharedCopy(dest)) return dest;

  const free = Paths.availableDiskSpace;
  if (free > 0 && free < DOWNLOAD_HEADROOM_BYTES) {
    throw new Error('Model için yaklaşık 1,5 GB boş alan gerekir.');
  }

  await downloadModel(dest);
  if (!dest.exists || dest.size < MIN_MODEL_BYTES) {
    if (dest.exists) dest.delete();
    throw new Error('İndirilen model dosyası eksik.');
  }
  return dest;
}

async function importSharedCopy(dest: File): Promise<boolean> {
  for (const uri of SHARED_COPIES) {
    try {
      const src = new File(uri);
      if (!src.exists || src.size < MIN_MODEL_BYTES) continue;
      setStatus({ phase: 'downloading', progress: 0, message: 'Model kopyalanıyor…' });
      await src.copy(dest);
      if (dest.exists && dest.size >= MIN_MODEL_BYTES) return true;
    } catch {
      // Shared storage is often unreadable. The download path covers that.
    }
  }
  return false;
}

async function downloadModel(dest: File): Promise<void> {
  const part = new File(modelDir(), `${MODEL_FILE}.part`);
  if (part.exists) part.delete();

  setStatus({ phase: 'downloading', progress: 0, message: 'Model indiriliyor… 0%' });
  const task = File.createDownloadTask(MODEL_URL, part, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (totalBytes > 0) {
        const progress = Math.min(1, bytesWritten / totalBytes);
        const pct = Math.min(99, Math.round(progress * 100));
        setStatus({ phase: 'downloading', progress, message: `Model indiriliyor… ${pct}%` });
        return;
      }
      const mb = Math.round(bytesWritten / (1024 * 1024));
      setStatus({ phase: 'downloading', progress: 0, message: `Model indiriliyor… ${mb} MB` });
    },
  });

  const file = await task.downloadAsync();
  if (!file || !part.exists || part.size < MIN_MODEL_BYTES) {
    if (part.exists) part.delete();
    throw new Error('Model indirilemedi.');
  }
  if (dest.exists) dest.delete();
  await part.move(dest);
}
