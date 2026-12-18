import type { Db } from '../db/client';
import { askCloud, loadCloudSettings, supportsWebSearch } from '../llm/ask-cloud';
import { providerWebSearch } from './web-search';
import {
  openRouterChat,
  openRouterReply,
  type OpenRouterReply,
  type WebSearch,
} from '../translate/openrouter';
import { createSerialGate, gapBeforeCall, sleep } from '../translate/rate-limit';

type DeathCall = {
  messages: { role: 'system' | 'user'; content: string }[];
  maxTokens: number;
  web?: WebSearch;
  temperature?: number;
};

const gate = createSerialGate(() => sleep(gapBeforeCall()));

/** The next Prepare click's first request does not wait for the previous click's gap. */
export function resetDeathPace(): void {
  gate.reset();
}

/** One Deathmode preparation request. Calls never overlap, and a gap sits between them. */
export function deathChat(db: Db, input: DeathCall): Promise<string> {
  return gate.run(() => dispatchChat(db, input));
}

export function deathReply(db: Db, input: DeathCall): Promise<OpenRouterReply> {
  return gate.run(() => dispatchSearch(db, input));
}

async function dispatchSearch(db: Db, input: DeathCall): Promise<OpenRouterReply> {
  const settings = await loadCloudSettings(db);
  if (settings.host === 'openrouter.ai') {
    return openRouterReply(db, { ...input, rateLimit: true });
  }
  return providerWebSearch(settings, input);
}

async function dispatchChat(db: Db, input: DeathCall): Promise<string> {
  const settings = await loadCloudSettings(db);
  if (supportsWebSearch(settings)) {
    return openRouterChat(db, { ...input, rateLimit: true });
  }
  return askCloud(db, input);
}
