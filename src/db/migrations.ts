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
