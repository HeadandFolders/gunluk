import { gte } from 'drizzle-orm';

import type { Db } from '../client';
import { agentRun } from '../schema';
import { getSetting, setSetting } from './settings';

const BUDGET_KEY = 'monthly_budget_cents';
/** $5. Zero means cloud calls are not capped. */
export const DEFAULT_BUDGET_CENTS = 500;

/** About a tenth of a cent per thousand tokens. Enough for a personal cap to mean something. */
export function centsForTokens(tokens: number): number {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0;
  return Math.round(tokens * 0.001 * 100) / 100;
}

function monthStart(now = Date.now()): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

export async function getBudgetCents(db: Db): Promise<number> {
  const raw = await getSetting(db, BUDGET_KEY);
  if (raw == null || raw.trim() === '') return DEFAULT_BUDGET_CENTS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_BUDGET_CENTS;
  return parsed;
}

export async function setBudgetCents(db: Db, cents: number): Promise<void> {
  const next = Number.isFinite(cents) && cents > 0 ? Math.round(cents) : 0;
  await setSetting(db, BUDGET_KEY, String(next));
}

export async function spentThisMonth(db: Db): Promise<number> {
  const rows = await db
    .select({ cost: agentRun.costCents })
    .from(agentRun)
    .where(gte(agentRun.startedAt, monthStart()));
  return rows.reduce((sum, row) => sum + (row.cost ?? 0), 0);
}

/** True when another cloud call is still inside the month's cap. */
export async function budgetOpen(db: Db): Promise<boolean> {
  const cap = await getBudgetCents(db);
  if (cap <= 0) return true;
  return (await spentThisMonth(db)) < cap;
}
