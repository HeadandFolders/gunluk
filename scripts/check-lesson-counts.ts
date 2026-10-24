/* The Bugün caption must match the lesson rows. Run: npx tsx scripts/check-lesson-counts.ts */
import { DatabaseSync } from 'node:sqlite';

import { lessonCountLabel, OPEN_LESSON_STATUSES } from '../src/vocab/lesson-counts';

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}`, detail ?? '');
  }
}

const openList = OPEN_LESSON_STATUSES.map((status) => `'${status}'`).join(', ');

function counts(db: DatabaseSync): { remaining: number; stored: number } {
  const stored = Number(db.prepare('SELECT COUNT(*) AS n FROM vocab_lesson').get().n);
  const remaining = Number(
    db.prepare(`SELECT COUNT(*) AS n FROM vocab_lesson WHERE status IN (${openList})`).get().n,
  );
  return { remaining, stored };
}

function shownNumbers(label: string | null): { remaining: number; stored: number } | null {
  if (!label) return null;
  const done = label.match(/^Bugün bitti · (\d+) kayıtlı$/);
  if (done) return { remaining: 0, stored: Number(done[1]) };
  const open = label.match(/^(\d+) kaldı · (\d+) kayıtlı$/);
  if (!open) return null;
  return { remaining: Number(open[1]), stored: Number(open[2]) };
}

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE vocab_lesson (id TEXT PRIMARY KEY, status TEXT NOT NULL)');
const insert = db.prepare('INSERT INTO vocab_lesson (id, status) VALUES (?, ?)');
const rows: [string, string][] = [
  ['1', 'new'],
  ['2', 'new'],
  ['3', 'in_progress'],
  ['4', 'answered'],
  ['5', 'mastered'],
  ['6', 'skipped'],
  ['7', 'answered'],
];
for (const row of rows) insert.run(row[0], row[1]);

{
  const actual = counts(db);
  const label = lessonCountLabel(actual.remaining, actual.stored);
  const shown = shownNumbers(label);
  check('label uses the open-row count', shown?.remaining === actual.remaining, { label, actual });
  check('label uses the stored-row count', shown?.stored === actual.stored, { label, actual });
  check('skipped and finished rows stay out of kalan', actual.remaining === 3 && actual.stored === 7, actual);
}

db.prepare(`UPDATE vocab_lesson SET status = 'answered' WHERE id = '1'`).run();
{
  const actual = counts(db);
  const label = lessonCountLabel(actual.remaining, actual.stored);
  const shown = shownNumbers(label);
  check('finishing a lesson lowers kalan', shown?.remaining === actual.remaining && actual.remaining === 2, {
    label,
    actual,
  });
  check('finishing a lesson keeps kayıtlı', shown?.stored === actual.stored && actual.stored === 7, { label, actual });
}

insert.run('8', 'new');
{
  const actual = counts(db);
  const label = lessonCountLabel(actual.remaining, actual.stored);
  const shown = shownNumbers(label);
  check('a new stored lesson raises both numbers', shown?.remaining === 3 && shown?.stored === 8, { label, actual });
  check('displayed kalan equals the database', shown?.remaining === actual.remaining, { label, actual });
  check('displayed kayıtlı equals the database', shown?.stored === actual.stored, { label, actual });
}

db.exec('DELETE FROM vocab_lesson');
check('empty library has no caption', lessonCountLabel(0, 0) === null);

console.log(failures === 0 ? '\nall passed' : `\n${failures} FAILED`);
if (failures > 0) process.exit(1);
