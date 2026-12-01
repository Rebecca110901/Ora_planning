import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '@/domain/types';
import { MemoryAdapter } from './adapters/memory';
import { ensureDefaults } from './defaults';
import { loadDemoData } from './demo';
import { CommitError, Store } from './store';

function task(store: Store, title: string, extra: Partial<Task> = {}): Task {
  return { ...store.base('manual'), kind: 'task', title, status: 'planned', isPriority: false, priority: 'none', fixed: false, postponeCount: 0, ...extra };
}

describe('Store', () => {
  let adapter: MemoryAdapter;
  let store: Store;
  beforeEach(async () => {
    adapter = new MemoryAdapter();
    store = new Store(adapter);
    await store.init();
  });

  it('persistă și reîncarcă datele (persistență reală prin adaptor)', async () => {
    const t = task(store, 'Studiu');
    await store.commit({ actor: 'user', kind: 'task.create', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: t }] });
    const reloaded = new Store(adapter);
    await reloaded.init();
    expect(reloaded.get('tasks', t.id)?.title).toBe('Studiu');
    expect(reloaded.history()).toHaveLength(1);
  });

  it('commit atomic: la eșecul salvării nu se schimbă nimic în memorie', async () => {
    adapter.failNext = true;
    const t = task(store, 'A');
    await expect(
      store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: t }] }),
    ).rejects.toMatchObject({ code: 'persist_failed' });
    expect(store.all('tasks')).toHaveLength(0);
    expect(store.history()).toHaveLength(0);
  });

  it('commit atomic: o operație invalidă anulează tot lotul', async () => {
    const t = task(store, 'A');
    await expect(
      store.commit({
        actor: 'user', kind: 'k', description: 'x',
        ops: [{ type: 'put', collection: 'tasks', record: t }, { type: 'patch', collection: 'tasks', id: 'inexistent', changes: {} }],
      }),
    ).rejects.toBeInstanceOf(CommitError);
    expect(store.all('tasks')).toHaveLength(0);
  });

  it('respinge conflictele de versiune', async () => {
    const t = task(store, 'A');
    await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: t }] });
    await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { title: 'B' }, expectedVersion: 1 }] });
    await expect(
      store.commit({ actor: 'milo', kind: 'k', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { title: 'C' }, expectedVersion: 1 }] }),
    ).rejects.toMatchObject({ code: 'version_conflict' });
    expect(store.get('tasks', t.id)?.title).toBe('B');
  });

  it('este idempotent pentru aceeași cheie', async () => {
    const t = task(store, 'A');
    const input = { actor: 'milo' as const, kind: 'task.create', description: 'x', idempotencyKey: 'abc', ops: [{ type: 'put' as const, collection: 'tasks' as const, record: t }] };
    const a = await store.commit(input);
    const b = await store.commit({ ...input, ops: [{ type: 'put', collection: 'tasks', record: task(store, 'Dublură') }] });
    expect(b.id).toBe(a.id);
    expect(store.all('tasks')).toHaveLength(1);
  });

  it('undo restaurează starea anterioară și se înregistrează în jurnal', async () => {
    const t = task(store, 'A');
    await store.commit({ actor: 'user', kind: 'k', description: 'creare', ops: [{ type: 'put', collection: 'tasks', record: t }] });
    const done = await store.commit({ actor: 'milo', kind: 'task.complete', description: 'finalizare', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { status: 'done' } }] });
    await store.undo(done.id);
    expect(store.get('tasks', t.id)?.status).toBe('planned');
    expect(store.history()[0].kind).toBe('undo');
    await expect(store.undo(done.id)).rejects.toBeInstanceOf(CommitError);
  });

  it('undo refuză dacă înregistrarea a fost modificată ulterior', async () => {
    const t = task(store, 'A');
    const c = await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: t }] });
    await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { title: 'B' } }] });
    await expect(store.undo(c.id)).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('undo pentru creare elimină înregistrarea', async () => {
    const t = task(store, 'A');
    const c = await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: t }] });
    await store.undo(c.id);
    expect(store.get('tasks', t.id)).toBeUndefined();
  });

  it('soft delete ascunde, dar păstrează înregistrarea pentru undo', async () => {
    const t = task(store, 'A');
    await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: t }] });
    const d = await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'delete', collection: 'tasks', id: t.id }] });
    expect(store.all('tasks')).toHaveLength(0);
    await store.undo(d.id);
    expect(store.all('tasks')).toHaveLength(1);
  });

  it('configurarea implicită: Cycle refuzat pentru AI, Evening Review la 22:00, plățile interzise', async () => {
    await ensureDefaults(store);
    await ensureDefaults(store);
    expect(store.all('profile')).toHaveLength(1);
    const perm = store.all('permissions')[0];
    expect(perm.aiAccess.cycle).toBe(false);
    expect(perm.autonomy['payment.execute']).toBe('never');
    expect(perm.autonomy['deadline.change_external']).toBe('never');
    expect(store.all('rituals').find((r) => r.kind === 'evening')?.time).toBe('22:00');
  });

  it('datele demo sunt separate și se șterg fără a atinge datele reale', async () => {
    await ensureDefaults(store);
    const real = task(store, 'Real');
    await store.commit({ actor: 'user', kind: 'k', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: real }] });
    await loadDemoData(store);
    expect(store.hasDemoData()).toBe(true);
    expect(store.all('tasks').length).toBeGreaterThan(1);
    await store.removeDemoData();
    expect(store.hasDemoData()).toBe(false);
    expect(store.all('tasks').map((t) => t.title)).toEqual(['Real']);
    expect(store.all('categories').length).toBeGreaterThan(0);
  });
});

import { DEFAULT_CATEGORIES, migrateCategories } from './defaults';
describe('migrarea categoriilor', () => {
  it('redenumește categoriile vechi păstrând legăturile și adaugă categoriile noi', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    await ensureDefaults(store);
    // simulează o instalare veche (v1)
    const profile = store.all('profile')[0];
    const cats = store.all('categories');
    const ops = cats.map((c) => ({ type: 'delete' as const, collection: 'categories' as const, id: c.id, hard: true }));
    await store.commit({ actor: 'system', kind: 'x', description: 'x', ops });
    const old = { ...store.base('system'), name: 'Muncă', color: 'softBlue', icon: 'briefcase', order: 0 };
    await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [
      { type: 'put', collection: 'categories', record: old },
      { type: 'patch', collection: 'profile', id: profile.id, changes: { categoriesVersion: 1 } },
    ] });
    const t = { ...store.base('manual'), kind: 'task', title: 'T', status: 'planned', isPriority: false, priority: 'none', fixed: false, postponeCount: 0, categoryId: old.id };
    await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'put', collection: 'tasks', record: t as never }] });
    await migrateCategories(store);
    await migrateCategories(store);
    const names = store.all('categories').sort((a, b) => a.order - b.order).map((c) => c.name);
    expect(names).toEqual(DEFAULT_CATEGORIES.map((c) => c.name));
    expect(store.get('categories', old.id)?.name).toBe('Profesional');
    expect(store.get('tasks', t.id)?.categoryId).toBe(old.id);
  });
});

import { addCategory, moveCategory, updateCategory } from '@/domain/categories';
describe('categorii editabile', () => {
  it('adaugă, redenumește, ascunde, reordonează; refuză nume goale sau duplicate', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    await ensureDefaults(store);
    await addCategory(store, 'Voluntariat', 'sea');
    await expect(addCategory(store, ' voluntariat ', 'sea')).rejects.toThrow();
    await expect(addCategory(store, '   ', 'sea')).rejects.toThrow();
    const v = store.all('categories').find((c) => c.name === 'Voluntariat')!;
    await updateCategory(store, v, { name: 'Implicare', hidden: true });
    expect(store.get('categories', v.id)).toMatchObject({ name: 'Implicare', hidden: true, source: 'manual' });
    const first = store.all('categories').sort((a, b) => a.order - b.order)[0];
    await moveCategory(store, first, 1);
    expect(store.all('categories').sort((a, b) => a.order - b.order)[1].id).toBe(first.id);
  });
});
