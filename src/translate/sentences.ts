export interface SentencePiece {
  id: string;
  text: string;
}

/** Sentence boundaries the pretranslator and the reader both use. */
export function splitSentences(paragraph: string): SentencePiece[] {
  return paragraph
    .split(/(?<=[.!?…])\s+/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0)
    .map((text, index) => ({ id: String(index + 1), text }));
}

export function sentenceKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
