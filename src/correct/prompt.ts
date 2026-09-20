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
1. "original" MUST be an exact, character-for-character substring of the learner's entry. Do not paraphrase it, do not fix its spelling, do not add or remove surrounding spaces. If you cannot quote it exactly, omit the item.
2. Keep each "original" as short as possible while still unambiguous — a word or short phrase, not a whole sentence, unless the whole sentence must be restructured.
3. Never report an item where "original" and "replacement" are identical.
4. If the entry has no mistakes, return an empty "items" array and say so warmly in "overall_note".
5. Output the JSON object and nothing else. No prose before or after, no code fences.`;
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
