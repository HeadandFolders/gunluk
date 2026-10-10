import { eq } from 'drizzle-orm';
import * as Network from 'expo-network';
import { DeviceEventEmitter } from 'react-native';

import { ARTICLES_CHANGED } from './ScourListener';
import { isUnmetered } from './wifi';
import type { Db } from '../db/client';
import { article, source } from '../db/schema';
import { getSetting, setSetting, SETTING_KEYS } from '../db/repo/settings';
import { newId } from '../lib/id';
import { isThreadsUrl } from '../lib/threads';
import { foldTr } from '../lib/turkish';

const SOCIAL_SOURCE = 'social';
const INBOX_PORT = 8091;
const INBOX_URL_KEY = 'social_inbox_url';
const bundled = require('../../assets/seed/social.json') as { items?: InboxItem[] };

let lanScanned = false;

interface InboxItem {
  url?: string;
  author?: string;
  excerpt?: string;
  topic?: string;
  difficulty?: string;
  summary?: string;
  fetched_at?: string;
}

function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

async function fetchItems(url: string, ms: number): Promise<InboxItem[] | null> {
  try {
    const response = await fetch(url, { signal: timeoutSignal(ms) });
    if (!response.ok) return null;
    const body = (await response.json()) as { items?: InboxItem[] };
    return Array.isArray(body.items) ? body.items : null;
  } catch {
    return null;
  }
}

/**
 * Loads the Threads posts shipped with the app, then the live desktop inbox.
 * The phone reaches the desktop on the same Wi-Fi, or on loopback after
 * `adb reverse tcp:8091 tcp:8091`.
 */
export async function pullSocialInbox(db: Db): Promise<void> {
  if (bundled.items?.length) await importItems(db, bundled.items);

  for (const url of await inboxUrls(db)) {
    const items = await fetchItems(url, 2500);
    if (!items?.length) continue;
    await setSetting(db, INBOX_URL_KEY, url);
    await importItems(db, items);
    return;
  }

  if (lanScanned || !(await isUnmetered())) return;
  lanScanned = true;
  const found = await scanLan();
  if (!found) return;
  await setSetting(db, INBOX_URL_KEY, found);
  const items = await fetchItems(found, 2500);
  if (items?.length) await importItems(db, items);
}

async function inboxUrls(db: Db): Promise<string[]> {
  const urls = [`http://127.0.0.1:${INBOX_PORT}/inbox`];
  const saved = [
    (await getSetting(db, INBOX_URL_KEY))?.trim() ?? '',
    (await getSetting(db, SETTING_KEYS.deepLanBaseUrl))?.trim() ?? '',
  ];
  for (const raw of saved) {
    if (!raw) continue;
    try {
      const host = new URL(raw).hostname;
      if (!host || host === '127.0.0.1' || host === 'localhost') continue;
      const port = new URL(raw).port;
      const url = port && port !== String(INBOX_PORT)
        ? `http://${host}:${INBOX_PORT}/inbox`
        : raw.includes('/inbox')
          ? raw
          : `http://${host}:${INBOX_PORT}/inbox`;
      urls.unshift(url);
    } catch {
      // A blank or malformed address just leaves the other candidates.
    }
  }
  return urls;
}

async function scanLan(): Promise<string | null> {
  let ip = '';
  try {
    ip = await Network.getIpAddressAsync();
  } catch {
    return null;
  }
  const parts = ip.split('.');
  if (parts.length !== 4 || parts[0] === '127') return null;
  const prefix = parts.slice(0, 3).join('.');
  const self = Number(parts[3]);
  const hosts = Array.from({ length: 254 }, (_, i) => i + 1).filter((n) => n !== self);
  for (let i = 0; i < hosts.length; i += 40) {
    const found = (
      await Promise.all(
        hosts.slice(i, i + 40).map(async (n) => {
          const url = `http://${prefix}.${n}:${INBOX_PORT}/inbox`;
          const items = await fetchItems(url, 700);
          return items?.length ? url : null;
        }),
      )
    ).find((url): url is string => !!url);
    if (found) return found;
  }
  return null;
}

const TOPIC_IDS: Record<string, string> = {
  'yapay zeka': 'ai_tech',
  bilim: 'science',
  felsefe: 'philosophy',
  'gundelik hayat': 'psychology',
};

function topicId(label: string | undefined): string | null {
  if (!label) return null;
  return TOPIC_IDS[foldTr(label)] ?? null;
}

async function ensureSource(db: Db, id: string, title: string, site: string): Promise<void> {
  const existing = await db.select({ id: source.id }).from(source).where(eq(source.id, id)).limit(1);
  if (existing[0]) return;
  await db.insert(source).values({
    id,
    title,
    feedUrl: 'http://127.0.0.1:8091/inbox',
    siteUrl: site,
    addedBy: 'agent',
    active: false,
  });
}

async function importItems(db: Db, items: InboxItem[]): Promise<void> {
  let added = 0;
  for (const item of items) {
    const url = item.url?.trim();
    const excerpt = item.excerpt?.trim();
    if (!url || !excerpt) continue;
    const threads = isThreadsUrl(url);
    const sourceId = threads ? 'social:threads' : SOCIAL_SOURCE;
    await ensureSource(
      db,
      sourceId,
      threads ? 'Threads' : 'X',
      threads ? 'https://www.threads.net' : 'https://x.com',
    );
    const found = await db.select({ id: article.id }).from(article).where(eq(article.url, url)).limit(1);
    if (found[0]) continue;
    const published = item.fetched_at ? Date.parse(item.fetched_at) : NaN;
    await db.insert(article).values({
      id: newId(),
      sourceId,
      url,
      title: (item.summary || excerpt).slice(0, 120),
      author: item.author || null,
      publishedAt: Number.isFinite(published) ? published : null,
      fetchedAt: Date.now(),
      rawText: excerpt.slice(0, 280),
      summary: item.summary || excerpt.slice(0, 180),
      lang: 'tr',
      relevanceScore: threads ? 2 : 0.7,
      topic: topicId(item.topic),
      difficulty: item.difficulty || null,
    });
    added += 1;
  }
  if (added > 0) DeviceEventEmitter.emit(ARTICLES_CHANGED);
}
