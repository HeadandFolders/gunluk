import type { Db } from '../client';
import { modelAsset } from '../schema';
import { localModelSnapshot } from '../../llm/runtime';

export type InstalledModel = {
  id: string;
  name: string;
  role: 'ocr' | 'ocr-mmproj' | 'corrector';
  bytes: number;
  state: 'absent' | 'downloading' | 'ready' | 'error';
};

/** Records the correction file that is already on disk, and keeps a row for handwriting. */
export async function syncInstalledModels(db: Db): Promise<InstalledModel[]> {
  const snap = localModelSnapshot();
  await db
    .insert(modelAsset)
    .values({
      id: 'corrector',
      name: snap.name,
      role: 'corrector',
      bytes: snap.bytes,
      localUri: snap.uri,
      state: snap.ready ? 'ready' : 'absent',
      downloadedAt: snap.ready ? Date.now() : null,
    })
    .onConflictDoUpdate({
      target: modelAsset.id,
      set: {
        name: snap.name,
        bytes: snap.bytes,
        localUri: snap.uri,
        state: snap.ready ? 'ready' : 'absent',
        downloadedAt: snap.ready ? Date.now() : null,
      },
    });

  await db
    .insert(modelAsset)
    .values({
      id: 'ocr',
      name: 'Yazı tanıma',
      role: 'ocr',
      bytes: 0,
      state: 'absent',
    })
    .onConflictDoNothing();

  const rows = await db.select().from(modelAsset);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
    bytes: row.bytes,
    state: row.state,
  }));
}
