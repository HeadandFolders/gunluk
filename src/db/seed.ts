/**
 * Loads the bundled reading corpus (`assets/seed/corpus.json`) into SQLite.
 *
 * Runs on every launch but is a no-op unless the bundled corpus is newer than
 * the one already loaded. Rows are INSERT OR IGNORE, so a newer corpus adds
 * articles without clobbering read state, saved flags or interest edits.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import catalogPosts from '../../assets/seed/catalog-posts.json';
import meta from '../../assets/seed/corpus.meta.json';
import catalog from '../../assets/seed/feeds.json';

const CORPUS_VERSION_KEY = 'corpus_built_at';

interface CorpusFile {
  builtAt: number;
  topics: { id: string; label: string; weight: number }[];
  sources: {
    id: string;
    title: string;
    feedUrl: string;
    siteUrl: string;
    topic: string;
    liked: boolean;
    /** False for seed-only books with no live RSS. Defaults to true. */
    active?: boolean;
  }[];
  articles: {
    id: string;
    sourceId: string;
    url: string;
    title: string;
    author: string | null;
    publishedAt: number | null;
    topic: string;
    difficulty: string;
    relevance: number;
    summary: string | null;
    text: string;
    excerpts: { text: string; difficulty: string; hard: string[] }[];
  }[];
}

let packInflight: Promise<void> | null = null;

/** Loads the bundled articles. Safe to call from several screens at once. */
export function ensureReadingPack(db: SQLiteDatabase): Promise<void> {
  if (!packInflight) {
    packInflight = (async () => {
      await seedCorpus(db);
      try {
        await seedCatalog(db);
      } catch {
        // Corpus articles are already enough to read offline.
      }
    })().finally(() => {
      packInflight = null;
    });
  }
  return packInflight;
}

export async function seedCorpus(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ value: string | null }>(
    'SELECT value FROM setting WHERE key = ?',
    CORPUS_VERSION_KEY,
  );
  const count = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM article');
  // A stamped version with an empty table means the pack never landed. Load it
  // again so Okuma has something to open with no network.
  if (row?.value && Number(row.value) >= meta.builtAt && (count?.n ?? 0) > 0) return;

  // Required lazily: the corpus is ~2 MB and only needs evaluating when it changes.
  const corpus = require('../../assets/seed/corpus.json') as CorpusFile;

  await db.withTransactionAsync(async () => {
    const interest = await db.prepareAsync(
      'INSERT OR IGNORE INTO interest (id, label, weight, active, topic_id) VALUES (?, ?, ?, 1, ?)',
    );
    const source = await db.prepareAsync(
      `INSERT OR IGNORE INTO source (id, title, feed_url, site_url, added_by, active)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const article = await db.prepareAsync(
      `INSERT OR IGNORE INTO article
         (id, source_id, url, title, author, published_at, fetched_at, raw_text, summary, lang,
          relevance_score, topic, difficulty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'tr', ?, ?, ?)`,
    );
    const excerpt = await db.prepareAsync(
      'INSERT OR IGNORE INTO excerpt (id, article_id, text, difficulty, gloss_json) VALUES (?, ?, ?, ?, ?)',
    );
    // Articles already in the database are not re-inserted, so a corpus that
    // adds a field has to backfill it rather than rely on the INSERT.
    const backfill = await db.prepareAsync(
      'UPDATE article SET summary = ? WHERE url = ? AND summary IS NULL',
    );

    try {
      for (const t of corpus.topics) {
        await interest.executeAsync(t.id, t.label, t.weight, t.id);
      }
      for (const s of corpus.sources) {
        await source.executeAsync(
          s.id,
          s.title,
          s.feedUrl,
          s.siteUrl,
          s.liked ? 'user' : 'agent',
          s.active === false ? 0 : 1,
        );
      }
      for (const a of corpus.articles) {
        const res = await article.executeAsync(
          a.id,
          a.sourceId,
          a.url,
          a.title,
          a.author,
          a.publishedAt,
          corpus.builtAt,
          a.text,
          a.summary ?? null,
          a.relevance,
          a.topic,
          a.difficulty,
        );
        // Skipped because the URL is already present (possibly under an older id).
        if (res.changes === 0) {
          if (a.summary) await backfill.executeAsync(a.summary, a.url);
          continue;
        }
        for (let i = 0; i < a.excerpts.length; i++) {
          const e = a.excerpts[i];
          await excerpt.executeAsync(
            `${a.id}-${i}`,
            a.id,
            e.text,
            e.difficulty,
            JSON.stringify({ hard: e.hard }),
          );
        }
      }
    } finally {
      await Promise.all([
        interest.finalizeAsync(),
        source.finalizeAsync(),
        article.finalizeAsync(),
        excerpt.finalizeAsync(),
        backfill.finalizeAsync(),
      ]);
    }

    await db.runAsync(
      'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      CORPUS_VERSION_KEY,
      String(corpus.builtAt),
    );
  });
}

/** Topics that the OPML folders introduce. Existing corpus topics are left alone. */
const CATALOG_TOPICS = [
  { id: 'eglence', label: 'Eğlence', weight: 0.5 },
  { id: 'spor', label: 'Spor', weight: 0.5 },
  { id: 'gundem', label: 'Gündem', weight: 0.5 },
  { id: 'savunma', label: 'Savunma ve Sanayi', weight: 0.5 },
  { id: 'yasam', label: 'Yaşam', weight: 0.5 },
];

/**
 * OPML catalog (`assets/seed/feeds.json`) plus one stored post per feed
 * (`assets/seed/catalog-posts.json`). Runs on every launch.
 * INSERT OR IGNORE keeps a feed the learner switched off from coming back on,
 * and skips a URL that the corpus already stored under another id.
 */
export async function seedCatalog(db: SQLiteDatabase): Promise<void> {
  const fetchedAt = catalogPosts.builtAt;
  await db.withTransactionAsync(async () => {
    const interest = await db.prepareAsync(
      'INSERT OR IGNORE INTO interest (id, label, weight, active, topic_id) VALUES (?, ?, ?, 1, ?)',
    );
    const source = await db.prepareAsync(
      `INSERT OR IGNORE INTO source (id, title, feed_url, site_url, added_by, active)
       VALUES (?, ?, ?, ?, 'agent', 1)`,
    );
    const article = await db.prepareAsync(
      `INSERT OR IGNORE INTO article
         (id, source_id, url, title, author, published_at, fetched_at, raw_text, summary, lang,
          relevance_score, topic, difficulty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'tr', ?, ?, ?)`,
    );
    const excerpt = await db.prepareAsync(
      'INSERT OR IGNORE INTO excerpt (id, article_id, text, difficulty, gloss_json) VALUES (?, ?, ?, ?, ?)',
    );
    try {
      for (const topic of CATALOG_TOPICS) {
        await interest.executeAsync(topic.id, topic.label, topic.weight, topic.id);
      }
      for (const feed of catalog) {
        await source.executeAsync(feed.id, feed.title, feed.feedUrl, feed.siteUrl);
      }
      for (const post of catalogPosts.posts) {
        const res = await article.executeAsync(
          post.id,
          post.sourceId,
          post.url,
          post.title,
          post.author,
          post.publishedAt,
          fetchedAt,
          post.text,
          post.summary,
          post.relevance,
          post.topic,
          post.difficulty,
        );
        if (res.changes === 0) continue;
        for (let i = 0; i < post.excerpts.length; i++) {
          const piece = post.excerpts[i];
          await excerpt.executeAsync(
            `${post.id}-${i}`,
            post.id,
            piece.text,
            piece.difficulty,
            JSON.stringify({ hard: piece.hard }),
          );
        }
      }
    } finally {
      await Promise.all([
        interest.finalizeAsync(),
        source.finalizeAsync(),
        article.finalizeAsync(),
        excerpt.finalizeAsync(),
      ]);
    }
  });
}
