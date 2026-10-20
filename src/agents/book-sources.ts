/**
 * Book newsletters that belong in Okuma on every launch.
 * They are not a one-time pin: the feed keeps their latest posts even after
 * the reader leaves the tab.
 */
export const BOOK_FEEDS = [
  {
    id: 'rss-yayinevinden',
    title: "Yayınevi'nden",
    feedUrl: 'https://yayinevinden.substack.com/feed',
    siteUrl: 'https://yayinevinden.substack.com',
  },
  {
    id: 'rss-biryudumkitap',
    title: 'Bir Yudum Kitap',
    feedUrl: 'https://biryudumkitap.substack.com/feed',
    siteUrl: 'https://biryudumkitap.substack.com',
  },
] as const;

export const BOOK_SOURCE_IDS: string[] = BOOK_FEEDS.map((feed) => feed.id);

export function isBookSource(id: string | null | undefined): boolean {
  return id != null && BOOK_SOURCE_IDS.includes(id);
}
