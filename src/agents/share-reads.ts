import { eq } from 'drizzle-orm';
import { DeviceEventEmitter } from 'react-native';

import { ARTICLES_CHANGED } from './ScourListener';
import type { Db } from '../db/client';
import { recordAgentRun } from '../db/repo/agents';
import { budgetOpen, centsForTokens } from '../db/repo/budget';
import { latestDoneShares, sharedUrls, type ActiveShare } from '../db/repo/suggestions';
import { effectiveSetting, getDeepApiKey, getSetting, setSetting, SETTING_KEYS } from '../db/repo/settings';
import { newId } from '../lib/id';
import { isPureEnglish } from '../lib/turkish';
import { parseJsonLoose } from '../llm/http';
import { createCloudProvider } from '../llm/providers';
import { LlmError } from '../llm/types';
import { article } from '../db/schema';
import { retainShownBatch, shownBatchIds } from '../db/repo/articles';
import { isUnmetered } from './wifi';
import { readSharedPage } from './shares';
import { matchTopic } from './share-topic';

/** Articles found from a share. Scour never fetches this id. */
export const SHARED_READS_SOURCE = 'shared:reads';

/** Last ordered list of share URLs sent to Gemini. The same five are not sent again. */
const PROMPT_URLS_KEY = 'share_read_urls';

const MAX_URLS = 4;
const RELEVANCE = 1.5;

const PROMPT =
  'The learner shared these pages, newest first. They are the only examples.\n' +
  'Return JSON: {"urls":["https://..."]}.\n' +
  'At most 4 URLs of real Turkish articles a learner who liked these would read.\n' +
  'No English articles. No commentary.';

let inflight: Promise<void> | null = null;

/**
 * Asks Gemini for a few real Turkish articles similar to the latest shares.
 * Skips when the five URLs are unchanged, Wi-Fi is down, the cap is spent,
 * or no Gemini key is set. A failed or empty answer adds nothing.
 */
export function suggestSharedReads(db: Db): Promise<void> {
  if (inflight) return inflight;
  inflight = run(db).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function run(db: Db): Promise<void> {
  if (!(await isUnmetered())) return;
  const key = await getDeepApiKey();
  if (!key) return;
  if (!(await budgetOpen(db))) return;

  const shares = await latestDoneShares(db);
  if (!shares.length) return;

  const stamp = shares.map((row) => canonicalUrl(row.url)).join('\n');
  const previous = (await getSetting(db, PROMPT_URLS_KEY))?.trim() ?? '';
  if (previous === stamp) return;

  const startedAt = Date.now();
  try {
    const model = effectiveSetting(SETTING_KEYS.deepModel, await getSetting(db, SETTING_KEYS.deepModel));
    const baseUrl = effectiveSetting(SETTING_KEYS.deepBaseUrl, await getSetting(db, SETTING_KEYS.deepBaseUrl));
    const provider = createCloudProvider({ apiKey: key, model, baseUrl });
    const response = await provider.complete({
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: promptBody(shares) },
      ],
      temperature: 0.2,
      maxTokens: 512,
    });
    const added = await keepUrls(db, response.text, shares);
    await setSetting(db, PROMPT_URLS_KEY, stamp);
    await recordAgentRun(db, {
      agent: 'share-reads',
      startedAt,
      status: 'ok',
      itemsIn: shares.length,
      itemsOut: added,
      tokensUsed: response.tokensUsed,
      costCents: centsForTokens(response.tokensUsed),
    });
    if (added > 0) DeviceEventEmitter.emit(ARTICLES_CHANGED);
  } catch (err) {
    const network = err instanceof LlmError && (err.kind === 'network' || err.kind === 'auth');
    await recordAgentRun(db, {
      agent: 'share-reads',
      startedAt,
      status: 'error',
      itemsIn: shares.length,
      errorText: err instanceof Error ? err.message : 'Benzer yazılar alınamadı.',
    });
    // A reached model that returned nothing, or an unusable answer, is done.
    // A down network can try the same five again on the next Wi-Fi pass.
    if (!network) await setSetting(db, PROMPT_URLS_KEY, stamp);
  }
}

export function promptBody(shares: ActiveShare[]): string {
  return shares
    .map((row, index) => {
      const title = (row.title || row.queryTr || row.url).trim();
      const excerpt = (row.excerpt || '').trim();
      return `${index + 1}. ${title}${excerpt ? ` — ${excerpt}` : ''}`;
    })
    .join('\n');
}

async function keepUrls(db: Db, raw: string, shares: ActiveShare[]): Promise<number> {
  let parsed: { urls?: unknown };
  try {
    parsed = parseJsonLoose<{ urls?: unknown }>(raw);
  } catch {
    return 0;
  }
  const candidates = Array.isArray(parsed.urls) ? parsed.urls : [];
  const blocked = new Set((await sharedUrls(db)).map(canonicalUrl));
  const newestTopic = shares.find((row) => row.topicId)?.topicId ?? null;
  const batchId = Date.now();

  let added = 0;
  for (const item of candidates) {
    if (added >= MAX_URLS) break;
    if (typeof item !== 'string') continue;
    let url: string;
    try {
      const parsedUrl = new URL(item.trim());
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') continue;
      url = parsedUrl.toString();
    } catch {
      continue;
    }
    if (blocked.has(canonicalUrl(url))) continue;
    if (await articleExists(db, url)) continue;

    const page = await readSharedPage(url).catch(() => null);
    if (!page?.title && !page?.text) continue;
    const sample = `${page.title}\n${page.text}`.trim();
    if (!sample) continue;
    if (isPureEnglish(page.text.length >= 80 ? page.text : sample)) continue;
    if (sample.length < 80 && !/[çğıöşüÇĞİÖŞÜıİ]/.test(sample)) continue;

    const topic = matchTopic(sample) ?? newestTopic;
    const id = newId();
    try {
      await db.insert(article).values({
        id,
        sourceId: SHARED_READS_SOURCE,
        url,
        title: page.title || url,
        publishedAt: null,
        fetchedAt: Date.now(),
        rawText: page.text.slice(0, 8000),
        summary: page.text.replace(/\s+/g, ' ').trim().slice(0, 240),
        lang: 'tr',
        relevanceScore: RELEVANCE,
        topic,
        readState: 'new',
        batchId,
      });
      added += 1;
    } catch {
      // The URL is already in the feed.
    }
  }
  if (added > 0) await retainShownBatch(db, batchId, await shownBatchIds(db, batchId));
  return added;
}

async function articleExists(db: Db, url: string): Promise<boolean> {
  const rows = await db.select({ id: article.id }).from(article).where(eq(article.url, url)).limit(1);
  return rows.length > 0;
}

/** Stable identity for "the same link", ignoring a trailing slash, hash, and tracking tags. */
export function canonicalUrl(raw: string): string {
  try {
    const url = new URL(raw.trim());
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('utm_') || key === 'fbclid' || key === 'si') url.searchParams.delete(key);
    }
    const path = url.pathname.replace(/\/+$/, '');
    const query = url.searchParams.toString();
    return `${url.protocol}//${url.host.toLowerCase()}${path}${query ? `?${query}` : ''}`;
  } catch {
    return raw.trim();
  }
}
