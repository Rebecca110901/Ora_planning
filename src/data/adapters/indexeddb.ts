import type { BaseEntity, CollectionName } from '@/domain/types';
import type { ActionLogEntry, PersistedChange, StorageAdapter } from '../store';

/**
 * Persistență pe web (Safari iOS, inclusiv aplicația adăugată pe ecranul principal).
 * IndexedDB nu cere antete COOP/COEP și scrie atomic într-o singură tranzacție.
 */
const DB_NAME = 'ora-planning';
const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class IndexedDbAdapter implements StorageAdapter {
  private dbp: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        const open = indexedDB.open(DB_NAME, DB_VERSION);
        open.onupgradeneeded = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'key' });
          if (!db.objectStoreNames.contains('actions')) db.createObjectStore('actions', { keyPath: 'id' });
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      // Cere stocare persistentă (browserul nu o șterge sub presiune de spațiu), dacă e disponibil.
      navigator.storage?.persist?.().catch(() => undefined);
    }
    return this.dbp;
  }

  async load() {
    const db = await this.db();
    const tx = db.transaction(['records', 'actions'], 'readonly');
    const rows = await req(tx.objectStore('records').getAll());
    const actions = (await req(tx.objectStore('actions').getAll())) as ActionLogEntry[];
    return {
      records: rows.map((r: { collection: CollectionName; record: BaseEntity }) => ({ collection: r.collection, record: r.record })),
      actions,
    };
  }

  async persist(changes: PersistedChange[], actions: ActionLogEntry[]) {
    const db = await this.db();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['records', 'actions'], 'readwrite');
      const rs = tx.objectStore('records');
      const as = tx.objectStore('actions');
      for (const c of changes) {
        const key = `${c.collection}/${c.id}`;
        if (c.record) rs.put({ key, collection: c.collection, record: c.record });
        else rs.delete(key);
      }
      for (const a of actions) as.put(a);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('tranzacție anulată'));
    });
  }

  async clear() {
    const db = await this.db();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['records', 'actions'], 'readwrite');
      tx.objectStore('records').clear();
      tx.objectStore('actions').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
