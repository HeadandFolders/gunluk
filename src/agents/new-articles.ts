/**
 * Decides how many articles a fetch may tell the user about.
 *
 * The notification is not the number of RSS items, and not the number of rows
 * inserted. It is the number of those new rows that still have a readable
 * paragraph and that Okuma's own list returns. A repeat uses one id, so a
 * second pass replaces the shade notice instead of stacking another.
 */

export const NEW_ARTICLES_ID = 'gunluk-new-articles';
export const NEW_ARTICLES_TITLE = 'Yeni yazılar hazır';

/** How long a crashed fetch may keep the cross-process lock. */
export const FETCH_LOCK_MS = 45 * 60 * 1000;

export interface InsertedArticle {
  id: string;
  url: string;
  /** False when the skim kept no readable paragraph. */
  skimmed: boolean;
}

export interface FetchCounts {
  fetched: number;
  duplicates: number;
  droppedBySkim: number;
  inserted: InsertedArticle[];
  /** Ids `listArticles` returned — the rows Okuma will actually render. */
  shownIds: readonly string[];
}

export interface FeedTally {
  fetched: number;
  duplicates: number;
  droppedBySkim: number;
  inserted: number;
  visible: number;
  notified: number;
}

export interface NewArticlesNotice {
  id: string;
  title: string;
  body: string;
}

export interface FetchDecision {
  tally: FeedTally;
  notice: NewArticlesNotice | null;
}

/**
 * One in-process gate. A second caller joins the run that already started
 * instead of fetching again and posting the same notice.
 */
export function createFetchGate() {
  let running: Promise<unknown> | null = null;
  return {
    join<T>(run: () => Promise<T>): Promise<T> {
      if (running) return running as Promise<T>;
      const current = run();
      running = current;
      void current.finally(() => {
        if (running === current) running = null;
      });
      return current;
    },
  };
}

/** True while `heldSince` is a lock timestamp that has not expired. */
export function fetchLockHeld(heldSince: string | null, now: number): boolean {
  const started = Number(heldSince);
  return Number.isFinite(started) && started > 0 && now - started < FETCH_LOCK_MS;
}

/**
 * Inserted rows, deduped by URL, that the skim kept and that the Okuma query
 * returned. `notified` is that count, so it cannot describe a row the list hides.
 */
export function reconcileNewArticles(input: FetchCounts): FetchDecision {
  const byUrl = new Map<string, InsertedArticle>();
  for (const row of input.inserted) {
    if (!row.url || byUrl.has(row.url)) continue;
    byUrl.set(row.url, row);
  }
  const unique = [...byUrl.values()];
  const shown = new Set(input.shownIds);
  const visible = unique.filter((row) => row.skimmed && shown.has(row.id));
  const tally: FeedTally = {
    fetched: input.fetched,
    duplicates: input.duplicates,
    droppedBySkim: input.droppedBySkim,
    inserted: unique.length,
    visible: visible.length,
    notified: visible.length,
  };
  if (tally.notified !== tally.visible) {
    throw new Error(`notification count ${tally.notified} != Okuma new articles ${tally.visible}`);
  }
  return { tally, notice: newArticlesNotice(tally.notified) };
}

export function newArticlesNotice(count: number): NewArticlesNotice | null {
  if (count <= 0) return null;
  return {
    id: NEW_ARTICLES_ID,
    title: NEW_ARTICLES_TITLE,
    body: `${count} yeni yazı eklendi.`,
  };
}

export function formatFeedTally(tally: FeedTally): string {
  return `fetched=${tally.fetched} duplicates=${tally.duplicates} droppedBySkim=${tally.droppedBySkim} inserted=${tally.inserted} visible=${tally.visible} notified=${tally.notified}`;
}
