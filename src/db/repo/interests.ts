import { desc, eq } from 'drizzle-orm';

import type { Db } from '../client';
import { interest } from '../schema';

const WEIGHT_MIN = 0.05;
const WEIGHT_MAX = 2;

export type InterestRow = {
  id: string;
  label: string;
  weight: number;
  active: boolean;
};

export async function listInterests(db: Db): Promise<InterestRow[]> {
  const rows = await db.select().from(interest).orderBy(desc(interest.weight));
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    weight: row.weight,
    active: row.active,
  }));
}

export async function setInterestActive(db: Db, id: string, active: boolean): Promise<void> {
  await db.update(interest).set({ active }).where(eq(interest.id, id));
}

export async function setInterestWeight(db: Db, id: string, weight: number): Promise<void> {
  const next = Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(weight * 10) / 10));
  await db.update(interest).set({ weight: next }).where(eq(interest.id, id));
}
