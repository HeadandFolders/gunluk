import type { Db } from '../db/client';
import { foldTr } from '../lib/turkish';
import { parseJsonLoose } from '../llm/http';
import { resolveProvider } from '../llm';
import { localModelReady } from '../llm/runtime';

/** Topics a shared page may raise. Ids match the seeded interest rows. */
export const SHARE_TOPICS = [
  'ai_tech',
  'science',
  'economy',
  'philosophy',
  'literature',
  'language',
  'psychology',
  'eglence',
  'spor',
  'gundem',
  'savunma',
  'yasam',
] as const;

export type ShareTopicId = (typeof SHARE_TOPICS)[number];

const TOPIC_WORDS: { id: ShareTopicId; words: string[] }[] = [
  { id: 'ai_tech', words: ['yapay zeka', 'yazılım', 'teknoloji', 'bilgisayar', 'algoritma', 'robot', 'software', 'technology'] },
  { id: 'science', words: ['bilim', 'fizik', 'kimya', 'biyoloji', 'uzay', 'iklim', 'science', 'physics', 'climate'] },
  { id: 'economy', words: ['ekonomi', 'enflasyon', 'finans', 'piyasa', 'şirket', 'economy', 'inflation', 'finance'] },
  { id: 'philosophy', words: ['felsefe', 'etik', 'philosophy', 'ethics'] },
  { id: 'literature', words: ['edebiyat', 'roman', 'şiir', 'öykü', 'yazar', 'literature', 'novel', 'poetry'] },
  { id: 'language', words: ['türkçe', 'gramer', 'dilbilim', 'kelime', 'grammar', 'language'] },
  { id: 'psychology', words: ['psikoloji', 'duygu', 'zihin', 'psychology'] },
  { id: 'eglence', words: ['eğlence', 'sinema', 'dizi', 'müzik', 'oyun', 'movie', 'music', 'entertainment'] },
  { id: 'spor', words: ['spor', 'futbol', 'basketbol', 'football', 'sport'] },
  { id: 'gundem', words: ['gündem', 'siyaset', 'seçim', 'politika', 'politics', 'election'] },
  { id: 'savunma', words: ['savunma', 'ordu', 'sanayi', 'military', 'defense'] },
  { id: 'yasam', words: ['yaşam', 'sağlık', 'yemek', 'seyahat', 'health', 'travel'] },
];

/** Best matching seeded topic, or null when the page does not name one. */
export function matchTopic(text: string): ShareTopicId | null {
  const hay = ` ${foldTr(text)} `;
  let best: { id: ShareTopicId; score: number } | null = null;
  for (const topic of TOPIC_WORDS) {
    let score = 0;
    for (const word of topic.words) {
      const folded = foldTr(word);
      if (folded.length < 4) continue;
      if (hay.includes(folded)) score += folded.length;
    }
    if (score > 0 && (!best || score > best.score)) best = { id: topic.id, score };
  }
  return best?.id ?? null;
}

export function isShareTopic(value: string): value is ShareTopicId {
  return (SHARE_TOPICS as readonly string[]).includes(value);
}

/**
 * Turkish search phrase, and a topic when one is clear.
 * The on-device model is used only when it is already loaded.
 */
export async function nameShare(
  db: Db,
  title: string,
  excerpt: string,
  fallbackPhrase: string,
): Promise<{ topicId: ShareTopicId | null; phrase: string }> {
  const blob = `${title}\n${excerpt}`.trim();
  const keywords = matchTopic(blob);
  const phrase = fallbackPhrase.trim() || title.trim().slice(0, 80);
  if (!localModelReady() || !blob) return { topicId: keywords, phrase };

  try {
    const provider = await resolveProvider(db);
    const response = await provider.complete({
      messages: [
        {
          role: 'system',
          content:
            `Reply with ONLY JSON {"topic":"<id>","phrase":"2 to 5 Turkish words"}. ` +
            `topic must be one of: ${SHARE_TOPICS.join(', ')}. Use an empty topic when none fits. ` +
            `phrase is a short Turkish search phrase for articles like this page. No English. No punctuation.`,
        },
        { role: 'user', content: blob.slice(0, 600) },
      ],
      temperature: 0,
      maxTokens: 80,
    });
    const parsed = parseJsonLoose<{ topic?: unknown; phrase?: unknown }>(response.text);
    const topic = typeof parsed.topic === 'string' && isShareTopic(parsed.topic) ? parsed.topic : keywords;
    const modelPhrase = typeof parsed.phrase === 'string' ? cleanPhrase(parsed.phrase) : '';
    return { topicId: topic, phrase: modelPhrase || phrase };
  } catch {
    return { topicId: keywords, phrase };
  }
}

function cleanPhrase(raw: string): string {
  let text = raw.trim().split(/\r?\n/)[0] ?? '';
  text = text.replace(/^["'`“”]+|["'`“”]+$/g, '');
  text = text.replace(/[.!?;:]+$/g, '').replace(/\s+/g, ' ').trim();
  if (text.length > 80) text = text.slice(0, 80).replace(/\s+\S*$/, '').trim();
  return text;
}
