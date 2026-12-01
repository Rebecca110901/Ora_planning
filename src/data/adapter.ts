import { SqliteAdapter } from './adapters/sqlite';
import type { StorageAdapter } from './store';

/** Nativ: SQLite. Varianta web este în adapter.web.ts. */
export function createAdapter(): StorageAdapter {
  return new SqliteAdapter();
}
