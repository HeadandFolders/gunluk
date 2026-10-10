import type { Db } from '../db/client';
import { listTopics } from '../db/repo/articles';
import { latestAgentRun, recordAgentRun } from '../db/repo/agents';
import { listEntries } from '../db/repo/entries';
import {
  createPrompt,
  deletePrompt,
  dislikePrompt,
  listDislikedPrompts,
  listUnusedFrom,
  listUnusedPrompts,
} from '../db/repo/prompts';
import { FORMER_LLM_BASE_URL, FORMER_LLM_MODEL, getSetting, SETTING_KEYS } from '../db/repo/settings';
import { foldTr, isoDate, lowerTr } from '../lib/turkish';
import { isShownQuestion } from './question-shape';
import { createHttpProvider, parseJsonLoose } from '../llm/http';
import { lanReachable } from '../llm/deep';
import { LlmError, type LlmProvider } from '../llm/types';
import { isUnmetered } from './wifi';

const AGENT = 'questions';
/** Questions kept ready for the day, so a swipe always has another one. */
const DAY_SIZE = 10;
const COOL_OK_MS = 30 * 60 * 1000;
const COOL_ERR_MS = 10 * 60 * 1000;

/**
 * Open questions in the spirit of Albert Safin (Альберт Сафин): one question
 * to yourself, with a presupposition, not a diary checklist. Written here so
 * the day has something in that voice before the desktop model answers.
 */
const SAFIN: { tr: string; en: string }[] = [
  {
    tr: 'Bugün verdiğin bir kararda seni ne yönlendirdi: kendi isteğin mi, yoksa birini memnun etmek mi?',
    en: 'In one decision you made today, what guided you: your own wish, or pleasing someone?',
  },
  {
    tr: 'Hangi düşüncen seni yoruyor, ve o düşünce doğru olmasa hayatında ne değişirdi?',
    en: 'Which thought tires you, and what would change if it were not true?',
  },
  {
    tr: 'Bu hafta neyi erteledin, çünkü sonucu seni korkutuyor?',
    en: 'What did you put off this week because the result scares you?',
  },
  {
    tr: 'Kendine karşı en çok hangi konuda sert davranıyorsun?',
    en: 'Where are you hardest on yourself?',
  },
  {
    tr: 'Beş yıl sonraki sen, bugünkü senin hangi alışkanlığını bırakmanı isterdi?',
    en: 'What habit would the you of five years from now ask you to drop?',
  },
  {
    tr: 'Sana ait bir isteği, dışarıdan gelen bir beklentiden nasıl ayırırsın?',
    en: 'How do you tell a desire that is yours from an expectation that came from outside?',
  },
  {
    tr: 'Bugün hangi anda gerçekten burada olduğunu hissettin?',
    en: 'At what moment today did you feel you were truly here?',
  },
  {
    tr: 'Korkmasaydın bu ay neyi denemek isterdin?',
    en: 'What would you want to try this month if you were not afraid?',
  },
  {
    tr: 'Bugün hangi anda kendi sesini başkasının sesinden ayırdın?',
    en: 'At what moment today did you tell your own voice from someone else’s?',
  },
  {
    tr: 'Kime karşı hâlâ eski bir rolü sürdürüyorsun?',
    en: 'With whom are you still playing an old role?',
  },
  {
    tr: 'Bugün seni yoran düşünce doğru olmasa ne değişirdi?',
    en: 'What would change if the thought that tired you today were not true?',
  },
  {
    tr: 'Hangi alışkanlığın seni olduğun kişi sanmana yardım ediyor?',
    en: 'Which habit helps you believe you are the person you think you are?',
  },
  {
    tr: 'Bu ay hangi konuda daha dürüst olmak istiyorsun?',
    en: 'Where do you want to be more honest this month?',
  },
  {
    tr: 'Neyi ertelediğinde aslında kendinden ne saklıyorsun?',
    en: 'When you put something off, what are you hiding from yourself?',
  },
  {
    tr: 'Bugün kimin beklentisi senin kararını değiştirdi?',
    en: 'Whose expectation changed a decision you made today?',
  },
  {
    tr: 'Hangi konuda affetmeyi bekletiyorsun?',
    en: 'Where are you still withholding forgiveness?',
  },
  {
    tr: 'Bu hafta hangi seçimde kendi isteğini sona bıraktın?',
    en: 'In which choice this week did you put your own wish last?',
  },
  {
    tr: 'Seni en çok hangi cümle, söylemeden durduruyor?',
    en: 'Which sentence stops you before you say it?',
  },
  {
    tr: 'Bugün neyi kontrol etmeye çalışırken aslında korkunu besledin?',
    en: 'What did you try to control today in a way that fed your fear?',
  },
  {
    tr: 'Hangi ilişki seni olduğundan daha küçük tutuyor?',
    en: 'Which relationship keeps you smaller than you are?',
  },
];

function acceptable(raw: string): boolean {
  return isShownQuestion(raw);
}

/**
 * Makes sure today has a full set of questions ready.
 * Drops the phone model's statements and diary fillers first, then fills
 * from the local bank so a swipe never lands on an empty day.
 */
export async function ensureTodayQuestion(db: Db): Promise<void> {
  await removeQuotedPrompts(db);
  await retireWeakPrompts(db);
  await fillToday(db);
}

/**
 * Swipe on the day screen. The question is remembered as disliked, and
 * another one from today's prepared set takes its place.
 */
export async function dismissQuestion(db: Db, id: string): Promise<void> {
  await dislikePrompt(db, id);
  await fillToday(db);
}

/** Keeps ten acceptable questions scheduled for today, without a model call. */
async function fillToday(db: Db): Promise<void> {
  const today = isoDate();
  const unused = await listUnusedPrompts(db);
  const disliked = await listDislikedPrompts(db, 40);
  const avoid = new Set(
    [
      ...unused.map((p) => p.textTr),
      ...disliked.filter((p) => p.scheduledFor === today).map((p) => p.textTr),
    ].map((text) => foldTr(text.trim())),
  );
  let have = unused.filter((p) => p.scheduledFor === today && acceptable(p.textTr)).length;
  let salt = have;
  while (have < DAY_SIZE) {
    const pick = pickFresh(avoid, salt);
    if (!pick) break;
    await createPrompt(db, {
      textTr: pick.tr,
      textNative: pick.en,
      scheduledFor: today,
      origin: 'agent-local',
      rationale: 'safin',
    });
    avoid.add(foldTr(pick.tr.trim()));
    have += 1;
    salt += 1;
  }
}

function pickFresh(avoid: Set<string>, salt: number): { tr: string; en: string } | null {
  for (let i = 0; i < SAFIN.length; i++) {
    const item = SAFIN[(salt + i) % SAFIN.length];
    if (!item || avoid.has(foldTr(item.tr.trim())) || !acceptable(item.tr)) continue;
    return item;
  }
  return null;
}

/**
 * Asks the desktop model — Gemma, the one used before the on-phone Qwen —
 * for a fresh list. The phone model is not called: it is slower and the
 * questions were no better.
 */
export async function refillQuestions(db: Db, opts: { force?: boolean } = {}): Promise<number> {
  const today = isoDate();
  await retireWeakPrompts(db);
  const unused = await listUnusedFrom(db, today);
  const stocked = unused.filter((p) => p.scheduledFor === today && acceptable(p.textTr));
  if (!opts.force && stocked.length >= DAY_SIZE) return 0;
  if (!opts.force && !(await isUnmetered())) return 0;

  const last = await latestAgentRun(db, AGENT);
  if (!opts.force && last) {
    const age = Date.now() - (last.endedAt ?? last.startedAt);
    if (last.status === 'ok' && age < COOL_OK_MS) return 0;
    if (last.status === 'error' && age < COOL_ERR_MS) return 0;
  }

  const provider = await resolveFormerModel(db);
  const startedAt = Date.now();
  try {
    const made = await askModel(
      db,
      provider,
      new Set(unused.map((p) => lowerTr(p.textTr.trim()))),
    );
    const taken = new Set(unused.map((p) => p.scheduledFor));
    let date = today;
    let saved = 0;
    for (const q of made.questions) {
      date = nextOpen(taken, date);
      taken.add(date);
      await createPrompt(db, {
        textTr: q.tr,
        textNative: q.en,
        scheduledFor: date,
        origin: 'agent-remote',
        rationale: 'gemma',
      });
      saved += 1;
      date = addDays(date, 1);
    }
    await recordAgentRun(db, {
      agent: AGENT,
      startedAt,
      status: 'ok',
      itemsIn: stocked.length,
      itemsOut: saved,
      tokensUsed: made.tokens,
      costCents: 0,
    });
    return saved;
  } catch (err) {
    await recordAgentRun(db, {
      agent: AGENT,
      startedAt,
      status: 'error',
      itemsIn: stocked.length,
      errorText: err instanceof Error ? err.message : 'Soru listesi yazılamadı.',
    });
    if (opts.force) throw err;
    return 0;
  }
}

async function resolveFormerModel(db: Db): Promise<LlmProvider> {
  const configured = (await getSetting(db, SETTING_KEYS.deepLanBaseUrl))?.trim() ?? '';
  const urls = [...new Set([configured, FORMER_LLM_BASE_URL].filter(Boolean))];
  for (const url of urls) {
    if (await lanReachable(url)) {
      return createHttpProvider({
        baseUrl: url,
        model: FORMER_LLM_MODEL,
        label: FORMER_LLM_MODEL,
      });
    }
  }
  throw new LlmError(
    'Sorular eski modele gidiyor (Gemma). Bilgisayar şu an açık değil.',
    'network',
  );
}

async function askModel(
  db: Db,
  provider: LlmProvider,
  seen: Set<string>,
): Promise<{ questions: { tr: string; en: string }[]; tokens: number }> {
  const [entries, topics, disliked] = await Promise.all([
    listEntries(db, 40),
    listTopics(db),
    listDislikedPrompts(db),
  ]);
  const bodies = entries.map((e) => e.bodyTr);
  const interests = topics
    .slice(0, 4)
    .map((t) => t.label)
    .join(', ');
  const avoided = disliked
    .map((row) => row.textTr.trim())
    .filter(Boolean)
    .slice(0, 8);

  const response = await provider.complete({
    messages: [
      {
        role: 'system',
        content: `You write journaling questions for a Turkish learner at about B1.

The learner enjoys Albert Safin's questions (Альберт Сафин, "100 open questions"). Match that voice:
- One open question that starts a conversation with yourself. Not a diary checklist.
- A presupposition is welcome: the desire already exists, the fear is already there, part of the choice was not really theirs.
- Themes: what is truly theirs versus what they do to be approved of, motives, values, fear, a belief that may only be an interpretation.
- Simple spoken Turkish. One sentence. It must end with a single ?.
- Not a statement. Not yes/no. Not "what did you eat", "what did you do this morning", or "where are you sitting".
- Do not copy a sentence the learner has written. No names.

Example of the voice, do not repeat it: "Korkmasaydın bu ay neyi denemek isterdin?"

Return ONLY JSON: {"questions":[{"tr":"Turkish question?","en":"English question?"}]}
Write 4 questions. No extra text.`,
      },
      {
        role: 'user',
        content: [
          `Interests: ${interests || 'daily life'}`,
          avoided.length
            ? `The learner swiped these away. Do not repeat their topic or their shape:\n${avoided.map((line) => `- ${line}`).join('\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
    temperature: 0.6,
    maxTokens: 500,
  });

  const questions = parseQuestions(response.text).filter((q) => {
    if (!acceptable(q.tr)) return false;
    if (!q.en.endsWith('?')) return false;
    if (quotesJournal(q.tr, bodies)) return false;
    const key = lowerTr(q.tr);
    if (seen.has(key)) return false;
    if (avoided.some((line) => tooClose(q.tr, line))) return false;
    seen.add(key);
    return true;
  });
  if (!questions.length) throw new LlmError('Model soru döndürmedi.', 'parse');
  return { questions: questions.slice(0, 4), tokens: response.tokensUsed };
}

/** Drops unused prompts that are statements, diary fillers, or phone-model output. */
async function retireWeakPrompts(db: Db): Promise<void> {
  const unused = await listUnusedPrompts(db);
  for (const row of unused) {
    if (row.origin === 'user') continue;
    if (row.rationale === 'safin' || row.rationale === 'gemma') {
      if (!acceptable(row.textTr)) await deletePrompt(db, row.id);
      continue;
    }
    await deletePrompt(db, row.id);
  }
}

async function removeQuotedPrompts(db: Db): Promise<void> {
  const [unused, entries] = await Promise.all([listUnusedPrompts(db), listEntries(db, 40)]);
  const bodies = entries.map((e) => e.bodyTr);
  for (const row of unused) {
    if (row.origin === 'user' || row.rationale === 'safin') continue;
    if (quotesJournal(row.textTr, bodies)) await deletePrompt(db, row.id);
  }
}

function tooClose(question: string, other: string): boolean {
  const a = foldTr(question);
  const b = foldTr(other);
  if (!a || !b) return false;
  return a === b || (a.length > 24 && b.length > 24 && (a.includes(b) || b.includes(a)));
}

function quotesJournal(question: string, bodies: string[]): boolean {
  const q = foldTr(question)
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (q.length < 16) return false;
  return bodies.some((body) => {
    const folded = foldTr(body);
    if (folded.includes(q)) return true;
    return folded
      .split(/[.!?…]+/)
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .some((part) => part.length >= 24 && q.includes(part));
  });
}

function parseQuestions(raw: string): { tr: string; en: string }[] {
  const fromJson = (): { tr: string; en: string }[] => {
    const parsed = parseJsonLoose<{ questions?: { tr?: unknown; en?: unknown }[] }>(raw);
    return (parsed.questions ?? []).flatMap((q) => {
      const item = cleanPair(q.tr, q.en);
      return item ? [item] : [];
    });
  };

  try {
    const parsed = fromJson();
    if (parsed.length) return parsed;
  } catch {
    // A line of "Turkish | English" is still usable.
  }

  return raw.split(/\r?\n/).flatMap((line) => {
    const [tr, en] = line.split('|');
    const item = cleanPair(tr, en);
    return item ? [item] : [];
  });
}

function cleanPair(tr: unknown, en: unknown): { tr: string; en: string } | null {
  if (typeof tr !== 'string' || typeof en !== 'string') return null;
  const turkish = tr
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(soru|question)\s*\d*\s*[:.)\-–]\s*/i, '')
    .replace(/^\d+\s*[.)]\s*/, '')
    .replace(/^["'“”«]+|["'“”»]+$/g, '')
    .trim();
  const english = en.replace(/\s+/g, ' ').trim().replace(/^["'“”«]+|["'“”»]+$/g, '');
  if (!turkish || !english) return null;
  return { tr: turkish, en: english };
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

function nextOpen(taken: Set<string>, start: string): string {
  let date = start;
  for (let i = 0; i < 60 && taken.has(date); i++) date = addDays(date, 1);
  return date;
}
