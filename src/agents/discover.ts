import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { recordAgentRun } from '../db/repo/agents';
import { feedKey, addSource } from '../db/repo/sources';
import { getSetting, setSetting } from '../db/repo/settings';
import { interest, source } from '../db/schema';
import { foldTr, isoDate } from '../lib/turkish';
import { LlmError } from '../llm/types';
import { loadFeedEntries } from './scour';
import { isUnmetered } from './wifi';

const AGENT = 'discover';
const DISCOVER_DAY = 'discover_day';
const MAX_ADDED = 4;
const MAX_PROBES = 6;
/** Topics swiped down near the floor are not used to look for more of the same. */
const MIN_WEIGHT = 0.2;

/**
 * Substack category ids from `/api/v1/categories`.
 * `new` is the recent-publication list, so a static catalog cannot hide them.
 */
const SUBSTACK_CATEGORY: Record<string, number> = {
  literature: 339,
  philosophy: 114,
  ai_tech: 4,
  science: 134,
  economy: 153,
  psychology: 355,
  language: 34,
  spor: 94,
  yasam: 355,
  eglence: 96,
  gundem: 51282,
  savunma: 4,
};

export interface DiscoveredSource {
  id: string;
  topicId: string | null;
}

export interface DiscoverResult {
  added: number;
  tried: number;
  sources: DiscoveredSource[];
}

interface Candidate {
  title: string;
  feedUrl: string;
  topicId: string | null;
}

let inflight: Promise<DiscoverResult> | null = null;

/**
 * Finds Turkish publications the shelf does not already have.
 *
 * The bundled catalog never grows by itself, and asking a model to invent
 * feed addresses almost always fails the probe. This asks three live
 * directories instead: Feedly (niche blogs), Substack's new-publication
 * lists, and Medium tag feeds. It runs at most once a day from the feed
 * pass, and again when the sources screen asks.
 */
export function discoverFeeds(db: Db, opts: { force?: boolean } = {}): Promise<DiscoverResult> {
  if (inflight && !opts.force) return inflight;
  const run = discoverFeedsNow(db, opts);
  if (!opts.force) {
    inflight = run;
    void run.finally(() => {
      if (inflight === run) inflight = null;
    });
  }
  return run;
}

async function discoverFeedsNow(db: Db, opts: { force?: boolean }): Promise<DiscoverResult> {
  if (!opts.force && (await getSetting(db, DISCOVER_DAY)) === isoDate()) {
    return { added: 0, tried: 0, sources: [] };
  }
  if (!(await isUnmetered())) {
    throw new LlmError('Wi-Fi yok. Mobil veriyle kaynak aranmaz.', 'network');
  }

  const startedAt = Date.now();
  try {
    const interests = await searchableInterests(db);
    const known = await knownFeedKeys(db);
    const { candidates, problems, channelsOk } = await collectCandidates(interests);
    if (!channelsOk) {
      throw new LlmError(problems.join(' ') || 'Kaynak aranamadı.', 'network');
    }

    const sources: DiscoveredSource[] = [];
    let tried = 0;
    const seen = new Set(known);
    for (const candidate of candidates) {
      if (sources.length >= MAX_ADDED || tried >= MAX_PROBES) break;
      const key = feedKey(candidate.feedUrl);
      if (seen.has(key)) continue;
      seen.add(key);
      tried += 1;
      const saved = await keepCandidate(db, candidate);
      if (saved) sources.push(saved);
    }

    await setSetting(db, DISCOVER_DAY, isoDate());
    await recordAgentRun(db, {
      agent: AGENT,
      startedAt,
      status: 'ok',
      itemsIn: tried,
      itemsOut: sources.length,
      errorText: sources.length === 0 && problems.length ? problems.join(' ') : null,
    });
    return { added: sources.length, tried, sources };
  } catch (err) {
    await recordAgentRun(db, {
      agent: AGENT,
      startedAt,
      status: 'error',
      errorText: err instanceof Error ? err.message : 'Kaynak bulunamadı.',
    });
    throw err;
  }
}

interface InterestQuery {
  label: string;
  topicId: string | null;
}

async function searchableInterests(db: Db): Promise<InterestQuery[]> {
  const rows = await db
    .select({
      label: interest.label,
      weight: interest.weight,
      topicId: interest.topicId,
      queryTr: interest.queryTr,
    })
    .from(interest)
    .where(eq(interest.active, true));
  const eligible = rows
    .filter((row) => row.weight >= MIN_WEIGHT)
    .sort((a, b) => b.weight - a.weight)
    .map((row) => ({
      label: (row.queryTr?.trim() || row.label).trim(),
      topicId: row.topicId,
    }))
    .filter((row) => row.label.length > 0);
  if (!eligible.length) return [{ label: 'edebiyat', topicId: 'literature' }];

  const start = dayOfYear() % eligible.length;
  const picked: InterestQuery[] = [];
  for (let i = 0; i < eligible.length && picked.length < 2; i++) {
    const row = eligible[(start + i) % eligible.length];
    if (!row) continue;
    if (picked.some((item) => item.label === row.label)) continue;
    picked.push(row);
  }
  return picked;
}

async function knownFeedKeys(db: Db): Promise<Set<string>> {
  const rows = await db.select({ feedUrl: source.feedUrl }).from(source);
  return new Set(rows.map((row) => feedKey(row.feedUrl)));
}

async function collectCandidates(interests: InterestQuery[]): Promise<{
  candidates: Candidate[];
  problems: string[];
  channelsOk: boolean;
}> {
  const day = dayOfYear();
  const extras = ['', 'blog', 'bülten'];
  const extra = extras[day % extras.length] ?? '';
  const feedly: Candidate[] = [];
  const substack: Candidate[] = [];
  const medium: Candidate[] = [];
  const problems: string[] = [];
  let channelsOk = false;

  for (const row of interests) {
    const queries = extra ? [row.label, `${row.label} ${extra}`] : [row.label];
    for (const query of queries) {
      try {
        feedly.push(...(await feedlyCandidates(query, row.topicId)));
        channelsOk = true;
      } catch (err) {
        problems.push(`Feedly: ${messageOf(err)}`);
      }
    }
  }

  const topic = interests.find((row) => row.topicId && SUBSTACK_CATEGORY[row.topicId]);
  const category = SUBSTACK_CATEGORY[topic?.topicId ?? ''] ?? SUBSTACK_CATEGORY.literature;
  try {
    // Walk further into "new" each day. The first pages repeat the same publications.
    substack.push(...(await substackCandidates(category ?? 339, day % 12, topic?.topicId ?? 'literature')));
    channelsOk = true;
  } catch (err) {
    problems.push(`Substack: ${messageOf(err)}`);
  }

  const mediumInterest = interests[0];
  if (mediumInterest) {
    try {
      medium.push(...(await mediumCandidates(mediumInterest.label, mediumInterest.topicId)));
      channelsOk = true;
    } catch (err) {
      problems.push(`Medium: ${messageOf(err)}`);
    }
  }

  // New publications before Feedly. Feedly ranks by subscribers, so it keeps
  // offering the same popular blogs the shelf already has.
  const candidates = [...substack, ...medium, ...feedly];
  const unique: Candidate[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (skipHost(candidate.feedUrl)) continue;
    const key = feedKey(candidate.feedUrl);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(candidate);
  }
  return { candidates: unique, problems, channelsOk };
}

async function feedlyCandidates(query: string, topicId: string | null): Promise<Candidate[]> {
  const data = await getJson<{
    results?: { title?: string; feedId?: string; language?: string }[];
  }>(`https://cloud.feedly.com/v3/search/feeds?query=${encodeURIComponent(query)}&count=20&locale=tr`);
  const out: Candidate[] = [];
  for (const row of data.results ?? []) {
    if (row.language && row.language !== 'tr') continue;
    const raw = row.feedId?.startsWith('feed/') ? row.feedId.slice('feed/'.length) : row.feedId;
    if (!raw) continue;
    try {
      const feedUrl = new URL(raw).toString();
      out.push({ title: row.title?.trim() || hostOf(feedUrl), feedUrl, topicId });
    } catch {
      // Not a URL.
    }
  }
  return out;
}

async function substackCandidates(categoryId: number, page: number, topicId: string | null): Promise<Candidate[]> {
  const data = await getJson<{
    publications?: { name?: string; subdomain?: string; language?: string }[];
  }>(`https://substack.com/api/v1/category/public/${categoryId}/new?page=${page}`);
  const out: Candidate[] = [];
  for (const pub of data.publications ?? []) {
    if (pub.language !== 'tr' || !pub.subdomain) continue;
    out.push({
      title: pub.name?.trim() || pub.subdomain,
      feedUrl: `https://${pub.subdomain}.substack.com/feed`,
      topicId,
    });
  }
  return out;
}

async function mediumCandidates(label: string, topicId: string | null): Promise<Candidate[]> {
  const tag = mediumTag(label);
  const entries = await loadFeedEntries(`https://medium.com/feed/tag/${encodeURIComponent(tag)}`);
  const out: Candidate[] = [];
  for (const entry of entries) {
    const feedUrl = mediumFeedFromStory(entry.url);
    if (!feedUrl) continue;
    out.push({ title: titleFromMediumFeed(feedUrl), feedUrl, topicId });
  }
  return out;
}

async function keepCandidate(db: Db, candidate: Candidate): Promise<DiscoveredSource | null> {
  const working = await firstWorkingUrl(candidate.feedUrl);
  if (!working) return null;
  const saved = await addSource(db, {
    title: candidate.title,
    feedUrl: working,
    addedBy: 'agent',
  });
  if (saved.status !== 'added') return null;
  return { id: saved.id, topicId: candidate.topicId };
}

/** Prefer the address that actually returned Turkish posts. */
async function firstWorkingUrl(feedUrl: string): Promise<string | null> {
  const https = feedUrl.replace(/^http:/, 'https:');
  const attempts = https === feedUrl ? [feedUrl] : [https, feedUrl];
  for (const url of attempts) {
    try {
      const entries = await loadFeedEntries(url);
      if (entries.length) return url;
    } catch {
      // Try the other scheme, then give up on this candidate.
    }
  }
  return null;
}

function mediumFeedFromStory(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.hostname === 'medium.com') {
      const [first] = url.pathname.split('/').filter(Boolean);
      if (!first || first === 'tag' || first === 'search' || first === 'feed') return null;
      return `https://medium.com/feed/${first}`;
    }
    if (url.hostname.endsWith('.medium.com')) {
      const user = url.hostname.slice(0, -'.medium.com'.length);
      if (!user || user === 'www') return null;
      return `https://medium.com/feed/@${user}`;
    }
  } catch {
    return null;
  }
  return null;
}

function titleFromMediumFeed(feedUrl: string): string {
  try {
    const part = new URL(feedUrl).pathname.split('/').filter(Boolean).pop() ?? 'Medium';
    return decodeURIComponent(part).replace(/^@/, '');
  } catch {
    return 'Medium';
  }
}

function mediumTag(label: string): string {
  const words = foldTr(label)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4);
  words.sort((a, b) => b.length - a.length);
  return words[0] || 'edebiyat';
}

function skipHost(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.replace(/^www\./, '');
    return host === 'news.google.com' || host.endsWith('.google.com') || host === 'feedly.com';
  } catch {
    return true;
  }
}

function hostOf(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, '');
  } catch {
    return raw;
  }
}

function dayOfYear(now = new Date()): number {
  const start = new Date(now.getFullYear(), 0, 0).getTime();
  return Math.floor((now.getTime() - start) / 86_400_000);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'ulaşılamadı';
}

async function getJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`arama ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}
