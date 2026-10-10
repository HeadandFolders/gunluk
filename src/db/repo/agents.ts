import { desc, eq } from 'drizzle-orm';

import { newId } from '../../lib/id';
import type { Db } from '../client';
import { agentRun } from '../schema';

export type AgentRun = typeof agentRun.$inferSelect;

export async function latestAgentRun(db: Db, agent: string): Promise<AgentRun | undefined> {
  const rows = await db
    .select()
    .from(agentRun)
    .where(eq(agentRun.agent, agent))
    .orderBy(desc(agentRun.startedAt))
    .limit(1);
  return rows[0];
}

export async function recordAgentRun(
  db: Db,
  input: {
    agent: string;
    startedAt: number;
    status: AgentRun['status'];
    itemsIn?: number;
    itemsOut?: number;
    tokensUsed?: number;
    costCents?: number;
    errorText?: string | null;
  },
): Promise<void> {
  await db.insert(agentRun).values({
    id: newId(),
    agent: input.agent,
    startedAt: input.startedAt,
    endedAt: Date.now(),
    status: input.status,
    itemsIn: input.itemsIn ?? 0,
    itemsOut: input.itemsOut ?? 0,
    tokensUsed: input.tokensUsed ?? 0,
    costCents: input.costCents ?? 0,
    errorText: input.errorText?.slice(0, 300) ?? null,
  });
}
