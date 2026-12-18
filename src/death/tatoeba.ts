import tatoebaAsset from '../../assets/tatoeba/eng-tur.db';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * English–Turkish sentence pairs from Tatoeba (CC BY 2.0 FR).
 * https://tatoeba.org
 */
const DB_NAME = 'eng-tur.db';
const REV = '1';

export interface TatoebaPair {
  engId: number;
  english: string;
  turkish: string;
}

let db: SQLiteDatabase | null = null;
let opening: Promise<void> | null = null;

export function ensureTatoeba(): Promise<void> {
  if (db) return Promise.resolve();
  if (!opening) {
    opening = install().catch((err) => {
      opening = null;
      throw err;
    });
  }
  return opening;
}

/** Sentences not yet handed to a Prepare run. */
export async function takeTatoebaPairs(limit: number): Promise<TatoebaPair[]> {
  await ensureTatoeba();
  if (!db) throw new Error('sqlite Tatoeba database missing');
  const sql = 'SELECT eng_id, english, turkish FROM pair WHERE picked = 0';
  let rows = db.getAllSync<{ eng_id: number; english: string; turkish: string }>(
    `${sql} AND rowid >= (ABS(RANDOM()) % (SELECT MAX(rowid) FROM pair)) LIMIT ?`,
    [limit],
  );
  if (rows.length === 0) {
    rows = db.getAllSync<{ eng_id: number; english: string; turkish: string }>(`${sql} LIMIT ?`, [limit]);
  }
  return rows.map((row) => ({ engId: row.eng_id, english: row.english, turkish: row.turkish }));
}

export function markTatoebaUsed(engId: number): void {
  db?.runSync('UPDATE pair SET picked = 1 WHERE eng_id = ?', [engId]);
}

async function install(): Promise<void> {
  const root = FileSystem.documentDirectory;
  if (!root) throw new Error('sqlite Tatoeba database missing');
  const dir = `${root}SQLite`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
  const dest = `${dir}/${DB_NAME}`;
  const revPath = `${dir}/eng-tur.rev`;
  const rev = await FileSystem.readAsStringAsync(revPath).catch(() => '');
  if (rev !== REV) {
    await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => undefined);
    const asset = Asset.fromModule(tatoebaAsset);
    await asset.downloadAsync();
    const from = asset.localUri ?? asset.uri;
    if (!from) throw new Error('sqlite Tatoeba database missing');
    await FileSystem.copyAsync({ from, to: dest });
    await FileSystem.writeAsStringAsync(revPath, REV);
  }
  const opened = openDatabaseSync(DB_NAME);
  const row = opened.getFirstSync<{ c: number }>('SELECT count(*) AS c FROM pair');
  if (!row || row.c < 100) {
    opened.closeSync();
    await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => undefined);
    await FileSystem.deleteAsync(revPath, { idempotent: true }).catch(() => undefined);
    throw new Error('sqlite Tatoeba database missing');
  }
  db = opened;
}
