/**
 * Previzualizare fără efecte: instrumentele care modifică date rulează pe o copie „în aer”
 * a store-ului. Commit-urile sunt capturate (nu salvate), iar citirile ulterioare din aceeași
 * tură le văd. La confirmare aplicăm exact aceleași commit-uri — ce vezi e ce se face.
 */
import { CommitError, type CommitInput, type Store } from '@/data/store';
import type { BaseEntity, ID } from '../types';

type Overlay = Map<string, Map<ID, BaseEntity | null>>;

export interface DryStore { store: Store; commits: CommitInput[]; take: () => CommitInput[] }

export function dryStore(real: Store): DryStore {
  const overlay: Overlay = new Map();
  let pending: CommitInput[] = [];
  const all: CommitInput[] = [];
  let n = 0;
  const col = (c: string) => { let m = overlay.get(c); if (!m) { m = new Map(); overlay.set(c, m); } return m; };
  const get = (c: string, id: ID): BaseEntity | undefined => {
    const o = overlay.get(c);
    if (o?.has(id)) { const r = o.get(id); return r && !r.deletedAt ? r : undefined; }
    return (real.get as (c: string, id: ID) => BaseEntity | undefined)(c, id);
  };
  const proxy = new Proxy(real, {
    get(target, prop, recv) {
      if (prop === 'all') {
        return (c: string) => {
          const base = (target.all as (c: string) => BaseEntity[])(c);
          const o = overlay.get(c);
          if (!o) return base;
          const out = base.filter((r) => !o.has(r.id));
          for (const r of o.values()) if (r && !r.deletedAt) out.push(r);
          return out;
        };
      }
      if (prop === 'get') return get;
      if (prop === 'commit') {
        return async (input: CommitInput) => {
          if (!input.ops.length) throw new CommitError('Nicio operație de aplicat.', 'invalid');
          const t = new Date().toISOString();
          for (const op of input.ops) {
            if (op.type === 'put') { col(op.collection).set(op.record.id, { ...op.record, updatedAt: t } as BaseEntity); continue; }
            const prev = get(op.collection, op.id) ?? (overlay.get(op.collection)?.get(op.id) ?? null);
            if (!prev) throw new CommitError(`Înregistrarea ${op.collection}/${op.id} nu există.`, 'not_found');
            if (op.type === 'patch') col(op.collection).set(op.id, { ...prev, ...op.changes, updatedAt: t } as BaseEntity);
            else col(op.collection).set(op.id, op.hard ? null : { ...prev, deletedAt: t, updatedAt: t });
          }
          const copy = JSON.parse(JSON.stringify(input)) as CommitInput;
          pending.push(copy); all.push(copy);
          return { id: `dry_${++n}`, at: t, actor: input.actor, kind: input.kind, description: input.description, ops: input.ops } as never;
        };
      }
      const v = Reflect.get(target, prop, recv);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  return { store: proxy, commits: all, take: () => { const x = pending; pending = []; return x; } };
}

/** Aplică întocmai commit-urile previzualizate (actor: Milo, cu acordul ei). */
export async function applyCommits(store: Store, commits: { actor: string; kind: string; description: string; ops: unknown[]; idempotencyKey?: string }[]) {
  const ids: ID[] = [];
  for (const c of commits) {
    const e = await store.commit({ ...(c as CommitInput), actor: 'milo' });
    ids.push(e.id);
  }
  return ids;
}
