/**
 * SQL migrations are the source of truth for the database shape.
 * `schema.ts` mirrors them for typed queries only — when you change one, change both.
 *
 * Versioning uses SQLite's `PRAGMA user_version`, so migrating needs no extra
 * tables, no build-time codegen, and no Metro/Babel configuration.
 *
 * Append-only: never edit a migration that has shipped, add a new one.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

const MIGRATIONS: string[] = [
  // 001 — full schema
  `
  CREATE TABLE entry (
    id           TEXT PRIMARY KEY NOT NULL,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    body_tr      TEXT NOT NULL DEFAULT '',
    body_native  TEXT,
    source       TEXT NOT NULL DEFAULT 'typed',
    prompt_id    TEXT REFERENCES prompt(id) ON DELETE SET NULL,
    word_count   INTEGER NOT NULL DEFAULT 0,
    status       TEXT NOT NULL DEFAULT 'draft'
  );
  CREATE INDEX entry_created_idx ON entry (created_at DESC);

  CREATE TABLE entry_image (
    id          TEXT PRIMARY KEY NOT NULL,
    entry_id    TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
    local_uri   TEXT NOT NULL,
    page_index  INTEGER NOT NULL DEFAULT 0,
    captured_at INTEGER NOT NULL
  );
  CREATE INDEX entry_image_entry_idx ON entry_image (entry_id);

  -- Raw recognition output is kept apart from entry.body_tr so that hand-edits
  -- never destroy it. The difference between the two is our measured OCR error rate.
  CREATE TABLE ocr_result (
    id              TEXT PRIMARY KEY NOT NULL,
    entry_image_id  TEXT NOT NULL REFERENCES entry_image(id) ON DELETE CASCADE,
    provider        TEXT NOT NULL,
    model           TEXT,
    raw_text        TEXT NOT NULL,
    mean_confidence REAL,
    blocks_json     TEXT,
    created_at      INTEGER NOT NULL
  );
  CREATE INDEX ocr_result_image_idx ON ocr_result (entry_image_id);

  CREATE TABLE correction (
    id             TEXT PRIMARY KEY NOT NULL,
    entry_id       TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
    provider       TEXT NOT NULL,
    model          TEXT,
    corrected_text TEXT NOT NULL,
    overall_note   TEXT,
    created_at     INTEGER NOT NULL
  );
  CREATE INDEX correction_entry_idx ON correction (entry_id);

  -- accepted is intentionally three-state: NULL = undecided, 0 = rejected, 1 = accepted.
  -- A rejected correction is signal that the model was wrong or too pedantic.
  CREATE TABLE correction_item (
    id            TEXT PRIMARY KEY NOT NULL,
    correction_id TEXT NOT NULL REFERENCES correction(id) ON DELETE CASCADE,
    span_start    INTEGER NOT NULL,
    span_end      INTEGER NOT NULL,
    original      TEXT NOT NULL,
    replacement   TEXT NOT NULL,
    category      TEXT NOT NULL,
    severity      TEXT NOT NULL DEFAULT 'error',
    explanation   TEXT,
    accepted      INTEGER
  );
  CREATE INDEX correction_item_correction_idx ON correction_item (correction_id);
  CREATE INDEX correction_item_category_idx ON correction_item (category);

  CREATE TABLE vocab_item (
    id                  TEXT PRIMARY KEY NOT NULL,
    lemma               TEXT NOT NULL,
    surface_form        TEXT,
    gloss               TEXT,
    first_seen_entry_id TEXT REFERENCES entry(id) ON DELETE SET NULL,
    source              TEXT NOT NULL DEFAULT 'manual',
    times_seen          INTEGER NOT NULL DEFAULT 0,
    times_wrong         INTEGER NOT NULL DEFAULT 0,
    next_review_at      INTEGER
  );
  CREATE UNIQUE INDEX vocab_item_lemma_idx ON vocab_item (lemma);

  CREATE TABLE interest (
    id     TEXT PRIMARY KEY NOT NULL,
    label  TEXT NOT NULL,
    weight REAL NOT NULL DEFAULT 1.0,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE source (
    id              TEXT PRIMARY KEY NOT NULL,
    title           TEXT NOT NULL,
    feed_url        TEXT NOT NULL,
    site_url        TEXT,
    added_by        TEXT NOT NULL DEFAULT 'user',
    quality_score   REAL,
    active          INTEGER NOT NULL DEFAULT 1,
    last_fetched_at INTEGER
  );
  CREATE UNIQUE INDEX source_feed_idx ON source (feed_url);

  CREATE TABLE article (
    id              TEXT PRIMARY KEY NOT NULL,
    source_id       TEXT REFERENCES source(id) ON DELETE CASCADE,
    url             TEXT NOT NULL,
    title           TEXT NOT NULL,
    author          TEXT,
    published_at    INTEGER,
    fetched_at      INTEGER NOT NULL,
    raw_text        TEXT,
    lang            TEXT,
    relevance_score REAL,
    curator_note    TEXT,
    read_state      TEXT NOT NULL DEFAULT 'new'
  );
  CREATE UNIQUE INDEX article_url_idx ON article (url);

  CREATE TABLE excerpt (
    id         TEXT PRIMARY KEY NOT NULL,
    article_id TEXT NOT NULL REFERENCES article(id) ON DELETE CASCADE,
    text       TEXT NOT NULL,
    difficulty TEXT,
    gloss_json TEXT
  );
  CREATE INDEX excerpt_article_idx ON excerpt (article_id);

  CREATE TABLE prompt (
    id            TEXT PRIMARY KEY NOT NULL,
    text_tr       TEXT NOT NULL,
    text_native   TEXT,
    scheduled_for TEXT NOT NULL,
    rationale     TEXT,
    origin        TEXT NOT NULL DEFAULT 'agent-local',
    used_entry_id TEXT REFERENCES entry(id) ON DELETE SET NULL
  );
  CREATE INDEX prompt_scheduled_idx ON prompt (scheduled_for);

  CREATE TABLE agent_run (
    id          TEXT PRIMARY KEY NOT NULL,
    agent       TEXT NOT NULL,
    started_at  INTEGER NOT NULL,
    ended_at    INTEGER,
    status      TEXT NOT NULL DEFAULT 'ok',
    items_in    INTEGER NOT NULL DEFAULT 0,
    items_out   INTEGER NOT NULL DEFAULT 0,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    cost_cents  REAL NOT NULL DEFAULT 0,
    error_text  TEXT
  );
  CREATE INDEX agent_run_started_idx ON agent_run (started_at DESC);

  CREATE TABLE model_asset (
    id            TEXT PRIMARY KEY NOT NULL,
    name          TEXT NOT NULL,
    role          TEXT NOT NULL,
    quant         TEXT,
    bytes         INTEGER NOT NULL DEFAULT 0,
    sha256        TEXT,
    local_uri     TEXT,
    state         TEXT NOT NULL DEFAULT 'absent',
    downloaded_at INTEGER
  );

  CREATE TABLE setting (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT
  );
  `,

  // 002 — topic + difficulty on articles, for the bundled offline corpus and
  // for the Curator agent to rank against the user's interest weights.
  `
  ALTER TABLE article ADD COLUMN topic TEXT;
  ALTER TABLE article ADD COLUMN difficulty TEXT;
  CREATE INDEX article_topic_idx ON article (topic);
  CREATE INDEX article_read_state_idx ON article (read_state);
  CREATE INDEX article_relevance_idx ON article (relevance_score DESC);
  `,

  // 003 — interest rows are keyed by a stable topic id so the corpus, the
  // agents and the UI all agree on what a topic is.
  `
  ALTER TABLE interest ADD COLUMN topic_id TEXT;
  CREATE UNIQUE INDEX interest_topic_idx ON interest (topic_id);
  `,

  // 004 — per-article like, so finishing a piece can raise its topic's weight.
  `
  ALTER TABLE article ADD COLUMN liked INTEGER NOT NULL DEFAULT 0;
  `,

  // 005 — topics the user typed or shared. query_tr is the Turkish search
  // phrase; the shared page itself is never added to the reading feed.
  `
  ALTER TABLE interest ADD COLUMN query_tr TEXT;
  CREATE TABLE share_signal (
    id         TEXT PRIMARY KEY NOT NULL,
    url        TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'pending',
    error_text TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX share_signal_url_idx ON share_signal (url);
  `,

  // 006 — the publication's own summary line. The feed used to show a learning
  // excerpt, which is a mid-article fragment and reads as nonsense out of context.
  `
  ALTER TABLE article ADD COLUMN summary TEXT;
  `,

  // 007 — a swiped-away question stays in the table so the next list can
  // avoid that shape, but it no longer appears on the day.
  `
  ALTER TABLE prompt ADD COLUMN disliked INTEGER NOT NULL DEFAULT 0;
  `,

  // 008 — daily vocabulary tutor. The lesson, the learner's answer, and the
  // correction queue live on one row so a restart cannot lose a submission
  // or create a second correction for it.
  `
  CREATE TABLE vocab_lesson (
    id                    TEXT PRIMARY KEY NOT NULL,
    word                  TEXT NOT NULL,
    lemma                 TEXT NOT NULL,
    part_of_speech        TEXT NOT NULL,
    english_meaning       TEXT NOT NULL,
    bilingual_explanation TEXT NOT NULL,
    pronunciation         TEXT,
    example_turkish       TEXT NOT NULL,
    example_english       TEXT NOT NULL,
    challenge_prompt      TEXT NOT NULL,
    reference_answer      TEXT NOT NULL,
    correction_guidance   TEXT,
    created_at            INTEGER NOT NULL,
    batch_date            TEXT NOT NULL,
    position              INTEGER NOT NULL DEFAULT 0,
    status                TEXT NOT NULL DEFAULT 'new',
    user_answer           TEXT,
    submitted_at          INTEGER,
    correction_status     TEXT NOT NULL DEFAULT 'not_submitted',
    correction_json       TEXT,
    last_reviewed_at      INTEGER,
    retry_count           INTEGER NOT NULL DEFAULT 0,
    last_attempt_at       INTEGER
  );
  CREATE INDEX vocab_lesson_batch_idx ON vocab_lesson (batch_date, position);
  CREATE UNIQUE INDEX vocab_lesson_lemma_idx ON vocab_lesson (lemma);
  CREATE INDEX vocab_lesson_queue_idx ON vocab_lesson (correction_status, submitted_at);
  `,

  // 009 — when a word joined the Kelime list, so the feed can open newest first.
  `
  ALTER TABLE vocab_item ADD COLUMN created_at INTEGER;
  `,

  // 010 — a shared page remembers its title, a short excerpt, the Turkish
  // phrase, and the topic whose weight it already raised. The latest five
  // done rows are the only shares the feed and Gemini see.
  `
  ALTER TABLE share_signal ADD COLUMN title TEXT;
  ALTER TABLE share_signal ADD COLUMN excerpt TEXT;
  ALTER TABLE share_signal ADD COLUMN query_tr TEXT;
  ALTER TABLE share_signal ADD COLUMN topic_id TEXT;
  ALTER TABLE share_signal ADD COLUMN weight_raised INTEGER NOT NULL DEFAULT 0;
  `,

  // 011 — one-time pin so a newly added source can lead the next Okuma list.
  `
  ALTER TABLE article ADD COLUMN lead INTEGER NOT NULL DEFAULT 0;
  `,

  // 012 — pretranslation of the one skimmed paragraph. The hash is SHA-256 of
  // that paragraph, so the full article is never the cache key.
  `
  CREATE TABLE pretranslation (
    hash       TEXT PRIMARY KEY NOT NULL,
    paragraph  TEXT NOT NULL,
    status     TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE pretranslation_sentence (
    id             TEXT PRIMARY KEY NOT NULL,
    paragraph_hash TEXT NOT NULL REFERENCES pretranslation(hash) ON DELETE CASCADE,
    sentence_id    TEXT NOT NULL,
    text           TEXT NOT NULL,
    translation    TEXT
  );
  CREATE INDEX pretranslation_sentence_text_idx ON pretranslation_sentence (text);
  CREATE UNIQUE INDEX pretranslation_sentence_key_idx ON pretranslation_sentence (paragraph_hash, sentence_id);

  CREATE TABLE pretranslation_word (
    id          TEXT PRIMARY KEY NOT NULL,
    sentence_id TEXT NOT NULL REFERENCES pretranslation_sentence(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    surface     TEXT NOT NULL,
    lemma       TEXT NOT NULL,
    meaning     TEXT NOT NULL
  );
  CREATE INDEX pretranslation_word_sentence_idx ON pretranslation_word (sentence_id, position);

  CREATE TABLE phrase_translation (
    hash        TEXT PRIMARY KEY NOT NULL,
    phrase      TEXT NOT NULL,
    translation TEXT NOT NULL,
    created_at  INTEGER NOT NULL
  );
  `,

  // 013 — articles inserted by one fetch share a batch. Okuma tints only the
  // newest batch that still has a visible article. A fetch that adds nothing
  // leaves the previous batch in place.
  `
  ALTER TABLE article ADD COLUMN batch_id INTEGER;
  `,

  // 014 — Deathmode pool. Separate from articles. used_words are Reverso lookups
  // that already produced a stored sentence.
  `
  CREATE TABLE death_item (
    id          TEXT PRIMARY KEY NOT NULL,
    kind        TEXT NOT NULL,
    english     TEXT NOT NULL,
    turkish     TEXT,
    source_word TEXT,
    source_url  TEXT,
    source      TEXT NOT NULL,
    fetched_at  INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX death_item_english_idx ON death_item (kind, english);
  CREATE INDEX death_item_kind_idx ON death_item (kind, fetched_at);

  CREATE TABLE used_words (
    word    TEXT PRIMARY KEY NOT NULL,
    used_at INTEGER NOT NULL
  );

  CREATE TABLE death_seen (
    item_id TEXT PRIMARY KEY NOT NULL,
    seen_at INTEGER NOT NULL
  );

  CREATE TABLE death_run (
    id            TEXT PRIMARY KEY NOT NULL,
    mistakes      INTEGER NOT NULL,
    cleared       INTEGER NOT NULL,
    best_cleared  INTEGER NOT NULL,
    phase         TEXT NOT NULL,
    kind          TEXT NOT NULL,
    item_id       TEXT,
    answer        TEXT,
    grade_json    TEXT,
    last_item_id  TEXT
  );
  `,

  // 015 — a seen Deathmode item is spent only when the session that used it ends.
  `
  ALTER TABLE death_seen ADD COLUMN spent INTEGER NOT NULL DEFAULT 0;
  `,

  // 016 — Deathmode preparation lock. Cleared on the next launch if a run was killed.
  `
  ALTER TABLE death_run ADD COLUMN preparing INTEGER NOT NULL DEFAULT 0;
  `,

  // 017 — Guess the Word nouns, and which run used each word.
  `
  CREATE TABLE game_words (
    id                  TEXT PRIMARY KEY NOT NULL,
    english             TEXT NOT NULL,
    turkish_primary     TEXT NOT NULL,
    turkish_alternates  TEXT NOT NULL DEFAULT '[]',
    pos                 TEXT NOT NULL DEFAULT 'noun',
    created_at          INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX game_words_english_idx ON game_words (english);
  CREATE UNIQUE INDEX game_words_turkish_idx ON game_words (turkish_primary);

  CREATE TABLE game_run (
    id         TEXT PRIMARY KEY NOT NULL,
    started_at INTEGER NOT NULL
  );

  CREATE TABLE game_word_run (
    word_id TEXT NOT NULL,
    run_id  TEXT NOT NULL,
    PRIMARY KEY (word_id, run_id)
  );
  CREATE INDEX game_word_run_run_idx ON game_word_run (run_id);
  `,

  // 018 — Where a game noun came from. Seed rows stay seed; the daily job writes llm.
  `
  ALTER TABLE game_words ADD COLUMN source TEXT NOT NULL DEFAULT 'seed';
  `,

  // 019 — Bookmark, separate from read_state. Kaydedilenler reads this column.
  // Rows that were still marked read_state = 'saved' are recovered here.
  `
  ALTER TABLE article ADD COLUMN saved INTEGER NOT NULL DEFAULT 0;
  UPDATE article SET saved = 1 WHERE read_state = 'saved';
  `,

  // 020 — Deathmode Prepare progress for the current run, one row per mode.
  `
  CREATE TABLE death_prep (
    kind     TEXT PRIMARY KEY NOT NULL,
    added    INTEGER NOT NULL DEFAULT 0,
    running  INTEGER NOT NULL DEFAULT 0,
    error    TEXT,
    complete INTEGER NOT NULL DEFAULT 0
  );
  `,
];

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;

  for (let version = current; version < MIGRATIONS.length; version++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
    });
    // PRAGMA cannot be parameterised; version is a loop index, never user input.
    await db.execAsync(`PRAGMA user_version = ${version + 1};`);
  }
}
