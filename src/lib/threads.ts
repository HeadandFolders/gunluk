export function isThreadsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return url.includes('threads.net') || url.includes('threads.com');
}
