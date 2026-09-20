import type { LlmMessage } from '../llm/types';
import { CATEGORY_INFO, CORRECTION_CATEGORIES } from './taxonomy';

export interface CorrectionOptions {
  /** Rough CEFR level; tunes how much style nitpicking is appropriate. */
  level?: string;
}

const CATEGORY_LINES = CORRECTION_CATEGORIES.map(
  (c) => `- ${c}: ${CATEGORY_INFO[c].guidance}`,
).join('\n');

/**
 * Instructions are in English on purpose: instruction-following is markedly more
 * reliable in English even for Turkish-tuned models, and it keeps the model from
 * drifting into conversational Turkish instead of emitting JSON.
 */
function systemPrompt(level: string): string {
  return `You are a warm, encouraging Turkish teacher correcting a language learner's journal entry, in the style of a HelloTalk native-speaker correction.

The learner is roughly at CEFR level ${level}. Correct real mistakes. Do not rewrite their voice, do not "improve" sentences that are already correct and natural, and do not flag stylistic preferences as errors at this level.

Return ONLY a JSON object with this shape:

{
  "corrected_text": "the full entry, corrected, preserving the learner's voice and paragraph breaks",
  "overall_note": "one or two encouraging sentences in simple English: what they did well, and the single most useful thing to work on",
  "items": [
    {
      "original": "the exact text to replace, copied verbatim from the entry",
      "replacement": "what it should say",
      "category": "one of the categories below",
      "severity": "error | awkward | style",
      "explanation": "one short sentence in simple English explaining the rule"
    }
  ]
}

Categories:
${CATEGORY_LINES}

Critical rules:
1. "original" MUST be copied character-for-character from the learner's entry above — NOT from your own corrected_text. Copy the misspelled, incorrect form exactly as they wrote it. If you cannot quote it exactly, omit the item.
2. One mistake per item. If a sentence has three separate mistakes, return three items with three short quotes, never one long quote covering all of them.
3. Keep each "original" to the shortest span that still identifies the mistake — usually a single word or a two-word phrase. Only quote a whole clause when the clause genuinely must be restructured.
4. Never report an item where "original" and "replacement" are identical.
5. Every mistake you fixed in "corrected_text" should have a matching item. Do not silently fix something without explaining it.
6. If the entry has no mistakes, return an empty "items" array and say so warmly in "overall_note".
7. Keep each "explanation" to one short sentence.
8. Output the JSON object and nothing else. No prose before or after, no code fences.

Example of a correct item, for a learner who wrote "ben kitapı okudum":
{"original": "kitapı", "replacement": "kitabı", "category": "consonant_mutation", "severity": "error", "explanation": "Final -p softens to -b before a vowel suffix."}
Note that "original" is the learner's wrong spelling, not the fixed one.`;
}

export const CORRECTION_JSON_SCHEMA = {
  name: 'turkish_correction',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['corrected_text', 'overall_note', 'items'],
    properties: {
      corrected_text: { type: 'string' },
      overall_note: { type: 'string' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['original', 'replacement', 'category', 'severity', 'explanation'],
          properties: {
            original: { type: 'string' },
            replacement: { type: 'string' },
            category: { type: 'string', enum: [...CORRECTION_CATEGORIES] },
            severity: { type: 'string', enum: ['error', 'awkward', 'style'] },
            explanation: { type: 'string' },
          },
        },
      },
    },
  },
} as const;

export function buildCorrectionMessages(
  text: string,
  options: CorrectionOptions = {},
): LlmMessage[] {
  return [
    { role: 'system', content: systemPrompt(options.level ?? 'B1') },
    { role: 'user', content: text },
  ];
}
