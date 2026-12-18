/**
 * Typed mirror of the SQL in `migrations.ts`, used for queries only.
 * Drizzle never creates tables here — the migrations do. Keep the two in sync.
 */

import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const entry = sqliteTable(
  'entry',
  {
    id: text('id').primaryKey(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    bodyTr: text('body_tr').notNull().default(''),
    bodyNative: text('body_native'),
    source: text('source', { enum: ['typed', 'scanned', 'ink'] })
      .notNull()
      .default('typed'),
    promptId: text('prompt_id'),
    wordCount: integer('word_count').notNull().default(0),
    status: text('status', { enum: ['draft', 'done'] })
      .notNull()
      .default('draft'),
  },
  (t) => [index('entry_created_idx').on(t.createdAt)],
);

export const entryImage = sqliteTable('entry_image', {
  id: text('id').primaryKey(),
  entryId: text('entry_id').notNull(),
  localUri: text('local_uri').notNull(),
  pageIndex: integer('page_index').notNull().default(0),
  capturedAt: integer('captured_at').notNull(),
});

export const ocrResult = sqliteTable('ocr_result', {
  id: text('id').primaryKey(),
  entryImageId: text('entry_image_id').notNull(),
  provider: text('provider').notNull(),
  model: text('model'),
  rawText: text('raw_text').notNull(),
  meanConfidence: real('mean_confidence'),
  blocksJson: text('blocks_json'),
  createdAt: integer('created_at').notNull(),
});

export const correction = sqliteTable('correction', {
  id: text('id').primaryKey(),
  entryId: text('entry_id').notNull(),
  provider: text('provider').notNull(),
  model: text('model'),
  correctedText: text('corrected_text').notNull(),
  overallNote: text('overall_note'),
  createdAt: integer('created_at').notNull(),
});

/** Turkish-specific error categories. Drives both the UI and prompt scheduling. */
export const CORRECTION_CATEGORIES = [
  'vowel_harmony',
  'consonant_mutation',
  'case_suffix',
  'possessive',
  'tense_aspect',
  'word_order',
  'postposition',
  'agglutination_order',
  'vocab_choice',
  'naturalness',
  'spelling',
] as const;

export type CorrectionCategory = (typeof CORRECTION_CATEGORIES)[number];

export const correctionItem = sqliteTable('correction_item', {
  id: text('id').primaryKey(),
  correctionId: text('correction_id').notNull(),
  spanStart: integer('span_start').notNull(),
  spanEnd: integer('span_end').notNull(),
  original: text('original').notNull(),
  replacement: text('replacement').notNull(),
  category: text('category', { enum: CORRECTION_CATEGORIES }).notNull(),
  severity: text('severity', { enum: ['error', 'awkward', 'style'] })
    .notNull()
    .default('error'),
  explanation: text('explanation'),
  /** null = undecided, false = rejected, true = accepted */
  accepted: integer('accepted', { mode: 'boolean' }),
});

export const vocabItem = sqliteTable(
  'vocab_item',
  {
    id: text('id').primaryKey(),
    lemma: text('lemma').notNull(),
    surfaceForm: text('surface_form'),
    gloss: text('gloss'),
    firstSeenEntryId: text('first_seen_entry_id'),
    source: text('source', { enum: ['correction', 'article', 'manual', 'lesson'] })
      .notNull()
      .default('manual'),
    timesSeen: integer('times_seen').notNull().default(0),
    timesWrong: integer('times_wrong').notNull().default(0),
    nextReviewAt: integer('next_review_at'),
    /** When the word joined the Kelime list. Null on rows saved before this existed. */
    createdAt: integer('created_at'),
  },
  (t) => [uniqueIndex('vocab_item_lemma_idx').on(t.lemma)],
);

export const interest = sqliteTable('interest', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  weight: real('weight').notNull().default(1),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  topicId: text('topic_id'),
  /** Turkish phrase used to find Turkish articles. The label may be English. */
  queryTr: text('query_tr'),
});

export const source = sqliteTable('source', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  feedUrl: text('feed_url').notNull(),
  siteUrl: text('site_url'),
  addedBy: text('added_by', { enum: ['user', 'agent'] })
    .notNull()
    .default('user'),
  qualityScore: real('quality_score'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  lastFetchedAt: integer('last_fetched_at'),
});

export const article = sqliteTable('article', {
  id: text('id').primaryKey(),
  sourceId: text('source_id'),
  url: text('url').notNull(),
  title: text('title').notNull(),
  author: text('author'),
  publishedAt: integer('published_at'),
  fetchedAt: integer('fetched_at').notNull(),
  rawText: text('raw_text'),
  /** The publication's own standfirst, shown under the title in the feed. */
  summary: text('summary'),
  lang: text('lang'),
  relevanceScore: real('relevance_score'),
  curatorNote: text('curator_note'),
  readState: text('read_state', {
    enum: ['new', 'saved', 'read', 'dismissed', 'uninterested'],
  })
    .notNull()
    .default('new'),
  topic: text('topic'),
  difficulty: text('difficulty'),
  /** User tapped Beğen. Independent of readState; trains the topic weight. */
  liked: integer('liked', { mode: 'boolean' }).notNull().default(false),
  /** Shown at the top of the next unfiltered Okuma list, then cleared. */
  lead: integer('lead', { mode: 'boolean' }).notNull().default(false),
  /**
   * Shared by every article a single fetch actually inserted.
   * Null on the seeded corpus and on rows rewritten in place.
   */
  batchId: integer('batch_id'),
  /**
   * Bookmark. Independent of read_state, so marking an article read
   * does not take it out of Kaydedilenler.
   */
  saved: integer('saved', { mode: 'boolean' }).notNull().default(false),
});

export const excerpt = sqliteTable('excerpt', {
  id: text('id').primaryKey(),
  articleId: text('article_id').notNull(),
  text: text('text').notNull(),
  difficulty: text('difficulty'),
  glossJson: text('gloss_json'),
});

export const prompt = sqliteTable('prompt', {
  id: text('id').primaryKey(),
  textTr: text('text_tr').notNull(),
  textNative: text('text_native'),
  /** ISO date, YYYY-MM-DD, in the user's local timezone */
  scheduledFor: text('scheduled_for').notNull(),
  rationale: text('rationale'),
  origin: text('origin', { enum: ['agent-local', 'agent-remote', 'user'] })
    .notNull()
    .default('agent-local'),
  usedEntryId: text('used_entry_id'),
  /** Swiped away. Kept so later questions can avoid the same shape. */
  disliked: integer('disliked', { mode: 'boolean' }).notNull().default(false),
});

export const agentRun = sqliteTable('agent_run', {
  id: text('id').primaryKey(),
  agent: text('agent').notNull(),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
  status: text('status', { enum: ['ok', 'error', 'skipped'] })
    .notNull()
    .default('ok'),
  itemsIn: integer('items_in').notNull().default(0),
  itemsOut: integer('items_out').notNull().default(0),
  tokensUsed: integer('tokens_used').notNull().default(0),
  costCents: real('cost_cents').notNull().default(0),
  errorText: text('error_text'),
});

export const modelAsset = sqliteTable('model_asset', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  role: text('role', { enum: ['ocr', 'ocr-mmproj', 'corrector'] }).notNull(),
  quant: text('quant'),
  bytes: integer('bytes').notNull().default(0),
  sha256: text('sha256'),
  localUri: text('local_uri'),
  state: text('state', { enum: ['absent', 'downloading', 'ready', 'error'] })
    .notNull()
    .default('absent'),
  downloadedAt: integer('downloaded_at'),
});

export const setting = sqliteTable('setting', {
  key: text('key').primaryKey(),
  value: text('value'),
});

/**
 * A link the user shared in. The page itself is never shown.
 * Done rows, newest first and capped at five, are the memory for Okuma
 * and for the Gemini pass that fetches similar Turkish articles.
 */
export const shareSignal = sqliteTable(
  'share_signal',
  {
    id: text('id').primaryKey(),
    url: text('url').notNull(),
    status: text('status', { enum: ['pending', 'done', 'error'] })
      .notNull()
      .default('pending'),
    errorText: text('error_text'),
    createdAt: integer('created_at').notNull(),
    title: text('title'),
    /** A few hundred characters of the page, kept for the Gemini prompt. */
    excerpt: text('excerpt'),
    /** Turkish search phrase. Older than the latest five no longer lift the feed. */
    queryTr: text('query_tr'),
    topicId: text('topic_id'),
    /** Set once the mapped topic's weight has been raised for this URL. */
    weightRaised: integer('weight_raised', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [uniqueIndex('share_signal_url_idx').on(t.url)],
);

/**
 * One prepared vocabulary lesson and the learner's progress on it.
 * correction_status is the offline queue: pending rows are retried, and a
 * completed row is never submitted again.
 */
export const vocabLesson = sqliteTable(
  'vocab_lesson',
  {
    id: text('id').primaryKey(),
    word: text('word').notNull(),
    lemma: text('lemma').notNull(),
    partOfSpeech: text('part_of_speech').notNull(),
    englishMeaning: text('english_meaning').notNull(),
    bilingualExplanation: text('bilingual_explanation').notNull(),
    pronunciation: text('pronunciation'),
    exampleTurkish: text('example_turkish').notNull(),
    exampleEnglish: text('example_english').notNull(),
    challengePrompt: text('challenge_prompt').notNull(),
    referenceAnswer: text('reference_answer').notNull(),
    correctionGuidance: text('correction_guidance'),
    createdAt: integer('created_at').notNull(),
    batchDate: text('batch_date').notNull(),
    position: integer('position').notNull().default(0),
    status: text('status', {
      enum: ['new', 'in_progress', 'answered', 'skipped', 'mastered'],
    })
      .notNull()
      .default('new'),
    userAnswer: text('user_answer'),
    submittedAt: integer('submitted_at'),
    correctionStatus: text('correction_status', {
      enum: ['not_submitted', 'pending', 'processing', 'completed', 'failed'],
    })
      .notNull()
      .default('not_submitted'),
    correctionJson: text('correction_json'),
    lastReviewedAt: integer('last_reviewed_at'),
    retryCount: integer('retry_count').notNull().default(0),
    lastAttemptAt: integer('last_attempt_at'),
  },
  (t) => [
    index('vocab_lesson_batch_idx').on(t.batchDate, t.position),
    uniqueIndex('vocab_lesson_lemma_idx').on(t.lemma),
    index('vocab_lesson_queue_idx').on(t.correctionStatus, t.submittedAt),
  ],
);

/** One skimmed paragraph. `live` means the model reply could not be stored. */
export const pretranslation = sqliteTable('pretranslation', {
  hash: text('hash').primaryKey(),
  paragraph: text('paragraph').notNull(),
  status: text('status', { enum: ['ready', 'live'] }).notNull(),
  createdAt: integer('created_at').notNull(),
});

export const pretranslationSentence = sqliteTable(
  'pretranslation_sentence',
  {
    id: text('id').primaryKey(),
    paragraphHash: text('paragraph_hash').notNull(),
    sentenceId: text('sentence_id').notNull(),
    text: text('text').notNull(),
    translation: text('translation'),
  },
  (t) => [
    index('pretranslation_sentence_text_idx').on(t.text),
    uniqueIndex('pretranslation_sentence_key_idx').on(t.paragraphHash, t.sentenceId),
  ],
);

export const pretranslationWord = sqliteTable(
  'pretranslation_word',
  {
    id: text('id').primaryKey(),
    sentenceId: text('sentence_id').notNull(),
    position: integer('position').notNull(),
    surface: text('surface').notNull(),
    lemma: text('lemma').notNull(),
    meaning: text('meaning').notNull(),
  },
  (t) => [index('pretranslation_word_sentence_idx').on(t.sentenceId, t.position)],
);

export const phraseTranslation = sqliteTable('phrase_translation', {
  hash: text('hash').primaryKey(),
  phrase: text('phrase').notNull(),
  translation: text('translation').notNull(),
  createdAt: integer('created_at').notNull(),
});

/** Deathmode prompt. Not an article. */
export const deathItem = sqliteTable(
  'death_item',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['sentence', 'paragraph'] }).notNull(),
    english: text('english').notNull(),
    turkish: text('turkish'),
    sourceWord: text('source_word'),
    sourceUrl: text('source_url'),
    source: text('source', { enum: ['reverso', 'tatoeba', 'generated'] }).notNull(),
    fetchedAt: integer('fetched_at').notNull(),
  },
  (t) => [
    uniqueIndex('death_item_english_idx').on(t.kind, t.english),
    index('death_item_kind_idx').on(t.kind, t.fetchedAt),
  ],
);

/** English words that already produced a stored Reverso sentence. */
export const usedWord = sqliteTable('used_words', {
  word: text('word').primaryKey(),
  usedAt: integer('used_at').notNull(),
});

export const deathSeen = sqliteTable('death_seen', {
  itemId: text('item_id').primaryKey(),
  seenAt: integer('seen_at').notNull(),
  /** 1 after the session that showed this item reaches game over. */
  spent: integer('spent').notNull().default(0),
});

export const deathRun = sqliteTable('death_run', {
  id: text('id').primaryKey(),
  mistakes: integer('mistakes').notNull(),
  cleared: integer('cleared').notNull(),
  bestCleared: integer('best_cleared').notNull(),
  phase: text('phase', { enum: ['lobby', 'prompt', 'graded', 'over'] }).notNull(),
  kind: text('kind', { enum: ['sentence', 'paragraph'] }).notNull(),
  itemId: text('item_id'),
  answer: text('answer'),
  gradeJson: text('grade_json'),
  lastItemId: text('last_item_id'),
  preparing: integer('preparing').notNull().default(0),
});

/** One Prepare click's progress, per mode. Survives leaving the tab. */
export const deathPrep = sqliteTable('death_prep', {
  kind: text('kind', { enum: ['sentence', 'paragraph'] }).primaryKey(),
  added: integer('added').notNull().default(0),
  running: integer('running').notNull().default(0),
  error: text('error'),
  complete: integer('complete').notNull().default(0),
});

/** Guess the Word. Nouns only. Languages live in named columns, not column order. */
export const gameWords = sqliteTable(
  'game_words',
  {
    id: text('id').primaryKey(),
    english: text('english').notNull(),
    turkishPrimary: text('turkish_primary').notNull(),
    turkishAlternates: text('turkish_alternates').notNull().default('[]'),
    pos: text('pos').notNull().default('noun'),
    source: text('source', { enum: ['seed', 'llm'] }).notNull().default('seed'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('game_words_english_idx').on(t.english),
    uniqueIndex('game_words_turkish_idx').on(t.turkishPrimary),
  ],
);

export const gameRun = sqliteTable('game_run', {
  id: text('id').primaryKey(),
  startedAt: integer('started_at').notNull(),
});

/** A word shown during a run. Used to keep a word out of the next 4 runs. */
export const gameWordRun = sqliteTable(
  'game_word_run',
  {
    wordId: text('word_id').notNull(),
    runId: text('run_id').notNull(),
  },
  (t) => [
    uniqueIndex('game_word_run_pk').on(t.wordId, t.runId),
    index('game_word_run_run_idx').on(t.runId),
  ],
);

export type Entry = typeof entry.$inferSelect;
export type NewEntry = typeof entry.$inferInsert;
export type Prompt = typeof prompt.$inferSelect;
export type CorrectionItem = typeof correctionItem.$inferSelect;

export const nowMs = () => sql`(unixepoch() * 1000)`;
