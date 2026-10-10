import type { Db } from '../db/client';
import { recordAgentRun } from '../db/repo/agents';
import { budgetOpen, centsForTokens } from '../db/repo/budget';
import { addSource } from '../db/repo/sources';
import { listInterests } from '../db/repo/interests';
import { parseJsonLoose } from '../llm/http';
import { resolveProvider } from '../llm';
import { ensureLocalModel } from '../llm/runtime';
import { LlmError } from '../llm/types';
import { probeFeed } from './scour';
import { isUnmetered } from './wifi';

/**
 * Asks the model for Turkish feeds that match the learner's interests,
 * then keeps only the addresses that actually return articles.
 */
export async function discoverFeeds(db: Db): Promise<{ added: number; tried: number }> {
  if (!(await isUnmetered())) throw new LlmError('Wi-Fi yok. Mobil veriyle kaynak aranmaz.', 'network');

  const provider = await resolveProvider(db);
  if (!provider.requiresNetwork) await ensureLocalModel();
  if (provider.requiresNetwork && !(await budgetOpen(db))) {
    throw new LlmError('Aylık harcama sınırına ulaşıldı.', 'config');
  }

  const interests = await listInterests(db);
  const labels = interests
    .filter((row) => row.active)
    .slice(0, 8)
    .map((row) => row.label)
    .join(', ');

  const startedAt = Date.now();
  try {
    const response = await provider.complete({
      messages: [
        {
          role: 'system',
          content:
            'Suggest Turkish publications as RSS feeds. Return ONLY JSON: {"feeds":[{"title":"name","url":"https://example.com/feed"}]}. At most 4 feeds. Only real feeds you are sure exist. URLs should end in /feed when the site is Substack.',
        },
        { role: 'user', content: `Interests: ${labels || 'günlük hayat, kültür'}` },
      ],
      temperature: 0.2,
      maxTokens: 400,
    });

    const parsed = parseJsonLoose<{ feeds?: { title?: unknown; url?: unknown }[] }>(response.text);
    const feeds = (parsed.feeds ?? []).flatMap((feed) => {
      if (typeof feed.url !== 'string') return [];
      try {
        const url = new URL(feed.url.trim());
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return [];
        const title = typeof feed.title === 'string' ? feed.title.trim() : '';
        return [{ title, url: url.toString() }];
      } catch {
        return [];
      }
    }).slice(0, 4);

    let added = 0;
    for (const feed of feeds) {
      try {
        const probed = await probeFeed(feed.url);
        const result = await addSource(db, {
          title: feed.title || probed.title,
          feedUrl: feed.url,
          addedBy: 'agent',
        });
        if (result === 'added') added += 1;
      } catch {
        // A guessed URL that is not a feed is discarded.
      }
    }

    await recordAgentRun(db, {
      agent: 'discover',
      startedAt,
      status: 'ok',
      itemsIn: feeds.length,
      itemsOut: added,
      tokensUsed: response.tokensUsed,
      costCents: provider.requiresNetwork ? centsForTokens(response.tokensUsed) : 0,
    });
    return { added, tried: feeds.length };
  } catch (err) {
    await recordAgentRun(db, {
      agent: 'discover',
      startedAt,
      status: 'error',
      errorText: err instanceof Error ? err.message : 'Kaynak bulunamadı.',
    });
    throw err;
  }
}
