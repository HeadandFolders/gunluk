import type { Db } from '../db/client';
import { getEntry } from '../db/repo/entries';
import { saveCorrection } from '../db/repo/corrections';
import { getSetting, SETTING_KEYS } from '../db/repo/settings';
import { parseJsonLoose } from '../llm/http';
import { resolveProvider } from '../llm';
import { LlmError } from '../llm/types';
import { locateItems, type RawItem } from './align';
import { buildCorrectionMessages, CORRECTION_JSON_SCHEMA } from './prompt';

interface RawCorrection {
  corrected_text?: unknown;
  overall_note?: unknown;
  items?: unknown;
}

export interface CorrectResult {
  correctionId: string;
  itemCount: number;
  /** Items the model produced but that did not appear verbatim in the entry. */
  droppedCount: number;
}

export async function correctEntry(
  db: Db,
  entryId: string,
  opts: { level?: string; signal?: AbortSignal } = {},
): Promise<CorrectResult> {
  const entry = await getEntry(db, entryId);
  if (!entry) throw new LlmError('Yazı bulunamadı.', 'config');

  const text = entry.bodyTr.trim();
  if (!text) throw new LlmError('Yazı boş.', 'config');

  const provider = await resolveProvider(db);
  const model = await getSetting(db, SETTING_KEYS.llmModel);

  const response = await provider.complete({
    messages: buildCorrectionMessages(text, { level: opts.level }),
    jsonSchema: CORRECTION_JSON_SCHEMA,
    temperature: 0.2,
    signal: opts.signal,
  });

  const parsed = parseJsonLoose<RawCorrection>(response.text);
  const rawItems: RawItem[] = Array.isArray(parsed.items) ? (parsed.items as RawItem[]) : [];
  const items = locateItems(text, rawItems);

  const correctionId = await saveCorrection(db, {
    entryId,
    provider: provider.id,
    model,
    correctedText:
      typeof parsed.corrected_text === 'string' && parsed.corrected_text.trim()
        ? parsed.corrected_text
        : text,
    overallNote: typeof parsed.overall_note === 'string' ? parsed.overall_note : null,
    items,
  });

  return {
    correctionId,
    itemCount: items.length,
    droppedCount: Math.max(0, rawItems.length - items.length),
  };
}
