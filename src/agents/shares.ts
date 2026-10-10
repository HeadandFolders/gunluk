import { desc, eq } from 'drizzle-orm';

import { localModelReady } from '../llm/runtime';
import { fillSuggestionQuery, turkishTopic } from './topics';
import type { Db } from '../db/client';
import { addSuggestion, setSuggestionQuery } from '../db/repo/suggestions';
import { newId } from '../lib/id';
import { lowerTr } from '../lib/turkish';
import { shareSignal } from '../db/schema';

/**
 * A shared link or blurb. The page is not added to the feed.
 * Its subject becomes a Turkish topic so later recommendations stay in Turkish.
 */
export async function acceptShare(db: Db, raw: string): Promise<void> {
  const text = raw.trim();
  if (!text) return;

  const url = extractUrl(text);
  if (!url) {
    const suggestion = await addSuggestion(db, text);
    // A Turkish label already works as a search phrase. Translating an English
    // one needs the model, so failing there must not lose the topic itself.
    if (suggestion && !suggestion.queryTr) {
      await fillSuggestionQuery(db, suggestion).catch(() => undefined);
    }
    return;
  }

  const existing = await db.select().from(shareSignal).where(eq(shareSignal.url, url)).limit(1);
  if (existing[0]?.status === 'done') return;
  if (!existing[0]) {
    await db.insert(shareSignal).values({
      id: newId(),
      url,
      status: 'pending',
      createdAt: Date.now(),
    });
  } else if (existing[0].status === 'error') {
    await db.update(shareSignal).set({ status: 'pending', errorText: null }).where(eq(shareSignal.id, existing[0].id));
  }

  await processPendingShares(db);
}

/**
 * Turns shared links into reading topics.
 *
 * Never waits for the correction model: a share has to visibly change the feed
 * straight away, so the topic comes from the page title (or the link's own slug
 * when the page will not load) and the model is only used to improve on that
 * when it happens to be loaded already.
 */
export async function processPendingShares(db: Db): Promise<void> {
  const pending = await db.select().from(shareSignal).where(eq(shareSignal.status, 'pending')).limit(3);

  for (const row of pending) {
    const page = await fetchPage(row.url).catch(() => null);
    const fallback = topicFromTitle(page?.title || slugWords(row.url));

    let phrase = fallback;
    if (localModelReady()) {
      const source = [page?.title, page?.text].filter(Boolean).join('\n');
      if (source) {
        phrase = await turkishTopic(db, source).catch(() => fallback);
      }
    }

    if (!phrase) {
      await db
        .update(shareSignal)
        .set({ status: 'error', errorText: 'Bağlantıdan konu çıkarılamadı.' })
        .where(eq(shareSignal.id, row.id));
      continue;
    }

    const suggestion = await addSuggestion(db, phrase);
    if (suggestion) await setSuggestionQuery(db, suggestion.id, phrase);
    await db.update(shareSignal).set({ status: 'done', errorText: null }).where(eq(shareSignal.id, row.id));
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
    .set({ status: 'pending', errorText: null })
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

async function fetchPage(url: string): Promise<{ title: string; text: string }> {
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
