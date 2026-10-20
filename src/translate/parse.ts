export interface GlossWord {
  surface: string;
  lemma: string;
  meaning: string;
}

export interface GlossSentence {
  id: string;
  translation: string;
  words: GlossWord[];
}

/** Pull a JSON payload out of a model reply and keep only well-shaped sentences. */
export function parseTranslation(raw: string): GlossSentence[] | null {
  const stripped = stripFences(raw).trim();
  const start = stripped.search(/[[{]/);
  if (start < 0) return null;
  const parsed = parseLoose(stripped.slice(start));
  if (parsed == null) return null;

  const list = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.sentences)
      ? parsed.sentences
      : null;
  if (!list?.length) return null;

  const sentences: GlossSentence[] = [];
  for (const item of list) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' || typeof item.id === 'number' ? String(item.id) : '';
    const translation = typeof item.translation === 'string' ? item.translation.trim() : '';
    if (!id || !translation || !Array.isArray(item.words)) continue;
    const words: GlossWord[] = [];
    for (const word of item.words) {
      if (!isRecord(word)) continue;
      const surface = typeof word.surface === 'string' ? word.surface.trim() : '';
      const lemma = typeof word.lemma === 'string' ? word.lemma.trim() : '';
      const meaning = typeof word.meaning === 'string' ? word.meaning.trim() : '';
      if (!surface || !lemma || !meaning) continue;
      words.push({ surface, lemma, meaning });
    }
    sentences.push({ id, translation, words });
  }
  return sentences.length ? sentences : null;
}

function stripFences(raw: string): string {
  return raw.replace(/```(?:json)?/gi, '').replace(/```/g, '');
}

function parseLoose(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
    if (end <= 0) return null;
    try {
      return JSON.parse(text.slice(0, end + 1));
    } catch {
      return null;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
