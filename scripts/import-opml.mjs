/**
 * One-shot importer: OPML outlines → assets/seed/feeds.json
 * Usage: node scripts/import-opml.mjs <path-to.opml>
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const opmlPath = process.argv[2];
if (!opmlPath) {
  console.error('usage: node scripts/import-opml.mjs <file.opml>');
  process.exit(1);
}

function decode(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

const xml = readFileSync(opmlPath, 'utf8');
const feeds = [];
const seen = new Set();
let category = '';

for (const line of xml.split(/\r?\n/)) {
  const folder = line.match(/<outline text="([^"]+)" title="[^"]+">\s*$/);
  if (folder && !line.includes('xmlUrl')) {
    category = decode(folder[1]);
    continue;
  }
  const item = line.match(/type="rss"[^>]*text="([^"]+)"[^>]*xmlUrl="([^"]+)"/);
  if (!item) continue;
  const title = decode(item[1]).trim();
  const feedUrl = decode(item[2]).trim();
  if (!title || !feedUrl || seen.has(feedUrl)) continue;
  seen.add(feedUrl);
  let siteUrl = '';
  try {
    siteUrl = new URL(feedUrl).origin;
  } catch {
    siteUrl = '';
  }
  const id = `rss-${createHash('sha1').update(feedUrl).digest('hex').slice(0, 16)}`;
  feeds.push({ id, title, feedUrl, siteUrl, category });
}

const out = resolve(import.meta.dirname, '../assets/seed/feeds.json');
writeFileSync(out, JSON.stringify(feeds));
const counts = {};
for (const feed of feeds) counts[feed.category] = (counts[feed.category] ?? 0) + 1;
console.log(`feeds ${feeds.length}`);
console.log(counts);
console.log(out);
