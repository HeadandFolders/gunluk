import type { Db } from '../db/client';
import { parseJsonLoose } from '../llm/http';
import { LlmError } from '../llm/types';
import { openRouterChat } from '../translate/openrouter';
import { isUnmetered } from '../agents/wifi';

import { reversoSentenceProvider } from './provider';
import { itemCount, listUsedWords, saveGenerated, saveReverso, unseenCount } from './store';

const SENTENCE_LOW = 6;
const PARAGRAPH_LOW = 3;

let inflight: Promise<void> | null = null;

/**
 * Fills the local Deathmode pool on Wi-Fi.
 * A failed lookup is logged and ignored. The game keeps the sentences it already has.
 */
export function prepareDeathPool(db: Db): Promise<void> {
  if (inflight) return inflight;
  inflight = run(db).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function run(db: Db): Promise<void> {
  try {
    if (!(await isUnmetered())) return;
    await refillSentences(db);
    await refillParagraphs(db);
  } catch (err) {
    logFail('pool refill stopped', err);
  }
}

async function refillSentences(db: Db): Promise<void> {
  if ((await unseenCount(db, 'sentence')) >= SENTENCE_LOW) return;
  const provider = reversoSentenceProvider(db);
  const stored = await itemCount(db, 'sentence');
  const slots = stored === 0 ? 1 : 2;
  let added = 0;
  for (let slot = 0; slot < slots; slot++) {
    const pair = await provider.acquire(await listUsedWords(db));
    if (!pair) break;
    if (await saveReverso(db, pair)) added++;
  }
  if (added > 0 || stored > 0) return;
  const english = await originalSentence(db);
  if (english) await saveGenerated(db, 'sentence', english);
}

async function refillParagraphs(db: Db): Promise<void> {
  if ((await unseenCount(db, 'paragraph')) >= PARAGRAPH_LOW) return;
  const english = await originalParagraph(db);
  if (english) await saveGenerated(db, 'paragraph', english);
}

async function originalSentence(db: Db): Promise<string | null> {
  try {
    const raw = await openRouterChat(db, {
      maxTokens: 120,
      messages: [
        {
          role: 'system',
          content:
            'Write one original English sentence for an intermediate learner, 8 to 16 words, everyday topic. Not from a news article. Reply with ONLY JSON {"english":"..."}.',
        },
        { role: 'user', content: 'A new sentence.' },
      ],
    });
    const english = englishOf(raw);
    const count = english?.split(/\s+/).filter(Boolean).length ?? 0;
    if (!english || count < 6 || count > 20) return null;
    return english;
  } catch (err) {
    logFail('generated sentence failed', err);
    return null;
  }
}

async function originalParagraph(db: Db): Promise<string | null> {
  try {
    const raw = await openRouterChat(db, {
      maxTokens: 320,
      messages: [
        {
          role: 'system',
          content:
            'Write one original English paragraph of 3 to 5 sentences at intermediate level, on an everyday topic. Not from a news article. No title. Reply with ONLY JSON {"english":"..."}.',
        },
        { role: 'user', content: 'A new paragraph.' },
      ],
    });
    const english = englishOf(raw);
    if (!english || !paragraphShape(english)) {
      logFail('generated paragraph was the wrong length');
      return null;
    }
    return english;
  } catch (err) {
    logFail('generated paragraph failed', err);
    return null;
  }
}

function paragraphShape(text: string): boolean {
  const sentences = text
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter((part) => part.split(/\s+/).filter(Boolean).length >= 3);
  return sentences.length >= 3 && sentences.length <= 5;
}

function englishOf(raw: string): string | null {
  try {
    const parsed = parseJsonLoose<unknown>(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const english = (parsed as { english?: unknown }).english;
    return typeof english === 'string' ? english.replace(/\s+/g, ' ').trim() : null;
  } catch (err) {
    if (!(err instanceof LlmError)) logFail('generated text was not JSON', err);
    return null;
  }
}

function logFail(reason: string, err?: unknown): void {
  const detail = err instanceof Error ? err.message : '';
  console.warn(`[deathmode] ${reason}${detail ? `: ${detail}` : ''}`);
}
