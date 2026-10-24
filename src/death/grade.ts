import type { Db } from '../db/client';
import { parseJsonLoose } from '../llm/http';
import { openRouterChat } from '../translate/openrouter';

import type { DeathGrade } from './store';

const GRADE_PROMPT =
  'Grade a learner\'s Turkish translation of the English text. ' +
  'Return ONLY JSON: {"mistakes":<integer>,"corrected":"<a correct Turkish translation>","notes":"<short list of what was wrong>"}. ' +
  'Count real mistakes: grammar, vocabulary, spelling including Turkish characters ç ğ ı İ ö ş ü, and word order. ' +
  'Do not count an acceptable alternative phrasing as a mistake. ' +
  'A reference translation, when one is given, is one correct version, not the only correct version.';

/** Two attempts. The second runs only when the first reply is not usable JSON. */
export async function gradeTranslation(
  db: Db,
  english: string,
  answer: string,
  reference: string | null,
): Promise<DeathGrade> {
  const user = [
    `English:\n${english}`,
    `Learner Turkish:\n${answer}`,
    reference ? `One acceptable reference translation:\n${reference}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  let last = 'Düzeltme alınamadı. Cümlen duruyor.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await openRouterChat(db, {
        maxTokens: 500,
        messages: [
          { role: 'system', content: GRADE_PROMPT },
          { role: 'user', content: user },
        ],
      });
      const grade = readGrade(raw);
      if (grade) return grade;
      last = 'Düzeltme alınamadı. Cümlen duruyor.';
    } catch {
      last = 'Düzeltme alınamadı. Cümlen duruyor.';
    }
  }
  throw new Error(last);
}

function readGrade(raw: string): DeathGrade | null {
  let parsed: unknown;
  try {
    parsed = parseJsonLoose<unknown>(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const row = parsed as Record<string, unknown>;
  const mistakes = typeof row.mistakes === 'number' ? row.mistakes : Number(row.mistakes);
  if (!Number.isFinite(mistakes) || mistakes < 0 || mistakes > 40) return null;
  const corrected = typeof row.corrected === 'string' ? row.corrected.trim() : '';
  if (!corrected) return null;
  let notes = '';
  if (typeof row.notes === 'string') notes = row.notes.trim();
  else if (Array.isArray(row.notes)) {
    notes = row.notes
      .filter((line): line is string => typeof line === 'string')
      .join('\n')
      .trim();
  }
  return { mistakes: Math.round(mistakes), corrected, notes: notes.slice(0, 500) };
}
