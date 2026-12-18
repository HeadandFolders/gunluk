import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseReversoPairs, parseWordList } from './reverso';
import { readSearchReply } from './search-reply';

const sentence = 'The committee postponed the decision until the evidence had been reviewed.';
const turkish = 'Komite kararı kanıtlar incelenene kadar erteledi.';
const url = 'https://context.reverso.net/translation/english-turkish/postpone';

function pair(english: string, source = url) {
  return { english_sentence: english, turkish_sentence: turkish, source_url: source };
}

test('a word list is kept only when it has the requested distinct new words', () => {
  const raw = '["obsolete","meticulous","undermine","coherent","scrutiny"]';
  assert.deepEqual(parseWordList(raw, 5, []), ['obsolete', 'meticulous', 'undermine', 'coherent', 'scrutiny']);
  assert.equal(parseWordList(raw, 5, ['scrutiny']), null);
  assert.equal(parseWordList('["obsolete","obsolete","meticulous","coherent","scrutiny"]', 5, []), null);
  assert.equal(parseWordList('["ice cream","meticulous","undermine","coherent","scrutiny"]', 5, []), null);
  assert.equal(parseWordList('["obsolete","meticulous","undermine","coherent"]', 5, []), null);
});

test('a pair is kept only when the sentence is in the citation excerpt', () => {
  const raw = JSON.stringify({
    word: 'postpone',
    pairs: [pair(sentence), pair('This sentence was not in the search results at all today.')],
  });
  const citations = [{ url, title: 'postpone - Reverso', content: `Before. ${sentence} After.` }];
  const pairs = parseReversoPairs('postpone', raw, citations);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0]?.english, sentence);
  assert.equal(pairs[0]?.word, 'postpone');
});

test('title-only citations, the wrong host, and the wrong length are discarded', () => {
  const citations = [{ url, title: sentence, content: '' }];
  assert.equal(parseReversoPairs('postpone', JSON.stringify({ pairs: [pair(sentence)] }), citations).length, 0);

  const excerpt = [{ url, title: 'postpone', content: sentence }];
  const short = 'The committee postponed the decision.';
  const long = Array.from({ length: 26 }, () => 'word').join(' ');
  assert.equal(parseReversoPairs('postpone', JSON.stringify({ pairs: [pair(short)] }), [{ ...excerpt[0], content: short }]).length, 0);
  assert.equal(parseReversoPairs('postpone', JSON.stringify({ pairs: [pair(long)] }), [{ ...excerpt[0], content: long }]).length, 0);
  assert.equal(
    parseReversoPairs('postpone', JSON.stringify({ pairs: [pair(sentence, 'https://example.com/postpone')] }), excerpt).length,
    0,
  );
});

test('a Mistral web search keeps a sentence only when the snippet contains it', () => {
  const english = 'She was reluctant to accept the offer until she had read every line.';
  const invented = 'She was reluctant to leave before the meeting had finally ended today.';
  const payload = {
    outputs: [
      {
        type: 'tool.execution',
        name: 'web_search',
        content: JSON.stringify({
          raw_search_results: [
            {
              title: 'reluctant',
              url: 'https://context.reverso.net/translation/english-turkish/reluctant',
              snippets: [english],
            },
          ],
        }),
      },
      {
        type: 'message.output',
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              word: 'reluctant',
              pairs: [
                pair(english, 'https://context.reverso.net/translation/english-turkish/reluctant'),
                pair(invented, 'https://context.reverso.net/translation/english-turkish/reluctant'),
              ],
            }),
          },
        ],
      },
    ],
  };
  const reply = readSearchReply(payload);
  const pairs = parseReversoPairs('reluctant', reply.text, reply.citations);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0]?.english, english);
});

test('at most six pairs are returned', () => {
  const sentences = [
    'The committee postponed the decision until the evidence had been reviewed.',
    'She will postpone the meeting until everyone has read the brief.',
    'They decided to postpone the launch until the tests were finished.',
    'We should postpone the trip until the weather becomes more stable.',
    'He had to postpone his appointment until the next available morning.',
    'The school will postpone the exam until the building is reopened.',
    'I cannot postpone this payment until the invoice has been corrected.',
  ];
  const citations = sentences.map((line) => ({ url, title: 'postpone', content: line }));
  const pairs = parseReversoPairs('postpone', JSON.stringify({ pairs: sentences.map((line) => pair(line)) }), citations);
  assert.equal(pairs.length, 6);
});
