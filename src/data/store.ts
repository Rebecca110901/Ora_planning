/**
 * Stocare locală (local-first). O singură sursă de adevăr pentru toate modulele.
 *
 * Toate modificările trec prin `commit`:
 *  - atomic (toate operațiile sau niciuna),
 *  - verifică versiunea așteptată (concurență optimistă),
 *  - idempotent prin `idempotencyKey`,
 *  - scrie în ActionLog cu before/after → permite undo,
 *  - persistă printr-un adaptor (IndexedDB pe web, SQLite pe iOS, memorie în teste).
 */
import type { BaseEntity, CollectionName, Collections, ID, Instant } from '@/domain/types';
import { newId } from './ids';

export type Actor = 'user' | 'milo' | 'system';

export type Op =
  | { type: 'put'; collection: CollectionName; record: BaseEntity }
  | { type: 'patch'; collection: CollectionName; id: ID; changes: Record<string, unknown>; expectedVersion?: number }
  | { type: 'delete'; collection: CollectionName; id: ID; expectedVersion?: number; hard?: boolean };

export interface ActionLogEntry {
  id: ID;
  at: Instant;
  actor: Actor;
  kind: string; // ex. task.create, task.complete, undo
  description: string;
  idempotencyKey?: string;
  changes: { collection: CollectionName; id: ID; before: BaseEntity | null; after: BaseEntity | null }[];
  undoneBy?: ID | null;
  undoOf?: ID | null;
}

export interface PersistedChange {
  collection: CollectionName;
  id: ID;
  record: BaseEntity | null; // null = ștergere definitivă
}

export interface StorageAdapter {
  load(): Promise<{ records: { collection: CollectionName; record: BaseEntity }[]; actions: ActionLogEntry[] }>;
  persist(changes: PersistedChange[], actions: ActionLogEntry[]): Promise<void>;
  clear(): Promise<void>;
}

export class CommitError extends Error {
  constructor(
    message: string,
    public code: 'not_found' | 'version_conflict' | 'invalid' | 'persist_failed',
  ) {
    super(message);
  }
}

type Listener = (changed: Set<CollectionName>) => void;

export interface CommitInput {
  actor: Actor;
  kind: string;
  description: string;
  ops: Op[];
  idempotencyKey?: string;
}

export class Store {
  private data = new Map<CollectionName, Map<ID, BaseEntity>>();
  private actions: ActionLogEntry[] = [];
  private listeners = new Set<Listener>();
  private queue: Promise<unknown> = Promise.resolve();
  ready = false;
  private lastBase = 0;

  constructor(
    private adapter: StorageAdapter,
    private now: () => Date = () => new Date(),
  ) {}

  async init() {
    const { records, actions } = await this.adapter.load();
    this.data.clear();
    for (const { collection, record } of records) this.col(collection).set(record.id, record);
    this.actions = actions.sort((a, b) => a.at.localeCompare(b.at));
    this.ready = true;
    this.emit(new Set(this.data.keys()));
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(changed: Set<CollectionName>) {
    for (const l of this.listeners) l(changed);
  }

  private col(name: CollectionName) {
    let m = this.data.get(name);
    if (!m) {
      m = new Map();
      this.data.set(name, m);
    }
    return m;
  }

  /** Înregistrări active (fără cele șterse soft). */
  all<K extends CollectionName>(name: K): Collections[K][] {
    return [...this.col(name).values()].filter((r) => !r.deletedAt) as Collections[K][];
  }

  get<K extends CollectionName>(name: K, id: ID): Collections[K] | undefined {
    const r = this.col(name).get(id);
    return r && !r.deletedAt ? (r as Collections[K]) : undefined;
  }

  history(limit = 50): ActionLogEntry[] {
    return this.actions.slice(-limit).reverse();
  }

  /** Moment monoton (nu precede nicio entitate creată deja). */
  tick(now: Date = this.now()): string {
    const ms = Math.max(now.getTime(), this.lastBase + 1);
    this.lastBase = ms;
    return new Date(ms).toISOString();
  }

  /** Creează baza unei entități noi. */
  base(source: BaseEntity['source'], extra?: Partial<BaseEntity>): BaseEntity {
    // ceas monoton: entitățile create în aceeași milisecundă își păstrează ordinea
    const ms = Math.max(this.now().getTime(), this.lastBase + 1);
    this.lastBase = ms;
    const t = new Date(ms).toISOString();
    return { id: newId(), createdAt: t, updatedAt: t, version: 1, deletedAt: null, source, ...extra };
  }

  /** Serializat: commit-urile nu se intercalează. */
  commit(input: CommitInput): Promise<ActionLogEntry> {
    const run = this.queue.then(() => this.doCommit(input));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async doCommit(input: CommitInput): Promise<ActionLogEntry> {
    if (input.idempotencyKey) {
      const existing = this.actions.find((a) => a.idempotencyKey === input.idempotencyKey);
      if (existing) return existing;
    }
    if (input.ops.length === 0) throw new CommitError('Nicio operație de aplicat.', 'invalid');

    const t = this.now().toISOString();
    // Lucrăm pe o copie de lucru; aplicăm în memorie doar după persistare reușită.
    const staged = new Map<string, { collection: CollectionName; id: ID; before: BaseEntity | null; after: BaseEntity | null }>();
    const current = (c: CollectionName, id: ID): BaseEntity | null => {
      const k = `${c}/${id}`;
      if (staged.has(k)) return staged.get(k)!.after;
      return this.col(c).get(id) ?? null;
    };
    const stage = (c: CollectionName, id: ID, after: BaseEntity | null) => {
      const k = `${c}/${id}`;
      const before = staged.has(k) ? staged.get(k)!.before : (this.col(c).get(id) ?? null);
      staged.set(k, { collection: c, id, before, after });
    };

    for (const op of input.ops) {
      if (op.type === 'put') {
        const prev = current(op.collection, op.record.id);
        if (!op.record.id) throw new CommitError('Înregistrare fără id.', 'invalid');
        const record = prev
          ? { ...op.record, createdAt: prev.createdAt, version: prev.version + 1, updatedAt: t }
          : { ...op.record, version: op.record.version || 1, updatedAt: t };
        stage(op.collection, record.id, record);
      } else {
        const prev = current(op.collection, op.id);
        if (!prev || (prev.deletedAt && op.type === 'patch')) {
          throw new CommitError(`Înregistrarea ${op.collection}/${op.id} nu există.`, 'not_found');
        }
        if (op.expectedVersion !== undefined && prev.version !== op.expectedVersion) {
          throw new CommitError(
            `Înregistrarea a fost modificată între timp (v${prev.version}, așteptat v${op.expectedVersion}).`,
            'version_conflict',
          );
        }
        if (op.type === 'patch') {
          const { id: _i, createdAt: _c, version: _v, ...changes } = op.changes as Record<string, unknown>;
          stage(op.collection, op.id, { ...prev, ...changes, version: prev.version + 1, updatedAt: t } as BaseEntity);
        } else if (op.hard) {
          stage(op.collection, op.id, null);
        } else {
          stage(op.collection, op.id, { ...prev, deletedAt: t, version: prev.version + 1, updatedAt: t });
        }
      }
    }

    const entry: ActionLogEntry = {
      id: newId(),
      at: t,
      actor: input.actor,
      kind: input.kind,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      changes: [...staged.values()],
      undoneBy: null,
    };

    const persisted: PersistedChange[] = entry.changes.map((c) => ({ collection: c.collection, id: c.id, record: c.after }));
    try {
      await this.adapter.persist(persisted, [entry]);
    } catch (e) {
      throw new CommitError(`Salvarea a eșuat: ${(e as Error).message}`, 'persist_failed');
    }

    const changed = new Set<CollectionName>();
    for (const c of entry.changes) {
      if (c.after) this.col(c.collection).set(c.id, c.after);
      else this.col(c.collection).delete(c.id);
      changed.add(c.collection);
    }
    this.actions.push(entry);
    this.emit(changed);
    return entry;
  }

  /** Anulează o acțiune: restaurează starea „before”, dacă nimic nu s-a schimbat între timp. */
  async undo(actionId: ID, actor: Actor = 'user'): Promise<ActionLogEntry> {
    const action = this.actions.find((a) => a.id === actionId);
    if (!action) throw new CommitError('Acțiunea nu există în jurnal.', 'not_found');
    if (action.undoneBy) throw new CommitError('Acțiunea a fost deja anulată.', 'invalid');

    const ops: Op[] = [];
    for (const c of action.changes) {
      const now = this.col(c.collection).get(c.id) ?? null;
      if ((now?.version ?? null) !== (c.after?.version ?? null)) {
        throw new CommitError(
          'Nu pot anula: înregistrarea a fost modificată după această acțiune. Anulează mai întâi modificările ulterioare.',
          'version_conflict',
        );
      }
      if (c.before) ops.push({ type: 'put', collection: c.collection, record: { ...c.before, deletedAt: c.before.deletedAt ?? null } });
      else ops.push({ type: 'delete', collection: c.collection, id: c.id, hard: true });
    }
    const undoEntry = await this.commit({ actor, kind: 'undo', description: `Anulat: ${action.description}`, ops });
    undoEntry.undoOf = action.id;
    action.undoneBy = undoEntry.id;
    await this.adapter.persist([], [action, undoEntry]);
    return undoEntry;
  }

  /**
   * Șterge definitiv istoricul (valorile vechi din jurnal) pentru colecțiile date — folosit la ștergerea
   * datelor sensibile, ca să nu rămână copii în jurnalul de acțiuni. Acțiunile respective nu mai pot fi anulate.
   */
  async purgeHistory(collections: CollectionName[]) {
    const set = new Set(collections);
    const touched: ActionLogEntry[] = [];
    for (const a of this.actions) {
      if (!a.changes.some((c) => set.has(c.collection))) continue;
      a.changes = a.changes.map((c) => (set.has(c.collection) ? { ...c, before: null, after: null } : c));
      if (a.changes.every((c) => set.has(c.collection))) {
        a.description = 'Înregistrare privată (ștearsă)';
        a.undoneBy = a.undoneBy ?? 'purged';
      }
      touched.push(a);
    }
    if (touched.length) await this.adapter.persist([], touched);
    return touched.length;
  }

  /** Șterge doar datele demo (sintetice), fără a atinge datele reale. */
  async removeDemoData(): Promise<number> {
    const ops: Op[] = [];
    for (const [collection, m] of this.data) {
      for (const r of m.values()) if (r.isDemo) ops.push({ type: 'delete', collection, id: r.id, hard: true });
    }
    if (ops.length === 0) return 0;
    await this.commit({ actor: 'user', kind: 'demo.remove', description: 'Datele demo au fost șterse', ops });
    return ops.length;
  }

  hasDemoData(): boolean {
    for (const m of this.data.values()) for (const r of m.values()) if (r.isDemo) return true;
    return false;
  }

  /** Toate înregistrările (inclusiv cele șterse soft), pentru backup. */
  exportRecords(exclude: readonly CollectionName[] = []): { collection: CollectionName; record: BaseEntity }[] {
    const out: { collection: CollectionName; record: BaseEntity }[] = [];
    for (const [collection, m] of this.data) {
      if (exclude.includes(collection)) continue;
      for (const record of m.values()) out.push({ collection, record });
    }
    return out;
  }

  /** Restaurare din backup: înlocuiește datele locale (cele excluse din backup rămân neatinse). */
  async restoreRecords(records: { collection: CollectionName; record: BaseEntity }[], keep: readonly CollectionName[] = []) {
    const kept = this.exportRecords().filter((r) => keep.includes(r.collection));
    await this.adapter.clear();
    const all = [...records.filter((r) => !keep.includes(r.collection)), ...kept];
    await this.adapter.persist(all.map((r) => ({ collection: r.collection, id: r.record.id, record: r.record })), []);
    this.data.clear();
    this.actions = [];
    for (const { collection, record } of all) this.col(collection).set(record.id, record);
    this.emit(new Set(this.data.keys()));
  }

  async resetAll() {
    await this.adapter.clear();
    this.data.clear();
    this.actions = [];
    this.emit(new Set());
  }
}
