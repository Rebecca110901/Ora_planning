import * as SQLite from 'expo-sqlite';
import type { BaseEntity, CollectionName } from '@/domain/types';
import type { ActionLogEntry, PersistedChange, StorageAdapter } from '../store';

/** Persistență nativă (iOS) — folosită când aplicația rulează ca build nativ. */
export class SqliteAdapter implements StorageAdapter {
  private dbp: Promise<SQLite.SQLiteDatabase> | null = null;

  private db() {
    if (!this.dbp) {
      this.dbp = (async () => {
        const db = await SQLite.openDatabaseAsync('ora.db');
        await db.execAsync(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE IF NOT EXISTS records (
            collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL,
            PRIMARY KEY (collection, id)
          );
          CREATE TABLE IF NOT EXISTS actions (id TEXT PRIMARY KEY NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL);
        `);
        return db;
      })();
    }
    return this.dbp;
  }

  async load() {
    const db = await this.db();
    const rows = await db.getAllAsync<{ collection: string; data: string }>('SELECT collection, data FROM records');
    const acts = await db.getAllAsync<{ data: string }>('SELECT data FROM actions ORDER BY at');
    return {
      records: rows.map((r) => ({ collection: r.collection as CollectionName, record: JSON.parse(r.data) as BaseEntity })),
      actions: acts.map((a) => JSON.parse(a.data) as ActionLogEntry),
    };
  }

  async persist(changes: PersistedChange[], actions: ActionLogEntry[]) {
    const db = await this.db();
    await db.withTransactionAsync(async () => {
      for (const c of changes) {
        if (c.record) {
          await db.runAsync(
            'INSERT OR REPLACE INTO records (collection, id, data, updated_at) VALUES (?, ?, ?, ?)',
            c.collection, c.id, JSON.stringify(c.record), c.record.updatedAt,
          );
        } else {
          await db.runAsync('DELETE FROM records WHERE collection = ? AND id = ?', c.collection, c.id);
        }
      }
      for (const a of actions) {
        await db.runAsync('INSERT OR REPLACE INTO actions (id, at, data) VALUES (?, ?, ?)', a.id, a.at, JSON.stringify(a));
      }
    });
  }

  async clear() {
    const db = await this.db();
    await db.execAsync('DELETE FROM records; DELETE FROM actions;');
  }
}
