import type { Db } from '../db/client';
import { latestAgentRun, recordAgentRun } from '../db/repo/agents';
import { budgetOpen, centsForTokens } from '../db/repo/budget';
import {
  claimCorrection,
  countOpenLessons,
  countStoredLessons,
  insertLessons,
  lemmasToAvoid,
  LESSON_STOCK,
  listOpenLessons,
  listQueuedCorrections,
  listReviewedLessons,
  parseCorrection,
  releaseCorrection,
  resetStuckCorrections,
  saveCorrection,
  type LessonCorrection,
  type LessonDraft,
  type VocabLesson,
} from '../db/repo/lessons';
import { LESSON_BANK } from '../vocab/bank';
import { resolveDeepRoute, withDeepProvider } from '../llm/deep';
import { parseJsonLoose } from '../llm/http';
import { resolveProvider } from '../llm';
import { localModelReady } from '../llm/runtime';
import { LlmError, type LlmMessage } from '../llm/types';
import { foldTr, isoDate, lowerTr } from '../lib/turkish';
import { isOnline, isUnmetered } from './wifi';

const AGENT = 'vocab';
const COOL_ERR_MS = 10 * 60 * 1000;
/** Once the unfinished pile is already full, the daily Wi-Fi pass adds this many. */
const WIFI_DAILY_ADD = 4;
/** Settings asks for a few more than the automatic daily pass. */
const WIFI_FORCE_ADD = 5;
/** One model call returns at most this many lessons. */
const WIFI_ASK_BATCH = 10;
const WIFI_ASK_ROUNDS = 3;

export async function loadTutorBoard(
  db: Db,
): Promise<{ lessons: VocabLesson[]; ahead: number; remaining: number; stored: number }> {
  await ensureLessonStock(db);
  const [open, reviewed, remaining, stored] = await Promise.all([
    listOpenLessons(db),
    listReviewedLessons(db),
    countOpenLessons(db),
    countStoredLessons(db),
  ]);
  return { lessons: [...open, ...reviewed], ahead: remaining, remaining, stored };
}

/** Keeps at least twenty unfinished lessons on the phone, using the local bank. */
export async function ensureLessonStock(db: Db): Promise<number> {
  const open = await countOpenLessons(db);
  if (open >= LESSON_STOCK) return 0;
  return insertLessons(db, isoDate(), LESSON_BANK, { stock: LESSON_STOCK });
}

/**
 * Tops up the on-phone list from the local bank, then on Wi-Fi asks for new
 * words. A day that already has twenty waiting lessons still gains a few new
 * ones the first time Wi-Fi is up that day.
 */
export async function prepareVocabLessons(db: Db, opts: { force?: boolean } = {}): Promise<number> {
  await ensureLessonStock(db);
  if (!(await isUnmetered())) {
    if (opts.force) {
      throw new LlmError('Yeni kelime Wi-Fi’de hazırlanır. Şimdiki liste telefonda duruyor.', 'network');
    }
    return 0;
  }

  const today = isoDate();
  let open = await countOpenLessons(db);
  const last = await latestAgentRun(db, AGENT);
  if (!opts.force && last) {
    const age = Date.now() - (last.endedAt ?? last.startedAt);
    const ranToday = isoDate(new Date(last.endedAt ?? last.startedAt)) === today;
    if (last.status === 'ok' && open >= LESSON_STOCK && ranToday) return 0;
    if (last.status === 'error' && age < COOL_ERR_MS && open >= LESSON_STOCK) return 0;
  }

  const startedAt = Date.now();
  let saved = 0;
  let tokens = 0;
  let billable = false;
  try {
    let rounds = 0;
    while (rounds < WIFI_ASK_ROUNDS) {
      open = await countOpenLessons(db);
      if (rounds > 0 && open >= LESSON_STOCK) break;
      const grow =
        rounds === 0 && (opts.force || open >= LESSON_STOCK) ? (opts.force ? WIFI_FORCE_ADD : WIFI_DAILY_ADD) : 0;
      const need = Math.max(LESSON_STOCK - open, grow);
      if (need <= 0) break;
      const made = await askForLessons(db, Math.min(WIFI_ASK_BATCH, need));
      saved += await insertLessons(db, today, made.lessons, { stock: open + made.lessons.length });
      tokens += made.tokens;
      billable = billable || made.billable;
      rounds += 1;
      if (grow > 0 && open >= LESSON_STOCK) break;
    }
    if (opts.force && saved === 0) {
      throw new LlmError('Yeni kelime çıkmadı. Listedekiler telefonda duruyor.', 'parse');
    }
    await recordAgentRun(db, {
      agent: AGENT,
      startedAt,
      status: 'ok',
      itemsIn: open,
      itemsOut: saved,
      tokensUsed: tokens,
      costCents: billable ? centsForTokens(tokens) : 0,
    });
    return saved;
  } catch (err) {
    await recordAgentRun(db, {
      agent: AGENT,
      startedAt,
      status: saved > 0 ? 'ok' : 'error',
      itemsIn: open,
      itemsOut: saved,
      errorText: saved > 0 ? null : err instanceof Error ? err.message : 'Kelime dersi hazırlanamadı.',
    });
    if (opts.force && saved === 0) throw err;
    return saved;
  }
}

let draining: Promise<void> | null = null;
/** Set when another caller arrives while a pass is already running, so Wi-Fi coming back retries. */
let followUp = false;

const CORRECTION_TIMEOUT_MS = 20_000;

/** Sends queued answers. A second caller during a pass gets one more pass when the first ends. */
export function drainVocabCorrections(db: Db): Promise<void> {
  if (draining) {
    followUp = true;
    return draining;
  }
  draining = (async () => {
    for (let pass = 0; pass < 2; pass++) {
      followUp = false;
      await correctQueued(db);
      if (!followUp) return;
    }
  })().finally(() => {
    draining = null;
  });
  return draining;
}

async function correctQueued(db: Db): Promise<void> {
  await resetStuckCorrections(db);
  const seen = new Set<string>();
  for (let n = 0; n < 10; n++) {
    const queued = await listQueuedCorrections(db);
    const next = queued.find((row) => !seen.has(row.id));
    if (!next) return;
    seen.add(next.id);
    if (!(await canCorrect(db))) return;

    const claimed = await claimCorrection(db, next.id);
    if (!claimed?.userAnswer?.trim()) continue;
    try {
      const { correction, tokens, billable } = await requestCorrection(db, claimed);
      await saveCorrection(db, claimed.id, correction);
      await recordAgentRun(db, {
        agent: 'vocab-correction',
        startedAt: Date.now(),
        status: 'ok',
        itemsIn: 1,
        itemsOut: 1,
        tokensUsed: tokens,
        costCents: billable ? centsForTokens(tokens) : 0,
      });
    } catch (err) {
      const soft =
        err instanceof LlmError &&
        (err.kind === 'network' || err.kind === 'auth' || err.kind === 'config');
      await releaseCorrection(db, claimed.id, claimed.retryCount, soft ? 'soft' : 'hard');
      if (soft) return;
    }
  }
}

/** A dead connection must fail instead of holding the lesson on Gönderiliyor. */
function withDeadline<T>(work: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new LlmError('Düzeltme bağlantı bekliyor.', 'network'));
    }, ms);
    work(controller.signal).then(
      (value) => {
        clearTimeout(timer);
        if (!controller.signal.aborted) resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        if (controller.signal.aborted) return;
        reject(err);
      },
    );
  });
}

async function canCorrect(db: Db): Promise<boolean> {
  if (await isOnline()) {
    const route = await resolveDeepRoute(db);
    if (route === 'lan') return true;
    if (route === 'cloud' && (await budgetOpen(db))) return true;
  }
  return localModelReady();
}

async function requestCorrection(
  db: Db,
  lesson: VocabLesson,
): Promise<{ correction: LessonCorrection; tokens: number; billable: boolean }> {
  const messages = correctionMessages(lesson);
  const request = { messages, temperature: 0.3, maxTokens: 800 };

  if (await isOnline()) {
    try {
      const allowCloud = await budgetOpen(db);
      const result = await withDeadline(
        (signal) =>
          withDeepProvider(
            db,
            (provider) => provider.complete({ ...request, signal }),
            { allowCloud },
          ),
        CORRECTION_TIMEOUT_MS,
      );
      return {
        correction: parseCorrectionResponse(result.value.text),
        tokens: result.value.tokensUsed,
        billable: result.route === 'cloud',
      };
    } catch (err) {
      if (!(err instanceof LlmError) || (err.kind !== 'config' && err.kind !== 'network')) throw err;
    }
  }

  if (!localModelReady()) throw new LlmError('Düzeltme için model hazır değil.', 'network');
  const local = await resolveProvider(db);
  if (local.requiresNetwork) throw new LlmError('Düzeltme bağlantı bekliyor.', 'network');
  const response = await local.complete(request);
  return { correction: parseCorrectionResponse(response.text), tokens: response.tokensUsed, billable: false };
}

async function askForLessons(
  db: Db,
  need: number,
): Promise<{ lessons: LessonDraft[]; tokens: number; billable: boolean }> {
  const avoid = [...(await lemmasToAvoid(db))].slice(0, 80);
  const localOnly = !localModelReady() ? false : !(await isOnline());
  const ask = localOnly ? Math.min(need, 3) : Math.min(need, 10);
  const messages = lessonMessages(ask, avoid);
  const maxTokens = localOnly ? 1400 : 3200;
  const request = { messages, temperature: 0.7, maxTokens };

  if (!localOnly && (await isOnline())) {
    try {
      const allowCloud = await budgetOpen(db);
      const result = await withDeepProvider(
        db,
        (provider) => provider.complete(request),
        { allowCloud },
      );
      const lessons = parseLessons(result.value.text);
      if (!lessons.length) throw new LlmError('Model ders döndürmedi.', 'parse');
      return { lessons, tokens: result.value.tokensUsed, billable: result.route === 'cloud' };
    } catch (err) {
      if (!(err instanceof LlmError) || (err.kind !== 'config' && err.kind !== 'network')) throw err;
    }
  }

  if (!localModelReady()) throw new LlmError('Kelime dersi için model hazır değil.', 'network');
  const local = await resolveProvider(db);
  if (local.requiresNetwork) throw new LlmError('Kelime dersi Wi-Fi bekliyor.', 'network');
  const response = await local.complete({ ...request, maxTokens: 1400 });
  const lessons = parseLessons(response.text).slice(0, 3);
  if (!lessons.length) throw new LlmError('Model ders döndürmedi.', 'parse');
  return { lessons, tokens: response.tokensUsed, billable: false };
}

function lessonMessages(count: number, avoid: string[]): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `You write Turkish vocabulary lessons for an intermediate learner.

Each lesson teaches ONE useful, nuanced word or short idiom. Not a beginner word (not ve, ev, gitmek, güzel, kitap). Not a rare dictionary curiosity.

Match this bilingual tutor voice. Do not reuse this word:
Kanıksamak — to become so accustomed to something that it no longer surprises you. Bir duruma o kadar alışmak ki artık tepki göstermemek. Say how it differs from a near neighbour (here, alışmak).

Return ONLY JSON:
{"lessons":[{
  "word":"Turkish lemma",
  "partOfSpeech":"verb|noun|adjective|phrase",
  "englishMeaning":"short English meaning",
  "bilingualExplanation":"English and Turkish together, concise, with the nuance",
  "pronunciation":"syllables and stress",
  "exampleTurkish":"a natural sentence using the word",
  "exampleEnglish":"translation of that sentence",
  "challengePrompt":"a DIFFERENT English sentence the learner must translate",
  "referenceAnswer":"one natural Turkish translation of the challenge that uses the word",
  "correctionGuidance":"what to accept, and which near-synonym would be only partial"
]}]}
Write ${count} lessons. No extra text.`,
    },
    {
      role: 'user',
      content: avoid.length
        ? `Do not use these words or close variants:\n${avoid.join(', ')}`
        : 'Choose fresh, useful words.',
    },
  ];
}

function correctionMessages(lesson: VocabLesson): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `You are a Turkish tutor correcting one translation.

Accept any natural sentence that keeps the meaning. Do not demand the reference wording. Different word order is fine.

Return ONLY JSON:
{"assessment":"correct|partial|incorrect","correctedSentence":"natural Turkish","mistakes":"bilingual note on grammar, spelling, or word choice, or empty if none","naturalness":"whether a native speaker would say it this way","comparison":"what worked and what should change","alternative":"another natural wording, or null","targetWordUsage":"whether the target word was used with the right meaning and grammar"}

Use plain language. A little Turkish and a little English, the way a tutor talks. No grammar-term lecture.`,
    },
    {
      role: 'user',
      content: [
        `Word: ${lesson.word} (${lesson.partOfSpeech})`,
        `Meaning: ${lesson.englishMeaning}`,
        `Teaching note: ${lesson.bilingualExplanation}`,
        `Example: ${lesson.exampleTurkish}`,
        `Example in English: ${lesson.exampleEnglish}`,
        `Prompt the learner saw: ${lesson.challengePrompt}`,
        `One possible answer: ${lesson.referenceAnswer}`,
        lesson.correctionGuidance ? `Guidance: ${lesson.correctionGuidance}` : '',
        `Learner's translation: ${lesson.userAnswer ?? ''}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];
}

function parseLessons(raw: string): LessonDraft[] {
  let parsed: { lessons?: Record<string, unknown>[] };
  try {
    parsed = parseJsonLoose(raw);
  } catch {
    return [];
  }
  const out: LessonDraft[] = [];
  const seen = new Set<string>();
  for (const item of parsed.lessons ?? []) {
    const lesson = cleanLesson(item);
    if (!lesson) continue;
    const key = lowerTr(lesson.word);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(lesson);
  }
  return out;
}

function cleanLesson(item: Record<string, unknown>): LessonDraft | null {
  const word = clean(item.word);
  const englishMeaning = clean(item.englishMeaning);
  const bilingualExplanation = clean(item.bilingualExplanation);
  const exampleTurkish = clean(item.exampleTurkish);
  const exampleEnglish = clean(item.exampleEnglish);
  const challengePrompt = clean(item.challengePrompt);
  const referenceAnswer = clean(item.referenceAnswer);
  if (!word || word.length > 40) return null;
  if (!englishMeaning || !bilingualExplanation || bilingualExplanation.length < 40) return null;
  if (!exampleTurkish || !exampleEnglish || !challengePrompt || !referenceAnswer) return null;
  if (sameSentence(exampleEnglish, challengePrompt)) return null;
  if (!mentions(exampleTurkish, word) || !mentions(referenceAnswer, word)) return null;
  return {
    word,
    partOfSpeech: partOfSpeech(item.partOfSpeech),
    englishMeaning,
    bilingualExplanation,
    pronunciation: clean(item.pronunciation),
    exampleTurkish,
    exampleEnglish,
    challengePrompt,
    referenceAnswer,
    correctionGuidance: clean(item.correctionGuidance),
  };
}

function parseCorrectionResponse(raw: string): LessonCorrection {
  const parsed = parseJsonLoose<Record<string, unknown>>(raw);
  const correction = parseCorrection(
    JSON.stringify({
      assessment: assessment(parsed.assessment),
      correctedSentence: clean(parsed.correctedSentence),
      mistakes: clean(parsed.mistakes),
      naturalness: clean(parsed.naturalness),
      comparison: clean(parsed.comparison),
      alternative: clean(parsed.alternative) || null,
      targetWordUsage: clean(parsed.targetWordUsage),
    }),
  );
  if (!correction) throw new LlmError('Düzeltme okunamadı.', 'parse');
  return correction;
}

function assessment(value: unknown): LessonCorrection['assessment'] | null {
  const text = typeof value === 'string' ? foldTr(value) : '';
  if (text === 'correct' || text === 'dogru' || text === 'right') return 'correct';
  if (text === 'partial' || text === 'kismen' || text === 'kismen dogru') return 'partial';
  if (text === 'incorrect' || text === 'wrong' || text === 'yanlis') return 'incorrect';
  return null;
}

function partOfSpeech(value: unknown): string {
  const text = foldTr(typeof value === 'string' ? value : '');
  if (text.startsWith('verb') || text === 'fiil') return 'verb';
  if (text.startsWith('noun') || text === 'isim') return 'noun';
  if (text.startsWith('adj') || text === 'sifat') return 'adjective';
  if (text.startsWith('phrase') || text === 'deyim') return 'phrase';
  return 'verb';
}

function mentions(text: string, word: string): boolean {
  const folded = foldTr(text);
  const tokens = lowerTr(word).split(/\s+/).filter(Boolean);
  const last = tokens[tokens.length - 1] ?? '';
  let stem = last.replace(/(mak|mek)$/, '').replace(/(ma|me)$/, '');
  if (stem.length < 3) stem = last.slice(0, 3);
  const head = foldTr(stem).slice(0, Math.max(3, Math.min(5, stem.length)));
  if (!head || !folded.includes(head)) return false;
  return tokens.slice(0, -1).every((token) => folded.includes(foldTr(token)));
}

function sameSentence(a: string, b: string): boolean {
  const norm = (value: string) =>
    foldTr(value)
      .replace(/[^\p{L}\p{N}\s]+/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  return norm(a) === norm(b);
}

function clean(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim();
}
