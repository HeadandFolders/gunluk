/** Waiting to be practiced. Answered, mastered, and skipped are not in this set. */
export const OPEN_LESSON_STATUSES = ['new', 'in_progress'] as const;

/**
 * Caption on the Bugün lesson card.
 * `remaining` is unfinished lessons. `stored` is every lesson row on the phone.
 */
export function lessonCountLabel(remaining: number, stored: number): string | null {
  if (stored <= 0) return null;
  if (remaining <= 0) return `Bugün bitti · ${stored} kayıtlı`;
  return `${remaining} kaldı · ${stored} kayıtlı`;
}
