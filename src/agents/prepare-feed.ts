import { and, asc, gt, inArray, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { article } from '../db/schema';
import { getSetting, setSetting } from '../db/repo/settings';
import { isThreadsUrl } from '../lib/threads';
import { isPureEnglish } from '../lib/turkish';

const STAMP = 'feed_lang_at';
const PAGE = 40;

let preparing: Promise<number> | null = null;

/**
 * Decides which saved articles belong in Okuma.
 * Runs with the daily Wi-Fi feed pass. The tab then reads the stored language
 * and does not open article bodies again.
 */
export function prepareReadingFeed(db: Db): Promise<number> {
  if (preparing) return preparing;
  preparing = classifyNewArticles(db).finally(() => {
    preparing = null;
  });
  return preparing;
}

async function classifyNewArticles(db: Db): Promise<number> {
  const stamp = Number((await getSetting(db, STAMP)) || 0);
  const started = Date.now();
  let after = '';
  let changed = 0;

  for (;;) {
    const rows = await db
      .select({
        id: article.id,
        url: article.url,
        title: article.title,
        summary: article.summary,
        sample: sql<string>`substr(${article.rawText}, 1, 1800)`,
      })
      .from(article)
      .where(after ? and(gt(article.fetchedAt, stamp), gt(article.id, after)) : gt(article.fetchedAt, stamp))
      .orderBy(asc(article.id))
      .limit(PAGE);

    if (!rows.length || (after && rows[0].id <= after)) break;

    const english: string[] = [];
    const turkish: string[] = [];
    for (const row of rows) {
      (feedLang(row) === 'en' ? english : turkish).push(row.id);
      changed += 1;
    }
    if (english.length) {
      await db.update(article).set({ lang: 'en' }).where(inArray(article.id, english));
    }
    if (turkish.length) {
      await db.update(article).set({ lang: 'tr' }).where(inArray(article.id, turkish));
    }

    const last = rows[rows.length - 1];
    if (!last || rows.length < PAGE) break;
    after = last.id;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  await setSetting(db, STAMP, String(started));
  return changed;
}

function feedLang(row: {
  url: string;
  title: string;
  summary: string | null;
  sample: string | null;
}): 'tr' | 'en' {
  if (isThreadsUrl(row.url)) return 'tr';
  const body = (row.sample ?? '').trim();
  const lead = `${row.title}\n${row.summary ?? ''}`;
  if (!isPureEnglish(body.length >= 80 ? body : lead)) return 'tr';
  if (/[çğıöşüÇĞİÖŞÜıİ]/.test(lead)) return 'tr';
  return 'en';
}
