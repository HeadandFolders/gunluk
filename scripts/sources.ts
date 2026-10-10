/**
 * Seed publications for the offline corpus.
 *
 * Topics come from the user's interest test. Topics that scored zero likes
 * (history, film, current affairs, travel) stay excluded. Literature is back
 * in because book excerpts are an explicit reading goal.
 */

export type TopicId =
  | 'ai_tech'
  | 'science'
  | 'economy'
  | 'philosophy'
  | 'language'
  | 'psychology'
  | 'literature';

export interface TopicDef {
  id: TopicId;
  label: string;
  weight: number;
}

/** Weights are the like-rates from the interest test, highest first. */
export const TOPICS: TopicDef[] = [
  { id: 'ai_tech', label: 'Yapay zekâ & teknoloji', weight: 1.0 },
  { id: 'science', label: 'Bilim', weight: 0.85 },
  { id: 'economy', label: 'Ekonomi & yatırım', weight: 0.7 },
  { id: 'philosophy', label: 'Felsefe & düşünce', weight: 0.6 },
  { id: 'literature', label: 'Kitap & edebiyat', weight: 0.55 },
  { id: 'language', label: 'Dil & dil öğrenimi', weight: 0.5 },
  { id: 'psychology', label: 'Psikoloji & kişisel gelişim', weight: 0.45 },
];

export const EXCLUDED_TOPICS = [
  'Tarih',
  'Sinema & sanat',
  'Gündem & siyaset',
  'Seyahat',
];

export interface SeedSource {
  title: string;
  feedUrl: string;
  siteUrl: string;
  topic: TopicId;
  /** Marked for the user's shelf; feed ranking no longer boosts these. */
  liked?: boolean;
  /**
   * When false the source ships in the corpus but is not re-fetched on-device.
   * Used for book pages that have no RSS feed.
   */
  scour?: boolean;
}

/** Public-domain Turkish stories from Vikikaynak, split into reading excerpts. */
export interface SeedBook {
  title: string;
  author: string;
  /** MediaWiki page title on tr.wikisource.org */
  page: string;
  topic: TopicId;
}

export const SEED_SOURCES: SeedSource[] = [
  // — explicitly liked by the user —
  {
    title: 'İş Dünyası',
    feedUrl: 'https://isdunyasi.substack.com/feed',
    siteUrl: 'https://isdunyasi.substack.com',
    topic: 'economy',
    liked: true,
  },
  {
    title: 'innefabl',
    feedUrl: 'https://innefabl.substack.com/feed',
    siteUrl: 'https://innefabl.substack.com',
    topic: 'language',
    liked: true,
  },
  {
    title: 'Şule Gülmen',
    feedUrl: 'https://sulegulmen.substack.com/feed',
    siteUrl: 'https://sulegulmen.substack.com',
    topic: 'science',
    liked: true,
  },
  {
    title: 'mhkoca',
    feedUrl: 'https://mhkoca.substack.com/feed',
    siteUrl: 'https://mhkoca.substack.com',
    topic: 'ai_tech',
    liked: true,
  },

  // — newsletters —
  {
    title: 'Yapay Zeka Postası',
    feedUrl: 'https://yapayzekapostasi.substack.com/feed',
    siteUrl: 'https://yapayzekapostasi.substack.com',
    topic: 'ai_tech',
  },
  {
    title: 'Yapay Bülten',
    feedUrl: 'https://bulten.yapaybulten.com/feed',
    siteUrl: 'https://bulten.yapaybulten.com',
    topic: 'ai_tech',
  },
  {
    title: 'Yapay Gündemler',
    feedUrl: 'https://yapaygundemler.substack.com/feed',
    siteUrl: 'https://yapaygundemler.substack.com',
    topic: 'ai_tech',
  },
  {
    title: 'Balgoritma Bülten',
    feedUrl: 'https://balgoritma.substack.com/feed',
    siteUrl: 'https://balgoritma.substack.com',
    topic: 'ai_tech',
  },
  {
    title: 'ThinkStrait ile Yapay Zekâ',
    feedUrl: 'https://thinkstrait.substack.com/feed',
    siteUrl: 'https://thinkstrait.substack.com',
    topic: 'ai_tech',
  },
  {
    title: 'Tuhaf Gelecek',
    feedUrl: 'https://tuhafgelecek.substack.com/feed',
    siteUrl: 'https://tuhafgelecek.substack.com',
    topic: 'philosophy',
  },
  {
    title: 'Ekofi Bilim',
    feedUrl: 'https://ekofibilim.substack.com/feed',
    siteUrl: 'https://ekofibilim.substack.com',
    topic: 'science',
  },
  {
    title: 'Seminvest',
    feedUrl: 'https://semihmese.substack.com/feed',
    siteUrl: 'https://semihmese.substack.com',
    topic: 'economy',
  },
  {
    title: 'Uraz Çay',
    feedUrl: 'https://urazcay.substack.com/feed',
    siteUrl: 'https://urazcay.substack.com',
    topic: 'economy',
  },
  {
    title: 'Düşünce Kulübü',
    feedUrl: 'https://dusuncekulubu.substack.com/feed',
    siteUrl: 'https://dusuncekulubu.substack.com',
    topic: 'philosophy',
  },
  {
    title: 'Psikoloji 3.0',
    feedUrl: 'https://atapamukcu.substack.com/feed',
    siteUrl: 'https://atapamukcu.substack.com',
    topic: 'psychology',
  },
  {
    title: 'İyi Hissettiren Bülten',
    feedUrl: 'https://yakiniliskiler.substack.com/feed',
    siteUrl: 'https://yakiniliskiler.substack.com',
    topic: 'psychology',
  },

  // — Medium (publication feeds keep full text; tag feeds are usually truncated) —
  {
    title: 'Medium · Machine Learning Türkiye',
    feedUrl: 'https://medium.com/feed/machine-learning-t%C3%BCrkiye',
    siteUrl: 'https://medium.com/machine-learning-t%C3%BCrkiye',
    topic: 'ai_tech',
  },
  {
    title: 'Medium · Haftalık Yapay Zeka Bülteni',
    feedUrl: 'https://medium.com/feed/haftal%C4%B1k-yapay-zeka-b%C3%BClteni',
    siteUrl: 'https://medium.com/haftal%C4%B1k-yapay-zeka-b%C3%BClteni',
    topic: 'ai_tech',
  },
];

/**
 * Kamu malı kısa eserler. X and Threads have no stable public feed the app can
 * poll; these Vikikaynak pages ship as offline reading instead.
 */
export const SEED_BOOKS: SeedBook[] = [
  {
    title: 'Kır Sineği',
    author: 'Ömer Seyfettin',
    page: 'Kır_Sineği',
    topic: 'literature',
  },
  {
    title: 'Primo Türk Çocuğu',
    author: 'Ömer Seyfettin',
    page: 'Primo_Türk_Çocuğu',
    topic: 'literature',
  },
  {
    title: 'Pembe İncili Kaftan',
    author: 'Ömer Seyfettin',
    page: 'Pembe_İncili_Kaftan',
    topic: 'literature',
  },
  {
    title: 'Yalnız Efe',
    author: 'Ömer Seyfettin',
    page: 'Yalnız_Efe',
    topic: 'literature',
  },
  {
    title: 'Forsa',
    author: 'Ömer Seyfettin',
    page: 'Forsa',
    topic: 'literature',
  },
  {
    title: 'Bahar ve Kelebekler',
    author: 'Ömer Seyfettin',
    page: 'Bahar_ve_Kelebekler',
    topic: 'literature',
  },
];
