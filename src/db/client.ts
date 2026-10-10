import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseAsync, useSQLiteContext } from 'expo-sqlite';
import { useMemo } from 'react';

import * as schema from './schema';

export const DATABASE_NAME = 'gunluk.db';

export function useDb() {
  const sqlite = useSQLiteContext();
  return useMemo(() => drizzle(sqlite, { schema }), [sqlite]);
}

export type Db = ReturnType<typeof useDb>;

/**
 * A connection for code that runs outside React — the background task has no
 * provider above it. Migrations are not run here: the task only ever executes
 * after the app has launched at least once.
 */
export async function openDbOutsideReact(): Promise<Db> {
  const sqlite = await openDatabaseAsync(DATABASE_NAME);
  return drizzle(sqlite, { schema });
}
