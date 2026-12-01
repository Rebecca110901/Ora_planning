import { IndexedDbAdapter } from './adapters/indexeddb';
import type { StorageAdapter } from './store';

/** Web / PWA: IndexedDB. */
export function createAdapter(): StorageAdapter {
  return new IndexedDbAdapter();
}
