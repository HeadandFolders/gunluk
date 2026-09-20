import { isCategory, isSeverity, type CorrectionCategory, type Severity } from './taxonomy';

export interface RawItem {
  original?: unknown;
  replacement?: unknown;
  category?: unknown;
  severity?: unknown;
  explanation?: unknown;
}

export interface LocatedItem {
  spanStart: number;
  spanEnd: number;
  original: string;
  replacement: string;
  category: CorrectionCategory;
  severity: Severity;
  explanation: string | null;
}

/**
 * Turns the model's list of quoted fragments into character spans in the entry.
 *
 * We ask the model to quote text rather than report offsets, because models are
 * unreliable at counting characters but good at copying. Anything it quotes that
 * does not actually appear in the entry is a hallucination and gets dropped —
 * important here, since a phantom correction would teach the learner a rule
 * about a mistake they never made.
 *
 * Matching walks forward through the text so repeated words map to the right
 * occurrence, and overlapping spans are discarded to keep rendering simple.
 */
export function locateItems(text: string, raw: RawItem[]): LocatedItem[] {
  const located: LocatedItem[] = [];
  let cursor = 0;

  for (const item of raw) {
    const original = typeof item.original === 'string' ? item.original : '';
    const replacement = typeof item.replacement === 'string' ? item.replacement : '';

    if (!original || original === replacement) continue;
    if (!isCategory(item.category)) continue;

    // Prefer the next occurrence after everything matched so far; fall back to
    // a global search in case the model reported items out of order.
    let index = text.indexOf(original, cursor);
    if (index === -1) index = text.indexOf(original);
    if (index === -1) continue;

    const spanStart = index;
    const spanEnd = index + original.length;

    if (located.some((prev) => spanStart < prev.spanEnd && spanEnd > prev.spanStart)) continue;

    located.push({
      spanStart,
      spanEnd,
      original,
      replacement,
      category: item.category,
      severity: isSeverity(item.severity) ? item.severity : 'error',
      explanation: typeof item.explanation === 'string' ? item.explanation : null,
    });

    cursor = spanEnd;
  }

  return located.sort((a, b) => a.spanStart - b.spanStart);
}

export type Segment<T extends LocatedItem = LocatedItem> =
  | { kind: 'text'; text: string }
  | { kind: 'change'; item: T };

/** Splits the entry into plain runs and correction spans for inline rendering. */
export function toSegments<T extends LocatedItem>(text: string, items: T[]): Segment<T>[] {
  const segments: Segment<T>[] = [];
  let at = 0;

  for (const item of items) {
    if (item.spanStart > at) {
      segments.push({ kind: 'text', text: text.slice(at, item.spanStart) });
    }
    segments.push({ kind: 'change', item });
    at = item.spanEnd;
  }

  if (at < text.length) segments.push({ kind: 'text', text: text.slice(at) });
  return segments;
}

/** Applies only the corrections the learner accepted. */
export function applyAccepted(
  text: string,
  items: (LocatedItem & { accepted: boolean | null })[],
): string {
  let out = '';
  let at = 0;

  for (const item of [...items].sort((a, b) => a.spanStart - b.spanStart)) {
    out += text.slice(at, item.spanStart);
    out += item.accepted ? item.replacement : text.slice(item.spanStart, item.spanEnd);
    at = item.spanEnd;
  }

  return out + text.slice(at);
}
