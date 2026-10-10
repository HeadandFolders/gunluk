import type { Db } from '../db/client';
import { isOnline } from '../agents/wifi';
import { recordAgentRun } from '../db/repo/agents';
import { budgetOpen, centsForTokens } from '../db/repo/budget';
import { getEntry } from '../db/repo/entries';
import { saveCorrection } from '../db/repo/corrections';
import { parseJsonLoose } from '../llm/http';
import { resolveProvider } from '../llm';
import { ensureLocalModel } from '../llm/runtime';
import { LlmError } from '../llm/types';
import { withDeepProvider, type DeepRoute } from '../llm/deep';
import { applyAll, correctLocally } from './local';
import { locateItems, type LocatedItem, type RawItem } from './align';
import { diffToItems, splitSentences } from './diff';
import {
  buildCorrectionMessages,
  buildDeepCorrectionMessages,
  buildRewriteMessages,
  CORRECTION_JSON_SCHEMA,
  DEEP_CORRECTION_JSON_SCHEMA,
} from './prompt';
import { CATEGORY_INFO } from './taxonomy';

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

export interface DeepCorrectResult extends CorrectResult {
  /** Which backend answered, so the screen can say where the review came from. */
  route: Exclude<DeepRoute, 'none'>;
  model: string;
}

/**
 * Reviews a journal entry with the saved API model when the phone is online.
 * Kumru rewrites it sentence by sentence only when the phone is offline.
 */
export async function correctEntry(
  db: Db,
  entryId: string,
  opts: { level?: string; signal?: AbortSignal } = {},
): Promise<CorrectResult> {
  const entry = await getEntry(db, entryId);
  if (!entry) throw new LlmError('Yazı bulunamadı.', 'config');

  const text = entry.bodyTr.trim();
  if (!text) throw new LlmError('Yazı boş.', 'config');

  if (await isOnline()) {
    const startedAt = Date.now();
    const allowCloud = await budgetOpen(db);
    const { value, route, model } = await withDeepProvider(
      db,
      (provider) =>
        provider.complete({
          messages: buildCorrectionMessages(text, { level: opts.level }),
          jsonSchema: CORRECTION_JSON_SCHEMA,
          maxTokens: 4096,
          signal: opts.signal,
        }),
      { allowCloud },
    );
    if (route === 'cloud') {
      await recordAgentRun(db, {
        agent: 'deep',
        startedAt,
        status: 'ok',
        tokensUsed: value.tokensUsed,
        costCents: centsForTokens(value.tokensUsed),
      });
    }
    return store(db, entryId, text, `journal-${route}`, model, value.text);
  }

  const provider = await resolveProvider(db);
  if (provider.requiresNetwork) {
    throw new LlmError('Düzeltme için bağlantı ya da telefondaki model gerekir.', 'network');
  }
  await ensureLocalModel();

  // Deterministic checks first: they cost nothing, cannot hallucinate, and
  // their spans take priority over anything the rewrite proposes for the same
  // words.
  const items = correctLocally(text);

  const sentences = splitSentences(text).slice(0, MAX_REWRITE_SENTENCES);
  let failures = 0;

  for (const sentence of sentences) {
    opts.signal?.throwIfAborted();
    try {
      const response = await provider.complete({
        messages: buildRewriteMessages(sentence.text),
        temperature: 0,
        maxTokens: Math.min(400, Math.ceil(sentence.text.length / 2) + 60),
        signal: opts.signal,
      });

      const rewrite = cleanRewrite(response.text);
      if (!rewrite) continue;

      for (const item of diffToItems(sentence.text, rewrite, sentence.start)) {
        const clash = items.some(
          (prev) => item.spanStart < prev.spanEnd && item.spanEnd > prev.spanStart,
        );
        if (!clash) items.push(item);
      }
    } catch (err) {
      if (err instanceof LlmError && err.kind === 'config') throw err;
      failures++;
      // One bad sentence should not lose the rest of the review, but a model
      // that fails on everything is a real failure.
      if (failures > 2 && failures === sentences.indexOf(sentence) + 1) throw err;
    }
  }

  items.sort((a, b) => a.spanStart - b.spanStart);

  const correctionId = await saveCorrection(db, {
    entryId,
    provider: provider.id,
    model: provider.label,
    correctedText: applyAll(text, items),
    overallNote: noteFor(items),
    items: items.slice(0, MAX_ITEMS),
  });

  return { correctionId, itemCount: Math.min(items.length, MAX_ITEMS), droppedCount: 0 };
}

/** Enough to review a journal entry without pinning the CPU for minutes. */
const MAX_REWRITE_SENTENCES = 12;
const MAX_ITEMS = 20;

/** Small models still wrap the answer in quotes or a "Düzeltilmiş:" label. */
function cleanRewrite(raw: string): string {
  let text = raw.trim().split(/\r?\n/)[0]?.trim() ?? '';
  text = text.replace(/^(düzelt\w*|doğrusu|cevap|answer|corrected)\s*[:\-–]\s*/i, '');
  text = text.replace(/^["'“”«]+|["'“”»]+$/g, '').trim();
  return text;
}

function noteFor(items: LocatedItem[]): string | null {
  if (!items.length) return 'Bu yazıda hata bulunamadı.';

  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (!top) return null;

  const label = CATEGORY_INFO[top[0] as keyof typeof CATEGORY_INFO]?.label ?? top[0];
  return `${items.length} düzeltme. En çok “${label}” konusunda takılmışsın.`;
}

/**
 * The thorough review. Runs on the desktop model when it is reachable and on
 * Gemini otherwise, and unlike `correctEntry` it never touches the on-phone
 * GGUF — so it works without the 2.7 GB download having finished.
 */
export async function deepCorrectEntry(
  db: Db,
  entryId: string,
  opts: { level?: string; signal?: AbortSignal } = {},
): Promise<DeepCorrectResult> {
  const entry = await getEntry(db, entryId);
  if (!entry) throw new LlmError('Yazı bulunamadı.', 'config');

  const text = entry.bodyTr.trim();
  if (!text) throw new LlmError('Yazı boş.', 'config');

  const startedAt = Date.now();
  const allowCloud = await budgetOpen(db);
  const { value, route, model } = await withDeepProvider(
    db,
    (provider) =>
      provider.complete({
        messages: buildDeepCorrectionMessages(text, { level: opts.level }),
        jsonSchema: DEEP_CORRECTION_JSON_SCHEMA,
        // Gemini counts thinking + visible tokens against this limit. 4096 was
        // truncating the JSON mid-object once the model spent the budget thinking.
        maxTokens: 16384,
        signal: opts.signal,
      }),
    { allowCloud },
  );

  if (route === 'cloud') {
    await recordAgentRun(db, {
      agent: 'deep',
      startedAt,
      status: 'ok',
      tokensUsed: value.tokensUsed,
      costCents: centsForTokens(value.tokensUsed),
    });
  }

  const result = await store(db, entryId, text, `deep-${route}`, model, value.text);
  return { ...result, route, model };
}

async function store(
  db: Db,
  entryId: string,
  text: string,
  providerId: string,
  model: string,
  raw: string,
): Promise<CorrectResult> {
  const parsed = parseJsonLoose<RawCorrection>(raw);
  const rawItems: RawItem[] = Array.isArray(parsed.items) ? (parsed.items as RawItem[]) : [];
  const items = locateItems(text, rawItems);

  const correctionId = await saveCorrection(db, {
    entryId,
    provider: providerId,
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
