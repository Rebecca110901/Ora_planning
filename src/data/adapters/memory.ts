import type { BaseEntity, CollectionName } from '@/domain/types';
import type { ActionLogEntry, PersistedChange, StorageAdapter } from '../store';

/** Adaptor în memorie — pentru teste. Poate simula eșecuri de salvare. */
export class MemoryAdapter implements StorageAdapter {
  records = new Map<string, { collection: CollectionName; record: BaseEntity }>();
  actions = new Map<string, ActionLogEntry>();
  failNext = false;

  async load() {
    return { records: [...this.records.values()].map((r) => structuredClone(r)), actions: [...this.actions.values()].map((a) => structuredClone(a)) };
  }

  async persist(changes: PersistedChange[], actions: ActionLogEntry[]) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('simulated failure');
    }
    for (const c of changes) {
      const k = `${c.collection}/${c.id}`;
      if (c.record) this.records.set(k, { collection: c.collection, record: structuredClone(c.record) });
      else this.records.delete(k);
    }
    for (const a of actions) this.actions.set(a.id, structuredClone(a));
  }

  async clear() {
    this.records.clear();
    this.actions.clear();
  }
}
