import { setSuggestionQuery, suggestionsMissingTurkish, type Suggestion } from '../db/repo/suggestions';
import type { Db } from '../db/client';
import { resolveProvider } from '../llm';
import { LlmError } from '../llm/types';

/**
 * A short Turkish name for a topic that may have been typed or fetched in English.
 * Reading recommendations search with this phrase, so the feed stays Turkish.
 */
export async function turkishTopic(db: Db, raw: string): Promise<string> {
  const provider = await resolveProvider(db);
  const response = await provider.complete({
    messages: [
      {
        role: 'system',
        content:
          'Turn the subject into a short Turkish phrase for finding Turkish articles. Reply with only that phrase: 2 to 5 Turkish words. No English. No punctuation. No explanation.',
      },
      { role: 'user', content: raw.slice(0, 600) },
    ],
    temperature: 0,
    maxTokens: 24,
  });
  const phrase = cleanTopic(response.text);
  if (!phrase) throw new LlmError('Model konu döndürmedi.', 'parse');
  return phrase;
}

export async function fillSuggestionQuery(db: Db, suggestion: Suggestion): Promise<void> {
  if (suggestion.queryTr?.trim()) return;
  const phrase = await turkishTopic(db, suggestion.label);
  await setSuggestionQuery(db, suggestion.id, phrase);
}

/** Retry topics that were saved before the model could name them in Turkish. */
export async function fillMissingTopics(db: Db): Promise<void> {
  const missing = await suggestionsMissingTurkish(db);
  for (const suggestion of missing.slice(0, 4)) {
    try {
      await fillSuggestionQuery(db, suggestion);
    } catch {
      return;
    }
  }
}

function cleanTopic(raw: string): string {
  let text = raw.trim().split(/\r?\n/)[0] ?? '';
  text = text.replace(/^["'`“”]+|["'`“”]+$/g, '');
  text = text.replace(/[.!?;:]+$/g, '').replace(/\s+/g, ' ').trim();
  if (text.length > 80) text = text.slice(0, 80).replace(/\s+\S*$/, '').trim();
  return text;
}
