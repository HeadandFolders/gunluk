import { desc, eq } from 'drizzle-orm';

import { isUnmetered } from '../agents/wifi';
import { selectedParagraph } from '../corpus/extract';
import type { Db } from '../db/client';
import { article, excerpt, pretranslation, pretranslationSentence, pretranslationWord } from '../db/schema';
import { newId } from '../lib/id';
import { isPureEnglish } from '../lib/turkish';
import { LlmError } from '../llm/types';
import { openRouterChat, openRouterSettings, paragraphTokenBudget, TRANSLATION_SYSTEM_PROMPT } from './openrouter';
import { parseTranslation } from './parse';
import { splitSentences } from './sentences';
import { sha256 } from './sha256';

const PER_PASS = 12;

let inflight: Promise<number> | null = null;

/**
 * Translates skimmed paragraphs that are not cached yet.
 * Runs after the feed fetch, and only on Wi-Fi. One request per paragraph.
 */
export function pretranslatePending(db: Db): Promise<number> {
  if (inflight) return inflight;
  inflight = pretranslatePendingNow(db).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function pretranslatePendingNow(db: Db): Promise<number> {
  if (!(await isUnmetered())) return 0;
  const { model, apiKey } = openRouterSettings();
  if (!model || !apiKey) return 0;

  const rows = await db
    .select({
      articleId: excerpt.articleId,
      id: excerpt.id,
      text: excerpt.text,
    })
    .from(excerpt)
    .innerJoin(article, eq(article.id, excerpt.articleId))
    .orderBy(desc(article.fetchedAt));

  const firstByArticle = new Map<string, { id: string; text: string }>();
  for (const row of rows) {
    const prev = firstByArticle.get(row.articleId);
    if (!prev || row.id < prev.id) firstByArticle.set(row.articleId, { id: row.id, text: row.text });
  }

  let done = 0;
  for (const row of firstByArticle.values()) {
    if (done >= PER_PASS) break;
    if (!(await isUnmetered())) break;
    const paragraph = selectedParagraph(row.text);
    if (!paragraph || isPureEnglish(paragraph)) continue;
    const hash = sha256(paragraph);
    const existing = await db
      .select({ hash: pretranslation.hash })
      .from(pretranslation)
      .where(eq(pretranslation.hash, hash))
      .limit(1);
    if (existing.length) continue;
    await pretranslateParagraph(db, paragraph, hash);
    done += 1;
  }
  return done;
}

async function pretranslateParagraph(db: Db, paragraph: string, hash: string): Promise<void> {
  const sentences = splitSentences(paragraph);
  if (!sentences.length) return;

  const request = {
    messages: [
      { role: 'system' as const, content: TRANSLATION_SYSTEM_PROMPT },
      { role: 'user' as const, content: JSON.stringify({ sentences }) },
    ],
    maxTokens: paragraphTokenBudget(paragraph, sentences.length),
  };

  let parsed = null;
  try {
    parsed = parseTranslation(await openRouterChat(request));
    if (!parsed) parsed = parseTranslation(await openRouterChat(request));
  } catch (err) {
    if (err instanceof LlmError && (err.kind === 'config' || err.kind === 'auth')) return;
    if (!(err instanceof LlmError)) throw err;
    return;
  }

  const matched = matchSentences(sentences, parsed);
  if (!matched) {
    await flagLive(db, hash, paragraph);
    return;
  }

  await db.insert(pretranslation).values({
    hash,
    paragraph,
    status: 'ready',
    createdAt: Date.now(),
  });
  for (const sentence of matched) {
    const sentenceRowId = newId();
    await db.insert(pretranslationSentence).values({
      id: sentenceRowId,
      paragraphHash: hash,
      sentenceId: sentence.id,
      text: sentence.text,
      translation: sentence.translation,
    });
    for (let position = 0; position < sentence.words.length; position++) {
      const word = sentence.words[position];
      await db.insert(pretranslationWord).values({
        id: newId(),
        sentenceId: sentenceRowId,
        position,
        surface: word.surface,
        lemma: word.lemma,
        meaning: word.meaning,
      });
    }
  }
}

function matchSentences(
  source: { id: string; text: string }[],
  parsed: ReturnType<typeof parseTranslation>,
): { id: string; text: string; translation: string; words: { surface: string; lemma: string; meaning: string }[] }[] | null {
  if (!parsed) return null;
  const byId = new Map(parsed.map((sentence) => [sentence.id, sentence]));
  const matched = [];
  for (const sentence of source) {
    const found = byId.get(sentence.id);
    if (!found) continue;
    matched.push({ ...found, text: sentence.text });
  }
  return matched.length ? matched : null;
}

async function flagLive(db: Db, hash: string, paragraph: string): Promise<void> {
  await db
    .insert(pretranslation)
    .values({ hash, paragraph, status: 'live', createdAt: Date.now() })
    .onConflictDoNothing();
}
