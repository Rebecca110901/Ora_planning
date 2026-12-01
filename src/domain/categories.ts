/**
 * Categorii editabile (personalizare B): redenumire, culoare, ordine, ascundere, adăugare.
 * Categoriile nu se șterg definitiv — se ascund, ca activitățile să-și păstreze legătura.
 */
import type { Actor, Op, Store } from '@/data/store';
import type { Category } from './types';

export const CATEGORY_COLORS = ['softBlue', 'primary', 'lavender', 'sage', 'warmGold', 'dustyRose', 'sea', 'moss', 'clay', 'warning'] as const;

function checkName(store: Store, name: string, exceptId?: string) {
  const n = name.trim();
  if (!n) throw new Error('Numele categoriei nu poate fi gol.');
  if (n.length > 40) throw new Error('Numele e prea lung (max. 40 caractere).');
  if (store.all('categories').some((c) => c.id !== exceptId && c.name.trim().toLowerCase() === n.toLowerCase())) {
    throw new Error('Există deja o categorie cu acest nume.');
  }
  return n;
}

export function sortedCategories(cats: Category[]) {
  return [...cats].sort((a, b) => a.order - b.order);
}

export async function addCategory(store: Store, name: string, color: string, actor: Actor = 'user') {
  const n = checkName(store, name);
  const order = Math.max(-1, ...store.all('categories').map((c) => c.order)) + 1;
  const c: Category = { ...store.base('manual'), name: n, color, icon: 'tag', order };
  return store.commit({ actor, kind: 'category.add', description: `Categorie nouă: ${n}`, ops: [{ type: 'put', collection: 'categories', record: c }] });
}

export async function updateCategory(store: Store, c: Category, changes: Partial<Pick<Category, 'name' | 'color' | 'hidden'>>, actor: Actor = 'user') {
  const ch = { ...changes };
  if (ch.name !== undefined) ch.name = checkName(store, ch.name, c.id);
  // o categorie editată de utilizatoare nu mai e „implicită” (migrările viitoare nu o ating)
  return store.commit({
    actor, kind: 'category.update', description: `Categorie modificată: ${ch.name ?? c.name}`,
    ops: [{ type: 'patch', collection: 'categories', id: c.id, changes: { ...ch, source: 'manual' }, expectedVersion: c.version }],
  });
}

export async function moveCategory(store: Store, c: Category, dir: -1 | 1, actor: Actor = 'user') {
  const list = sortedCategories(store.all('categories'));
  const i = list.findIndex((x) => x.id === c.id);
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  const ops: Op[] = list.map((x, k) => {
    const order = k === i ? j : k === j ? i : k;
    return { type: 'patch', collection: 'categories', id: x.id, changes: { order } };
  });
  return store.commit({ actor, kind: 'category.reorder', description: 'Ordinea categoriilor', ops });
}
