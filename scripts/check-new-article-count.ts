/**
 * Reproduces the false "992 yeni yazı eklendi" notice.
 *
 * The old counter told the user how many rows were inserted. Okuma then hid
 * every one of them (English, no paragraph, or outside the list), so the app
 * showed nothing. The notice now uses the rows Okuma actually returns, and a
 * second run replaces the same notification id instead of stacking.
 *
 * Run: npx tsx scripts/check-new-article-count.ts
 */
import {
  NEW_ARTICLES_ID,
  createFetchGate,
  fetchLockHeld,
  formatFeedTally,
  reconcileNewArticles,
  type InsertedArticle,
} from '../src/agents/new-articles';

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

const inserted: InsertedArticle[] = Array.from({ length: 992 }, (_, i) => ({
  id: `row-${i}`,
  url: `https://feeds.example/posts/${i}`,
  skimmed: true,
}));

// What the phone used to announce: the insert count.
const oldNotice = inserted.length;
const hidden = reconcileNewArticles({
  fetched: 1200,
  duplicates: 80,
  droppedBySkim: 128,
  inserted,
  shownIds: [],
});

assert(oldNotice === 992, 'the fixture is the reported 992');
assert(hidden.tally.inserted === 992, 'the rows were stored');
assert(hidden.tally.visible === 0, 'Okuma showed none of them');
assert(hidden.tally.notified === hidden.tally.visible, 'notified must equal Okuma');
assert(hidden.notice === null, 'a zero count must not notify');
assert(hidden.tally.notified !== oldNotice, 'the old number must not be sent');

const onScreen = ['row-1', 'row-2', 'row-4'];
const shown = reconcileNewArticles({
  fetched: 1200,
  duplicates: 80,
  droppedBySkim: 128,
  inserted,
  shownIds: onScreen,
});
assert(shown.tally.notified === 3, 'only the rows present in Okuma are announced');
assert(shown.tally.notified === shown.tally.visible, 'assertion: notified === Okuma');
assert(shown.notice?.id === NEW_ARTICLES_ID, 'fixed notification id');
assert(shown.notice?.title === 'Yeni yazılar hazır', 'title');
assert(shown.notice?.body === '3 yeni yazı eklendi.', 'body');

const noParagraph = reconcileNewArticles({
  fetched: 4,
  duplicates: 0,
  droppedBySkim: 2,
  inserted: [
    { id: 'kept', url: 'https://feeds.example/kept', skimmed: true },
    { id: 'thin', url: 'https://feeds.example/thin', skimmed: false },
  ],
  shownIds: ['kept', 'thin'],
});
assert(noParagraph.tally.notified === 1, 'a row with no readable paragraph is not announced');
assert(noParagraph.notice?.body === '1 yeni yazı eklendi.', 'body matches the one readable row');

const repeated = reconcileNewArticles({
  fetched: 2,
  duplicates: 1,
  droppedBySkim: 0,
  inserted: [
    { id: 'a', url: 'https://feeds.example/same', skimmed: true },
    { id: 'b', url: 'https://feeds.example/same', skimmed: true },
  ],
  shownIds: ['a', 'b'],
});
assert(repeated.tally.inserted === 1, 'duplicate URLs count once');
assert(repeated.tally.notified === 1, 'the duplicate is not announced twice');

async function main(): Promise<void> {
  const gate = createFetchGate();
  let runs = 0;
  const first = gate.join(async () => {
    runs += 1;
    return shown.notice;
  });
  const second = gate.join(async () => {
    runs += 1;
    return hidden.notice;
  });
  const [a, b] = await Promise.all([first, second]);
  assert(runs === 1, 'a second fetch must join the one already running');
  assert(a === b && a?.id === NEW_ARTICLES_ID, 'both callers share one notice');
  assert(fetchLockHeld(String(Date.now()), Date.now()), 'a fresh lock is held');
  assert(!fetchLockHeld('0', Date.now()), 'a released lock is free');

  console.log(`old notice would have said: ${oldNotice} yeni yazı eklendi.`);
  console.log(`fixed: ${formatFeedTally(hidden.tally)} notice=${hidden.notice === null ? 'none' : hidden.notice.body}`);
  console.log(`shown: ${formatFeedTally(shown.tally)} notice=${shown.notice?.body}`);
  console.log('992-vs-0 fixed');
}

void main();
