import dictAsset from '../../assets/dict/tr-en.db';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * Offline Turkish → English forms from Wiktionary (CC BY-SA).
 * Inflected forms are stored, so a tap does not wait on a model.
 */
const DB_NAME = 'tr-en.db';
const REV = '1';

let dict: SQLiteDatabase | null = null;
let opening: Promise<void> | null = null;

export function ensureReadingDict(): Promise<void> {
  if (dict) return Promise.resolve();
  if (!opening) {
    opening = install().catch((err) => {
      opening = null;
      throw err;
    });
  }
  return opening;
}

async function install(): Promise<void> {
  const root = FileSystem.documentDirectory;
  if (!root) return;
  const dir = `${root}SQLite`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
  const dest = `${dir}/${DB_NAME}`;
  const revPath = `${dir}/tr-en.rev`;
  const rev = await FileSystem.readAsStringAsync(revPath).catch(() => '');
  if (rev !== REV) {
    await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => undefined);
    const asset = Asset.fromModule(dictAsset);
    await asset.downloadAsync();
    const from = asset.localUri ?? asset.uri;
    if (!from) return;
    await FileSystem.copyAsync({ from, to: dest });
  }
  const opened = openDatabaseSync(DB_NAME);
  const row = opened.getFirstSync<{ c: number }>('SELECT count(*) AS c FROM entry');
  if (!row || row.c < 1000) {
    opened.closeSync();
    await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => undefined);
    await FileSystem.deleteAsync(revPath, { idempotent: true }).catch(() => undefined);
    return;
  }
  dict = opened;
  if (rev !== REV) await FileSystem.writeAsStringAsync(revPath, REV);
}

export function lookupReadingDict(word: string): string | null {
  if (!dict || !word) return null;
  try {
    const row = dict.getFirstSync<{ gloss: string }>('SELECT gloss FROM entry WHERE word = ?', [word]);
    return row?.gloss ?? null;
  } catch {
    return null;
  }
}
