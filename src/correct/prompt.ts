import type { LlmMessage } from '../llm/types';
import { CATEGORY_INFO, CORRECTION_CATEGORIES } from './taxonomy';

export interface CorrectionOptions {
  /** Rough CEFR level; tunes how much style nitpicking is appropriate. */
  level?: string;
}

/**
 * Instructions are in English on purpose: instruction-following is markedly more
 * reliable in English even for Turkish-tuned models, and it keeps the model from
 * drifting into conversational Turkish instead of emitting JSON.
 */
function systemPrompt(level: string): string {
  return `You correct a Turkish learner's journal (CEFR ${level}). Be brief. Return ONLY this JSON, nothing else:

{"overall_note":"one short encouraging sentence in simple English","items":[{"original":"exact wrong span copied from the entry","replacement":"the fix","category":"one category","severity":"error","explanation":"one short sentence"}]}

Categories: ${CORRECTION_CATEGORIES.join(', ')}.
Severity is error, awkward, or style.

Rules:
- Do not rewrite the entry and do not repeat it. The app applies your items itself.
- "original" is the learner's wrong text, copied character-for-character, usually one word.
- At most 6 items. Real mistakes only. No style nits at this level.
- If nothing is wrong, return an empty items array.
- Example: {"original":"kitapı","replacement":"kitabı","category":"consonant_mutation","severity":"error","explanation":"Final -p softens to -b before a vowel suffix."}`;
}

export const CORRECTION_JSON_SCHEMA = {
  name: 'turkish_correction',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['overall_note', 'items'],
    properties: {
      overall_note: { type: 'string' },
      items: {
        type: 'array',
        maxItems: 6,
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

/**
 * What the on-phone model is asked for: the sentence, written properly.
 *
 * Small models are poor at reporting their own findings but decent at
 * rewriting, so the app asks for a rewrite and works out the corrections by
 * comparing it with the original. One sentence at a time, because a short span
 * leaves nowhere for the model to skip past the mistake.
 */
export function buildRewriteMessages(sentence: string): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `You rewrite one Turkish sentence so it is correct and natural.

Fix spelling, suffixes, case, tense, word order, and any word that a Turkish speaker would not use in this context.
Keep the writer's meaning, tense and person. Do not add new information, opinions or detail.
Keep it the same length where you can. If the sentence is already correct, repeat it unchanged.
Reply with the corrected Turkish sentence only. No quotes, no explanation, no English.`,
    },
    { role: 'user', content: sentence },
  ];
}

/**
 * The deep pass runs on a model large enough to judge meaning, so it is asked
 * for the things the on-phone model cannot see: whether each word is the one a
 * Turkish speaker would use here, not merely whether it is spelled and
 * inflected correctly. The "nothing is wrong" escape from the quick prompt is
 * deliberately absent — a silent pass is the failure mode we are fixing.
 */
function deepSystemPrompt(level: string): string {
  const categories = CORRECTION_CATEGORIES.map(
    (key) => `- ${key}: ${CATEGORY_INFO[key].guidance}`,
  ).join('\n');

  return `You are an experienced Turkish teacher reviewing a learner's journal entry (CEFR ${level}). The learner wants a thorough review, not a spell check.

Report every genuine problem you find, in this order of importance:
1. Meaning: a word that is grammatical but wrong for this context, a collocation Turkish does not use, a borrowed English sense that does not carry over.
2. Grammar: case, possessive, tense, suffix order, vowel harmony, consonant mutation.
3. Naturalness: understandable but not how a Turkish speaker would say it.
4. Spelling, including dropped ı/ş/ğ/ç/ö/ü.

Categories:
${categories}

Severity: "error" when it is wrong, "awkward" when it is understandable but off, "style" for preference.

Rules:
- "original" must be copied from the entry character-for-character. The app locates it by exact search, so an approximation is discarded.
- Quote the shortest span that contains the problem — a word, or a few words for word order and collocations.
- "explanation" is one short sentence in simple English saying why, so the learner learns the rule rather than just the fix.
- For a word-choice item, say what the learner's word actually means in Turkish and what the right word conveys.
- Spans must not overlap. At most 12 items, the most important first.
- Do not rewrite the entry; the app applies items itself.

Return only JSON: {"overall_note":"one encouraging sentence in simple English naming the learner's main pattern to work on","items":[{"original":"","replacement":"","category":"","severity":"","explanation":""}]}`;
}

export const DEEP_CORRECTION_JSON_SCHEMA = {
  name: 'turkish_deep_correction',
  schema: {
    ...CORRECTION_JSON_SCHEMA.schema,
    properties: {
      ...CORRECTION_JSON_SCHEMA.schema.properties,
      items: { ...CORRECTION_JSON_SCHEMA.schema.properties.items, maxItems: 12 },
    },
  },
} as const;

export function buildDeepCorrectionMessages(
  text: string,
  options: CorrectionOptions = {},
): LlmMessage[] {
  return [
    { role: 'system', content: deepSystemPrompt(options.level ?? 'B1') },
    { role: 'user', content: text },
  ];
}
