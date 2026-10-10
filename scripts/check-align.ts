/* Throwaway sanity check for the pure correction logic. Run: npx tsx scripts/check-align.ts */
import { applyAccepted, locateItems, toSegments } from '../src/correct/align';
import { parseJsonLoose } from '../src/llm/http';

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}`, detail ?? '');
  }
}

console.log('locateItems');
{
  const text = 'Ben dün kitapı okudum.';
  const items = locateItems(text, [
    { original: 'kitapı', replacement: 'kitabı', category: 'consonant_mutation' },
  ]);
  check('finds a single span', items.length === 1 && items[0].spanStart === 8, items);
  check('span slices back to the original', text.slice(items[0].spanStart, items[0].spanEnd) === 'kitapı');
}
{
  const items = locateItems('Ben dün kitabı okudum.', [
    { original: 'bisiklet', replacement: 'bisikleti', category: 'case_suffix' },
  ]);
  check('drops hallucinated quotes not present in the text', items.length === 0, items);
}
{
  const text = 'ev ev';
  const items = locateItems(text, [
    { original: 'ev', replacement: 'eve', category: 'case_suffix' },
    { original: 'ev', replacement: 'evi', category: 'case_suffix' },
  ]);
  check('maps repeated words to successive occurrences', items.length === 2 && items[0].spanStart === 0 && items[1].spanStart === 3, items);
}
{
  const items = locateItems('kitapları okudum', [
    { original: 'kitapları', replacement: 'kitapları', category: 'spelling' },
  ]);
  check('drops no-op items', items.length === 0, items);
}
{
  const items = locateItems('kitapları okudum', [
    { original: 'kitapları', replacement: 'kitabı', category: 'not_a_real_category' },
  ]);
  check('drops unknown categories', items.length === 0, items);
}
{
  const items = locateItems('bir güzel gün', [
    { original: 'güzel gün', replacement: 'güzel bir gün', category: 'word_order' },
    { original: 'gün', replacement: 'günü', category: 'case_suffix' },
  ]);
  check('drops overlapping spans', items.length === 1, items);
}

console.log('toSegments / applyAccepted');
{
  const text = 'Ben dün kitapı okudum.';
  const items = locateItems(text, [
    { original: 'kitapı', replacement: 'kitabı', category: 'consonant_mutation' },
  ]);
  const segs = toSegments(text, items);
  const rebuilt = segs.map((s) => (s.kind === 'text' ? s.text : s.item.original)).join('');
  check('segments reconstruct the original text', rebuilt === text, rebuilt);

  const accepted = items.map((i) => ({ ...i, accepted: true }));
  check(
    'accepting applies the replacement',
    applyAccepted(text, accepted) === 'Ben dün kitabı okudum.',
    applyAccepted(text, accepted),
  );

  const rejected = items.map((i) => ({ ...i, accepted: false }));
  check('rejecting leaves the text alone', applyAccepted(text, rejected) === text);

  const undecided = items.map((i) => ({ ...i, accepted: null }));
  check('undecided leaves the text alone', applyAccepted(text, undecided) === text);
}

console.log('parseJsonLoose');
{
  check('plain json', parseJsonLoose<{ a: number }>('{"a":1}').a === 1);
  check('fenced json', parseJsonLoose<{ a: number }>('```json\n{"a":1}\n```').a === 1);
  check(
    'json wrapped in prose',
    parseJsonLoose<{ a: number }>('Tabii! İşte sonuç:\n{"a":1}\nUmarım yardımcı olur.').a === 1,
  );
  check(
    'braces inside strings do not confuse the scanner',
    parseJsonLoose<{ a: string }>('prefix {"a":"} not the end"} suffix').a === '} not the end',
  );
  let threw = false;
  try {
    parseJsonLoose('no json here');
  } catch {
    threw = true;
  }
  check('throws when there is no json', threw);

  const salvaged = parseJsonLoose<{
    overall_note: string;
    items: { original: string }[];
  }>(
    '{"overall_note":"Work on suffixes.","items":[{"original":"kitapı","replacement":"kitabı","category":"consonant_mutation","severity":"error","explanation":"Softening."},{"original":"gidiyorum","replacement":"gidiyorum","category":"word_choice","severity":"awkward","explanation":"Cut of',
  );
  check('repairs truncated deep-correction json', salvaged.items.length === 2);
  check('keeps overall_note when repairing', salvaged.overall_note.startsWith('Work on'));
}

console.log(failures === 0 ? '\nall passed' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
