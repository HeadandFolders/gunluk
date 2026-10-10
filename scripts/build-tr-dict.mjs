/**
 * Builds assets/dict/tr-en.db from the Turkish–English Wiktionary TSV
 * (https://github.com/Vuizur/Wiktionary-Dictionaries). CC BY-SA.
 *
 * Usage: node scripts/build-tr-dict.mjs [path-to.tsv]
 */
import { mkdirSync, statSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const UPPER = { I: 'ı', İ: 'i', Ç: 'ç', Ğ: 'ğ', Ö: 'ö', Ş: 'ş', Ü: 'ü' };

function lowerTr(input) {
  let out = '';
  for (const ch of input) out += UPPER[ch] ?? ch.toLowerCase();
  return out;
}

function glossOf(html) {
  const li = html.match(/<li>([\s\S]*?)<\/li>/i);
  let text = (li ? li[1] : html).replace(/<[^>]+>/g, ' ');
  text = text.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  text = (text.split(/[;]/)[0] ?? text).trim();
  text = text.replace(/^["'`]+|["'`]+$/g, '').replace(/[.]+$/g, '').trim();
  if (!text || text.length > 48 || /[<>]/.test(text)) return '';
  return text;
}

const src = resolve(process.argv[2] ?? '');
const raw = readFileSync(src, 'utf8');
const out = resolve(import.meta.dirname, '../assets/dict/tr-en.db');
mkdirSync(dirname(out), { recursive: true });

const db = new DatabaseSync(out);
db.exec('DROP TABLE IF EXISTS entry');
db.exec('CREATE TABLE entry (word TEXT PRIMARY KEY, gloss TEXT NOT NULL) WITHOUT ROWID');
const insert = db.prepare('INSERT OR IGNORE INTO entry (word, gloss) VALUES (?, ?)');
const wordRe = /^[\p{L}]{2,32}$/u;

db.exec('BEGIN');
let rows = 0;
for (const line of raw.split('\n')) {
  const tab = line.indexOf('\t');
  if (tab < 1) continue;
  const gloss = glossOf(line.slice(tab + 1));
  if (!gloss) continue;
  for (const form of line.slice(0, tab).split('|')) {
    if (!wordRe.test(form)) continue;
    insert.run(lowerTr(form), gloss);
    rows += 1;
  }
}
db.exec('COMMIT');
db.close();

const bytes = statSync(out).size;
console.log(`wrote ${rows} forms, ${bytes} bytes -> ${out}`);
