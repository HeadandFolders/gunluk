import { desc, eq } from 'drizzle-orm';

import { raiseTopicWeight } from '../db/repo/articles';
import type { Db } from '../db/client';
import { addSuggestion } from '../db/repo/suggestions';
import { newId } from '../lib/id';
import { lowerTr } from '../lib/turkish';
import { shareSignal } from '../db/schema';
import { nameShare } from './share-topic';
import { fillSuggestionQuery } from './topics';

/**
 * A shared link. The page is not added to the feed.
 * Sharing it again moves it to the front of the latest five.
 */
export async function acceptShare(db: Db, raw: string): Promise<void> {
  const text = raw.trim();
  if (!text) return;

  const url = extractUrl(text);
  if (!url) {
    const suggestion = await addSuggestion(db, text);
    if (suggestion && !suggestion.queryTr) {
      await fillSuggestionQuery(db, suggestion).catch(() => undefined);
    }
    return;
  }

  const now = Date.now();
  const existing = await db.select().from(shareSignal).where(eq(shareSignal.url, url)).limit(1);
  if (!existing[0]) {
    await db.insert(shareSignal).values({
      id: newId(),
      url,
      status: 'pending',
      createdAt: now,
    });
  } else {
    await db
      .update(shareSignal)
      .set({ status: 'pending', errorText: null, createdAt: now })
      .where(eq(shareSignal.id, existing[0].id));
  }

  await processPendingShares(db);
}

const weightClaims = new Set<string>();

/**
 * Reads pending links. The topic phrase is ready even when the on-device
 * model is not; that model only improves the phrase when it is already loaded.
 * A link does not create an interest row.
 */
export async function processPendingShares(db: Db): Promise<void> {
  const pending = await db.select().from(shareSignal).where(eq(shareSignal.status, 'pending')).limit(5);

  for (const row of pending) {
    const page = await readSharedPage(row.url).catch(() => null);
    const title = (page?.title || topicFromTitle(slugWords(row.url))).trim();
    const excerpt = (page?.text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    const fallback = topicFromTitle(title);

    if (!fallback) {
      await db
        .update(shareSignal)
        .set({ status: 'error', errorText: 'Bağlantıdan konu çıkarılamadı.' })
        .where(eq(shareSignal.id, row.id));
      continue;
    }

    const named = await nameShare(db, title, excerpt, fallback);
    const phrase = named.phrase.trim() || fallback;
    if (named.topicId && !row.weightRaised && !weightClaims.has(row.id)) {
      weightClaims.add(row.id);
      await raiseTopicWeight(db, named.topicId);
    }

    await db
      .update(shareSignal)
      .set({
        status: 'done',
        errorText: null,
        title: title.slice(0, 200),
        excerpt,
        queryTr: phrase.slice(0, 80),
        topicId: named.topicId ?? row.topicId,
        weightRaised: row.weightRaised || Boolean(named.topicId),
      })
      .where(eq(shareSignal.id, row.id));
  }
}

/** Words Turkish headlines are full of but that say nothing about the subject. */
const STOPWORDS = new Set([
  'bir', 've', 'ile', 'için', 'bu', 'şu', 'o', 'da', 'de', 'ki', 'mi', 'ne',
  'daha', 'en', 'çok', 'az', 'gibi', 'kadar', 'sonra', 'önce', 'ama', 'fakat',
  'ancak', 'her', 'tüm', 'olarak', 'oldu', 'olan', 'var', 'yok', 'nasıl',
  'neden', 'kim', 'hangi', 'son', 'yeni', 'büyük', 'küçük', 'haber', 'haberler',
  'video', 'foto', 'galeri', 'canlı', 'özel', 'dakika', 'the', 'and', 'for',
  'with', 'news',
]);

/**
 * A short subject phrase from a headline. Keeps the words a reader would search
 * for and drops the publication name and the filler around it.
 */
export function topicFromTitle(raw: string): string {
  const headline = raw
    .split(/\s[|–—•»·]\s|\s-\s/)[0]
    ?.replace(/\s+/g, ' ')
    .trim();
  if (!headline) return '';

  const words = headline
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOPWORDS.has(lowerTr(w)));

  const picked = words.slice(0, 4);
  if (!picked.length) return headline.slice(0, 60);
  return picked.join(' ');
}

/** Last meaningful path segment of a URL, as words. Used when the page will not load. */
function slugWords(url: string): string {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const slug = [...parts].reverse().find((p) => /[\p{L}]{4}/u.test(p)) ?? '';
    return slug
      .replace(/\.(html?|php|aspx?)$/i, '')
      .replace(/[-_]+/g, ' ')
      // Trailing ids like "articles/c9x2k1" carry no subject.
      .replace(/\b[a-z0-9]{8,}\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

export type ShareRow = {
  id: string;
  url: string;
  status: 'pending' | 'done' | 'error';
  errorText: string | null;
  createdAt: number;
};

export async function listShares(db: Db): Promise<ShareRow[]> {
  const rows = await db.select().from(shareSignal).orderBy(desc(shareSignal.createdAt));
  return rows.map((row) => ({
    id: row.id,
    url: row.url,
    status: row.status,
    errorText: row.errorText,
    createdAt: row.createdAt,
  }));
}

/** Queue one link again and try it immediately. */
export async function retryShare(db: Db, id: string): Promise<void> {
  await db
    .update(shareSignal)
    .set({ status: 'pending', errorText: null, createdAt: Date.now() })
    .where(eq(shareSignal.id, id));
  await processPendingShares(db);
}

export async function pendingShareCount(db: Db): Promise<number> {
  const rows = await db.select({ id: shareSignal.id }).from(shareSignal).where(eq(shareSignal.status, 'pending'));
  return rows.length;
}

function extractUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  try {
    const url = new URL(match[0].replace(/[)\].,]+$/g, ''));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function readSharedPage(url: string): Promise<{ title: string; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'text/html,text/plain',
        'User-Agent': 'Mozilla/5.0 (compatible; Gunluk/1.0)',
      },
    });
    if (!res.ok) throw new Error(`Sayfa açılmadı (${res.status}).`);
    const html = (await res.text()).slice(0, 200_000);
    const og = /property=["']og:title["']\s+content=["']([^"']+)["']/i.exec(html)?.[1];
    const titleTag = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1];
    const title = decodeEntities(og || titleTag || '').trim();
    const text = decodeEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' '),
    ).trim().slice(0, 700);
    if (!title && !text) throw new Error('Sayfada metin yok.');
    return { title, text };
  } finally {
    clearTimeout(timer);
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}
