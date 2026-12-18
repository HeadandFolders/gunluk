import { parseJsonLoose } from '../llm/http';

import type { NounDraft } from './validate';

/** New nouns asked for on the automatic daily pass. */
export const DAILY_TOPUP_COUNT = 25;
/** Stop calling the model once the table reaches this size. */
export const MAX_WORDS = 3000;
/** One try plus two retries when a reply yields fewer than the requested valid nouns. */
export const TOPUP_ATTEMPTS = 3;
/** English words forwarded in the prompt. The rest are still rejected as duplicates. */
export const KNOWN_WORD_CAP = 500;

export const TOPUP_JOB = 'game-words-daily-topup';

export type TopupSkip = 'wifi' | 'already-today' | 'full' | 'no-model' | null;

export type TopupReport = {
  job: typeof TOPUP_JOB;
  requested: number;
  returned: number;
  rejected: number;
  inserted: number;
  skipped: TopupSkip;
};

export type TopupIO = {
  today: string;
  wifi: boolean;
  wordCount: number;
  lastDate: string | null;
  hasModel: boolean;
  known: string[];
  setLastDate: (day: string) => void | Promise<void>;
  ask: (count: number, known: string[]) => Promise<string>;
  save: (drafts: NounDraft[]) => Promise<{ inserted: number; rejected: number }>;
};

let queue: Promise<void> = Promise.resolve();

/** One top-up at a time. Daily and seedNow share this queue. */
export function enqueueTopup<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function emptyReport(requested = 0, skipped: TopupSkip = null): TopupReport {
  return { job: TOPUP_JOB, requested, returned: 0, rejected: 0, inserted: 0, skipped };
}

/** The daily pass and seedNow both go through here. */
export async function executeTopup(io: TopupIO, opts: { count: number; manual: boolean }): Promise<TopupReport> {
  const asked = Math.max(0, Math.floor(opts.count));
  if (!opts.manual && !io.wifi) return emptyReport(asked, 'wifi');
  if (!opts.manual && io.lastDate === io.today) return emptyReport(asked, 'already-today');
  if (io.wordCount >= MAX_WORDS) return emptyReport(asked, 'full');
  if (!io.hasModel) return emptyReport(asked, 'no-model');
  const requested = Math.min(asked, MAX_WORDS - io.wordCount);
  if (requested === 0) return emptyReport(0, null);

  if (!opts.manual) await io.setLastDate(io.today);

  let returned = 0;
  let rejected = 0;
  let inserted = 0;
  const known = io.known.slice();
  for (let attempt = 0; attempt < TOPUP_ATTEMPTS && inserted < requested; attempt++) {
    const askFor = requested - inserted;
    let raw = '[]';
    try {
      raw = await io.ask(askFor, capKnown(known));
    } catch (error) {
      console.warn('[guess] topup request failed', error instanceof Error ? error.message : error);
    }
    const drafts = parseTopupPayload(raw);
    returned += drafts.length;
    const saved = await io.save(drafts);
    rejected += saved.rejected;
    inserted += saved.inserted;
    for (const draft of drafts) known.push(draft.english);
  }

  console.log(
    `[guess] topup requested=${requested} returned=${returned} rejected=${rejected} inserted=${inserted}`,
  );
  return { job: TOPUP_JOB, requested, returned, rejected, inserted, skipped: null };
}

export function parseTopupPayload(raw: string): NounDraft[] {
  let parsed: unknown;
  try {
    parsed = parseJsonLoose<unknown>(raw);
  } catch {
    return [];
  }
  const list = asList(parsed);
  const drafts: NounDraft[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const english = typeof row.english === 'string' ? row.english : '';
    const turkish =
      typeof row.turkish_primary === 'string'
        ? row.turkish_primary
        : typeof row.turkish === 'string'
          ? row.turkish
          : '';
    if (!english || !turkish) continue;
    const altRaw = Array.isArray(row.turkish_alternates)
      ? row.turkish_alternates
      : Array.isArray(row.alternates)
        ? row.alternates
        : [];
    drafts.push({
      english,
      turkish,
      alternates: altRaw.filter((alt): alt is string => typeof alt === 'string'),
      pos: typeof row.pos === 'string' ? row.pos : 'noun',
    });
  }
  return drafts;
}

export function topupPrompt(count: number, known: string[]): string {
  const shown = capKnown(known);
  const capped =
    known.length <= shown.length
      ? ''
      : `The list shows ${shown.length} of ${known.length} stored words. Avoid other common nouns too.`;
  return [
    `Return ONLY a JSON array of ${count} objects. No markdown and no wrapper object.`,
    'Each object is {"english":"book","turkish_primary":"kitap","turkish_alternates":[],"pos":"noun"}.',
    'Nouns only, roughly A1-B1. Singular dictionary form. No verbs, adjectives, adverbs, or gerunds.',
    'English is 3-8 letters a-z. No spaces, hyphens, apostrophes, or compounds. Do not end in "ing".',
    'No obvious plurals: no final s except bus, glass, and class.',
    'Turkish is nominative singular, 3-9 letters in a-zçğıöşü. No suffixes such as -ler, -de, or -mek.',
    'Do not repeat any of these English words:',
    shown.join(', '),
    capped,
  ]
    .filter(Boolean)
    .join('\n');
}

function asList(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== 'object') return [];
  const record = parsed as Record<string, unknown>;
  for (const value of Object.values(record)) {
    if (Array.isArray(value)) return value;
  }
  return [];
}

function capKnown(known: string[]): string[] {
  if (known.length <= KNOWN_WORD_CAP) return known;
  return known.slice(0, KNOWN_WORD_CAP);
}
