import type { Db } from '../client';
import { correctionItem, type CorrectionCategory } from '../schema';
import { CATEGORY_INFO } from '../../correct/taxonomy';

export type CategoryStat = {
  category: CorrectionCategory;
  label: string;
  total: number;
  accepted: number;
};

/** How often each Turkish error type has shown up, and how often the learner agreed. */
export async function categoryStats(db: Db): Promise<CategoryStat[]> {
  const rows = await db
    .select({ category: correctionItem.category, accepted: correctionItem.accepted })
    .from(correctionItem);

  const counts = new Map<CorrectionCategory, { total: number; accepted: number }>();
  for (const row of rows) {
    const cur = counts.get(row.category) ?? { total: 0, accepted: 0 };
    cur.total += 1;
    if (row.accepted) cur.accepted += 1;
    counts.set(row.category, cur);
  }

  return [...counts.entries()]
    .map(([category, count]) => ({
      category,
      label: CATEGORY_INFO[category]?.label ?? category,
      total: count.total,
      accepted: count.accepted,
    }))
    .sort((a, b) => b.accepted - a.accepted || b.total - a.total);
}
