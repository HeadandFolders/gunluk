import { LlmError } from '../llm/types';

/** Wait this long after one Deathmode call before the next one starts. */
export const MIN_DELAY_BETWEEN_CALLS_MS = 4000;
/** Extra wait, chosen at random, from 0 through this many milliseconds. */
export const MAX_JITTER_MS = 1500;
/** Used when a 429 has no Retry-After header. One wait per retry. */
export const BACKOFF_MS = [5_000, 10_000, 20_000] as const;
export const MAX_429_RETRIES = 3;
export const COOLDOWN_MS = 60_000;
export const RATE_LIMIT_MESSAGE = 'Rate limit reached. Try again in a minute.';

export class RateLimitError extends LlmError {
  constructor(
    readonly daily: boolean,
    readonly reason: string,
    readonly retryAfterSeconds: number | null,
  ) {
    super(daily ? reason : RATE_LIMIT_MESSAGE, 'protocol', 429);
    this.name = 'RateLimitError';
  }
}

export function gapBeforeCall(random: () => number = Math.random): number {
  return MIN_DELAY_BETWEEN_CALLS_MS + Math.floor(random() * (MAX_JITTER_MS + 1));
}

/** Seconds from a Retry-After header, or null when it is missing or unreadable. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const when = Date.parse(trimmed);
  if (Number.isNaN(when)) return null;
  return Math.max(0, Math.ceil((when - now) / 1000));
}

/**
 * A daily cap, exhausted credits, or an account quota will not recover by waiting a minute.
 * A per-minute limit is the case the cooldown is for.
 */
export function rateLimitReason(body: string): { daily: boolean; reason: string } {
  let reason = body.trim();
  try {
    const json = JSON.parse(body) as { error?: { message?: unknown }; message?: unknown };
    const message = json.error?.message ?? json.message;
    if (typeof message === 'string' && message.trim()) reason = message.trim();
  } catch {
    // The provider sent plain text.
  }
  const hay = reason.toLowerCase();
  const perDay = /per[- ]?day|daily|free-models-per-day|\brpd\b/.test(hay);
  const account = /credit|billing|payment|insufficient|\bquota\b/.test(hay);
  const perMinute = /per[- ]?min|per minute|free-models-per-min/.test(hay);
  return { daily: (perDay || account) && !(perMinute && !perDay), reason };
}

export function cooldownMs(retryAfterSeconds: number | null): number {
  const fromHeader = retryAfterSeconds != null ? retryAfterSeconds * 1000 : 0;
  return Math.max(COOLDOWN_MS, fromHeader);
}

export function isFreeTierModel(model: string): boolean {
  return /:free\b|-free\b/i.test(model);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Sends one request. On 429, waits and tries again up to three times.
 * A daily or account limit stops on the first 429.
 */
export async function sendWith429Retry(
  send: () => Promise<Response>,
  wait: (ms: number) => Promise<void>,
  logBody: (body: string) => void,
): Promise<Response> {
  let lastRetryAfter: number | null = null;
  for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
    const res = await send();
    if (res.status !== 429) return res;
    const body = await res.text();
    logBody(body);
    const parsed = rateLimitReason(body);
    const retryAfter = parseRetryAfter(res.headers.get('Retry-After'));
    if (retryAfter != null) lastRetryAfter = retryAfter;
    if (parsed.daily) throw new RateLimitError(true, parsed.reason, retryAfter);
    if (attempt === MAX_429_RETRIES) throw new RateLimitError(false, parsed.reason, lastRetryAfter);
    const pause = retryAfter != null ? retryAfter * 1000 : BACKOFF_MS[attempt];
    await wait(pause);
  }
  throw new RateLimitError(false, RATE_LIMIT_MESSAGE, lastRetryAfter);
}

/** What the Prepare run should do after a 429 gives up. Saved items are copied, not cleared. */
export function rateLimitStop<T>(saved: readonly T[], err: RateLimitError, now = Date.now()): {
  saved: T[];
  message: string;
  cooldownUntil: number | null;
} {
  return {
    saved: saved.slice(),
    message: err.daily ? err.reason : RATE_LIMIT_MESSAGE,
    cooldownUntil: err.daily ? null : now + cooldownMs(err.retryAfterSeconds),
  };
}

/** Runs async work one at a time. `waitBetween` runs before every call except the first. */
export function createSerialGate(waitBetween: () => Promise<void>): {
  reset: () => void;
  run: <T>(task: () => Promise<T>) => Promise<T>;
} {
  let queue: Promise<void> = Promise.resolve();
  let hasRun = false;
  return {
    reset() {
      hasRun = false;
    },
    run<T>(task: () => Promise<T>): Promise<T> {
      const job = queue.then(async () => {
        if (hasRun) await waitBetween();
        hasRun = true;
        return task();
      });
      queue = job.then(
        () => undefined,
        () => undefined,
      );
      return job;
    },
  };
}
