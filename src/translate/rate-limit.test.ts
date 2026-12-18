import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BACKOFF_MS,
  COOLDOWN_MS,
  createSerialGate,
  gapBeforeCall,
  MAX_429_RETRIES,
  RATE_LIMIT_MESSAGE,
  RateLimitError,
  rateLimitStop,
  sendWith429Retry,
} from './rate-limit';

const DAILY =
  '{"error":{"message":"Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day","code":429}}';

function limited(body: string, retryAfter?: string): Response {
  return new Response(body, {
    status: 429,
    headers: retryAfter ? { 'Retry-After': retryAfter } : {},
  });
}

test('429 without Retry-After waits 5s, 10s, then 20s and then stops', async () => {
  const waits: number[] = [];
  const bodies: string[] = [];
  let calls = 0;
  await assert.rejects(
    () =>
      sendWith429Retry(
        async () => {
          calls += 1;
          return limited('{"error":{"message":"Rate limit exceeded: free-models-per-min"}}');
        },
        async (ms) => {
          waits.push(ms);
        },
        (body) => bodies.push(body),
      ),
    (err: unknown) => {
      assert.ok(err instanceof RateLimitError);
      assert.equal(err.daily, false);
      assert.equal(err.message, RATE_LIMIT_MESSAGE);
      return true;
    },
  );
  assert.equal(calls, MAX_429_RETRIES + 1);
  assert.deepEqual(waits, [...BACKOFF_MS]);
  assert.equal(bodies.length, 4);
  assert.ok(bodies.every((body) => body.includes('free-models-per-min')));
});

test('Retry-After replaces the backoff, and the cooldown uses it when it is longer than 60s', async () => {
  const waits: number[] = [];
  const saved = ['sentence-1', 'sentence-2'];
  let caught: RateLimitError | null = null;
  try {
    await sendWith429Retry(
      async () => limited('{"error":{"message":"Rate limit exceeded"}}', '90'),
      async (ms) => {
        waits.push(ms);
      },
      () => undefined,
    );
  } catch (err) {
    assert.ok(err instanceof RateLimitError);
    caught = err;
  }
  assert.ok(caught);
  assert.deepEqual(waits, [90_000, 90_000, 90_000]);
  const stop = rateLimitStop(saved, caught, 5_000);
  assert.deepEqual(stop.saved, ['sentence-1', 'sentence-2']);
  assert.deepEqual(saved, ['sentence-1', 'sentence-2']);
  assert.equal(stop.message, RATE_LIMIT_MESSAGE);
  assert.equal(stop.cooldownUntil, 5_000 + 90_000);
});

test('a daily cap is shown as written, is not retried, and does not drop saved items', async () => {
  const waits: number[] = [];
  const logged: string[] = [];
  const saved = ['paragraph-1'];
  await assert.rejects(
    () =>
      sendWith429Retry(
        async () => limited(DAILY),
        async (ms) => {
          waits.push(ms);
        },
        (body) => logged.push(body),
      ),
    (err: unknown) => {
      assert.ok(err instanceof RateLimitError);
      assert.equal(err.daily, true);
      assert.equal(
        err.reason,
        'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day',
      );
      const stop = rateLimitStop(saved, err, 1_000);
      assert.deepEqual(stop.saved, ['paragraph-1']);
      assert.equal(saved.length, 1);
      assert.equal(stop.cooldownUntil, null);
      assert.equal(stop.message, err.reason);
      return true;
    },
  );
  assert.deepEqual(waits, []);
  assert.deepEqual(logged, [DAILY]);
});

test('a per-minute limit with no Retry-After cools down for 60s and keeps the pool', () => {
  const saved = ['a', 'b', 'c'];
  const stop = rateLimitStop(saved, new RateLimitError(false, 'Rate limit exceeded', null), 10_000);
  assert.equal(stop.cooldownUntil, 10_000 + COOLDOWN_MS);
  assert.deepEqual(stop.saved, saved);
});

test('preparation calls run one at a time with a gap before every call after the first', async () => {
  const order: string[] = [];
  const gaps: number[] = [];
  const gate = createSerialGate(async () => {
    gaps.push(gapBeforeCall(() => 0.5));
  });
  const first = gate.run(async () => {
    order.push('first-start');
    await new Promise((resolve) => setTimeout(resolve, 30));
    order.push('first-end');
  });
  const second = gate.run(async () => {
    order.push('second');
  });
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first-start', 'first-end', 'second']);
  assert.deepEqual(gaps, [4000 + 750]);
});
