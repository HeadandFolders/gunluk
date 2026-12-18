/**
 * Kaydedilenler must keep a bookmarked article across a feed refresh.
 *
 * The bookmark is its own column. Marking the article read, classifying it as
 * English, or fetching the same URL again must not drop it. Removing the
 * publication must not delete it either.
 *
 * Run: npx tsx scripts/check-saved-articles.ts
 */
import { DatabaseSync } from 'node:sqlite';

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/sqlite-proxy';

import type { Db } from '../src/db/client';
import {
  listArticles,
  replaceArticleText,
  setArticleSaved,
  setReadState,
} from '../src/db/repo/articles';
import { removeSource } from '../src/db/repo/sources';
import * as schema from '../src/db/schema';

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

function openDb(): Db {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE source (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      feed_url TEXT NOT NULL,
      site_url TEXT,
      added_by TEXT NOT NULL DEFAULT 'user',
      quality_score REAL,
      active INTEGER NOT NULL DEFAULT 1,
      last_fetched_at INTEGER
    );
    CREATE TABLE article (
      id TEXT PRIMARY KEY NOT NULL,
      source_id TEXT REFERENCES source(id) ON DELETE CASCADE,
      url TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      author TEXT,
      published_at INTEGER,
      fetched_at INTEGER NOT NULL,
      raw_text TEXT,
      summary TEXT,
      lang TEXT,
      relevance_score REAL,
      curator_note TEXT,
      read_state TEXT NOT NULL DEFAULT 'new',
      topic TEXT,
      difficulty TEXT,
      liked INTEGER NOT NULL DEFAULT 0,
      lead INTEGER NOT NULL DEFAULT 0,
      batch_id INTEGER,
      saved INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE excerpt (
      id TEXT PRIMARY KEY NOT NULL,
      article_id TEXT NOT NULL,
      text TEXT NOT NULL,
      difficulty TEXT,
      gloss_json TEXT
    );
  `);

  const db = drizzle(
    async (sql, params, method) => {
      const stmt = sqlite.prepare(sql);
      stmt.setReturnArrays(true);
      const bind = params.map((value) => (value === undefined ? null : value));
      if (method === 'run') {
        stmt.run(...bind);
        return { rows: [] };
      }
      const rows = stmt.all(...bind) as unknown[][];
      if (method === 'get') return { rows: rows[0] ?? [] };
      return { rows };
    },
    { schema },
  );
  return db as unknown as Db;
}

async function main(): Promise<void> {
  const db = openDb();
  await db.insert(schema.source).values({
    id: 'found:paper',
    title: 'Kağıt',
    feedUrl: 'https://example.test/feed',
    addedBy: 'agent',
  });
  await db.insert(schema.article).values({
    id: 'article-1',
    sourceId: 'found:paper',
    url: 'https://example.test/yazilar/bir',
    title: 'Eski başlık',
    publishedAt: 1,
    fetchedAt: 1,
    rawText: 'Eski gövde.',
    summary: 'Eski özet',
    lang: 'en',
    topic: 'science',
    difficulty: 'B1',
    readState: 'new',
  });

  await setArticleSaved(db, 'article-1', true);
  await setReadState(db, 'article-1', 'read');

  // The refresh path: same URL, new text, same row. No second id.
  await replaceArticleText(db, 'article-1', {
    title: 'Yeni başlık',
    url: 'https://example.test/yazilar/bir',
    author: null,
    publishedAt: 2,
    summary: 'Yeni özet',
    text: 'Yenilenmiş gövde.',
    difficulty: 'B1',
    excerpts: [{ text: 'Yenilenmiş gövde.', difficulty: 'B1', hard: [] }],
  });

  let rejected = false;
  try {
    await db.insert(schema.article).values({
      id: 'article-2',
      sourceId: 'found:paper',
      url: 'https://example.test/yazilar/bir',
      title: 'Kopya',
      fetchedAt: 3,
    });
  } catch {
    rejected = true;
  }
  assert(rejected, 'a refresh must not insert a second row for the same URL');

  const saved = await listArticles(db, { saved: true });
  assert(saved.length === 1, `Kaydedilenler should list the bookmark, got ${saved.length}`);
  assert(saved[0]?.id === 'article-1', 'the saved row must keep its original id');
  assert(saved[0]?.saved === true, 'the bookmark flag must still be set');
  assert(saved[0]?.title === 'Yeni başlık', 'the refresh may rewrite the text');
  assert(saved[0]?.readState === 'read', 'marking it read must not clear the bookmark');

  await db.insert(schema.article).values({
    id: 'article-loose',
    sourceId: 'found:paper',
    url: 'https://example.test/yazilar/iki',
    title: 'Kaydedilmemiş',
    fetchedAt: 4,
    lang: 'tr',
  });
  await removeSource(db, 'found:paper');
  const afterRemoval = await listArticles(db, { saved: true });
  assert(
    afterRemoval.some((row) => row.id === 'article-1'),
    'removing the publication must not delete the saved article',
  );
  assert(
    !afterRemoval.some((row) => row.id === 'article-loose'),
    'an unsaved article may leave with its publication',
  );

  // A bookmark that was only stored as read_state = 'saved' is copied across.
  await db.insert(schema.article).values({
    id: 'legacy',
    url: 'https://example.test/yazilar/uc',
    title: 'Eski yer imi',
    fetchedAt: 5,
    lang: 'en',
    readState: 'saved',
    saved: false,
  });
  await db.run(sql`UPDATE article SET saved = 1 WHERE read_state = 'saved' AND id = 'legacy'`);
  const recovered = await listArticles(db, { saved: true });
  assert(
    recovered.some((row) => row.id === 'legacy'),
    'a legacy read_state = saved row must come back into Kaydedilenler',
  );

  console.log('saved articles survive refresh, read, English, and source removal');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
