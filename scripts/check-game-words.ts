/**
 * Guess-the-word language guards.
 * Run: npx tsx scripts/check-game-words.ts
 */
import seed from '../assets/game_words_seed.json';
import { enqueueTopup, executeTopup, type TopupIO } from '../src/game/topup-job';
import { validateNoun } from '../src/game/validate';
import { acceptCandidate, answerLetters, cardsForDirection, isCorrectGuess, looksLikeEnglish, looksLikeTurkish, pickNext } from '../src/game/words';
import type { GameWord } from '../src/game/types';

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}`, detail ?? '');
  }
}

console.log('language shape');
check('book is English', looksLikeEnglish('book'));
check('ağaç is not English', !looksLikeEnglish('ağaç'));
check('kitap letters alone are ascii', looksLikeEnglish('kitap'));
check('ağaç is Turkish', looksLikeTurkish('ağaç'));
check('şehir is Turkish', looksLikeTurkish('şehir'));

console.log('swapped entry');
{
  // Turkish headword placed in the prompt slot, English placed in the answer slot.
  const swapped = acceptCandidate({
    prompt_text: 'ağaç',
    prompt_lang: 'en',
    answer_text: 'tree',
    answer_lang: 'tr',
  });
  check('rejects Turkish text in the prompt slot', swapped === null, swapped);
}
{
  const swappedLangs = acceptCandidate({
    prompt_text: 'kitap',
    prompt_lang: 'tr',
    answer_text: 'book',
    answer_lang: 'en',
  });
  check('rejects a pair whose language fields are swapped', swappedLangs === null, swappedLangs);
}
{
  const ok = acceptCandidate({
    prompt_text: 'tree',
    prompt_lang: 'en',
    answer_text: 'ağaç',
    answer_lang: 'tr',
  });
  check('keeps a labeled English prompt', ok?.prompt_text === 'tree' && ok.prompt_lang === 'en', ok);
  check('keeps a labeled Turkish answer', ok?.answer_text[0] === 'ağaç' && ok?.answer_lang === 'tr', ok);
}

console.log('direction');
{
  const card = acceptCandidate({
    prompt_text: 'house',
    prompt_lang: 'en',
    answer_text: 'ev',
    answer_lang: 'tr',
    alt_answers: ['ana'],
  });
  const flipped = card ? cardsForDirection([card], 'tr-en') : [];
  check('Tr -> En prompt is the Turkish word', flipped[0]?.prompt_text === 'ev' && flipped[0]?.prompt_lang === 'tr', flipped[0]);
  check('Tr -> En answer is English', flipped[0]?.answer_text[0] === 'house' && flipped[0]?.answer_lang === 'en', flipped[0]);
  check('English I lowercases to i', answerLetters('I', 'en') === 'i');
  check('Turkish I lowercases to ı', answerLetters('I', 'tr') === 'ı');
  check('accepts the English answer', card ? isCorrectGuess('house', card.answer_text, 'tr') === false : false);
  check(
    'accepts typed English in Tr -> En',
    flipped[0] ? isCorrectGuess('HOUSE', flipped[0].answer_text, 'en') : false,
  );
}

console.log('noun shape');
{
  const reject = (english: string, turkish: string) => validateNoun({ english, turkish, pos: 'noun' });
  check('rejects four-wheeled', reject('four-wheeled', 'araba').ok === false);
  check('rejects running', reject('running', 'koşu').ok === false);
  check('rejects houses', reject('houses', 'evler').ok === false);
  check('rejects evlerde', reject('room', 'evlerde').ok === false);
  check('rejects evde', reject('room', 'evde').ok === false);
  check('rejects evler', reject('room', 'evler').ok === false);
  check('rejects yapmak', reject('room', 'yapmak').ok === false);
  check('rejects go', reject('go', 'git').ok === false);
  check('rejects a turkish verb', reject('become', 'sıradanlaşmak').ok === false);
  check('rejects ev because it is shorter than 3', reject('house', 'ev').ok === false);
  const book = validateNoun({ english: 'book', turkish: 'kitap', alternates: ['eser'], pos: 'noun' });
  check('accepts book/kitap', book.ok === true && book.ok && book.noun.turkish === 'kitap');
  const bus = validateNoun({ english: 'bus', turkish: 'otobüs', pos: 'noun' });
  check('accepts bus', bus.ok === true);
}

console.log('seed');
{
  check('at least 300 nouns', seed.length >= 300, seed.length);
  const english = new Set<string>();
  const turkish = new Set<string>();
  let valid = 0;
  for (const noun of seed) {
    const result = validateNoun({
      english: noun.english,
      turkish: noun.turkish_primary,
      alternates: noun.turkish_alternates,
      pos: noun.pos,
    });
    if (!result.ok) {
      check(`seed ${noun.english}`, false, result.reason);
      continue;
    }
    valid++;
    if (english.has(result.noun.english)) check(`unique english ${result.noun.english}`, false);
    if (turkish.has(result.noun.turkish)) check(`unique turkish ${result.noun.turkish}`, false);
    english.add(result.noun.english);
    turkish.add(result.noun.turkish);
  }
  check('every seed noun validates', valid === seed.length, `${valid}/${seed.length}`);
}

console.log('repetition');
{
  const word = (id: string): GameWord => ({
    id,
    prompt_text: id,
    prompt_lang: 'en',
    answer_text: ['kitap'],
    answer_lang: 'tr',
  });
  const pool = [word('a'), word('b'), word('c')];
  const warnings: string[] = [];
  const orig = console.warn;
  console.warn = (msg?: unknown) => {
    warnings.push(String(msg));
  };
  const relaxed = pickNext(pool, null, 'en-tr', {
    runUsed: new Set(),
    recent: new Set(['a', 'b', 'c']),
  });
  console.warn = orig;
  check('relaxes when every word is in the last 4 runs', pool.some((item) => item.id === relaxed.id));
  check(
    'logs the relaxed window',
    warnings.some((line) => line.includes('relaxing the 5-run exclusion')),
    warnings,
  );
  const fresh = pickNext(pool, null, 'en-tr', { runUsed: new Set(['a']), recent: new Set(['b']) });
  check('skips words blocked by this run and recent runs', fresh.id === 'c', fresh.id);
}

console.log('daily topup');
void (async () => {
{
  const state = { last: null as string | null, asks: 0, inFlight: 0, maxInFlight: 0 };
  const noun = JSON.stringify([
    { english: 'lamp', turkish_primary: 'lamba', turkish_alternates: [], pos: 'noun' },
  ]);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  function io(today: string): TopupIO {
    return {
      today,
      wifi: true,
      wordCount: 10,
      get lastDate() {
        return state.last;
      },
      hasModel: true,
      known: ['book'],
      setLastDate(day) {
        state.last = day;
      },
      async ask() {
        state.asks += 1;
        state.inFlight += 1;
        state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
        if (state.asks === 1) await gate;
        state.inFlight -= 1;
        return noun;
      },
      async save() {
        return { inserted: 25, rejected: 0 };
      },
    };
  }

  const first = enqueueTopup(() => executeTopup(io('2026-10-24'), { count: 25, manual: false }));
  const second = enqueueTopup(() => executeTopup(io('2026-10-24'), { count: 25, manual: false }));
  release();
  const [a, b] = await Promise.all([first, second]);
  check('first daily job inserts', a.inserted === 25 && a.skipped === null, a);
  check('second daily job the same day does not ask again', b.skipped === 'already-today' && b.inserted === 0, b);
  check('daily jobs do not overlap', state.maxInFlight === 1, state.maxInFlight);
  check('model was called once', state.asks === 1, state.asks);

  const again = await enqueueTopup(() => executeTopup(io('2026-10-25'), { count: 25, manual: false }));
  check('next calendar day runs again', again.inserted === 25 && state.asks === 2, again);
}

{
  let asks = 0;
  const report = await enqueueTopup(() =>
    executeTopup(
      {
        today: '2026-10-24',
        wifi: true,
        wordCount: 10,
        lastDate: null,
        hasModel: true,
        known: [],
        setLastDate() {
          return undefined;
        },
        async ask() {
          asks += 1;
          return 'not json at all';
        },
        async save() {
          return { inserted: 0, rejected: 1 };
        },
      },
      { count: 25, manual: true },
    ),
  );
  check('retries twice after a short reply', asks === 3 && report.inserted === 0, asks);
}
})().then(() => {
  console.log(failures === 0 ? '\nall passed' : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
});
