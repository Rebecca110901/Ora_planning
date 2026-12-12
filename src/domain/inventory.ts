/** Inventar (opțional): operațiile de adăugare/însumare, folosite de Shopping (bon, cumpărate) și My kitchen. */
import type { Op, Store } from '@/data/store';
import type { InventoryItem, LocalDate } from './types';

export interface InventoryInput { name: string; quantity?: number | null; unit?: string | null; confidence?: InventoryItem['confidence']; expiresOn?: LocalDate | null; /** cumpărat la această dată (bon / cumpărături confirmate) */ bought?: LocalDate | null }

const key = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
const FACT: Record<string, [string, number]> = { g: ['g', 1], gr: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], l: ['ml', 1000], buc: ['buc', 1] };

export function inventoryEnabled(store: Store) {
  return !!store.all('profile')[0]?.kitchen?.inventoryEnabled;
}

export function inventoryUpsertOps(store: Store, items: InventoryInput[]): Op[] {
  const ops: Op[] = [];
  const inv = store.all('inventory').filter((x) => !x.deletedAt);
  type T = { id: string; quantity: number | null; unit: string | null; isNew: boolean; rec?: InventoryItem; bought?: LocalDate | null; purchases?: number; wasOut?: boolean; boughtNow?: boolean };
  const touched = new Map<string, T>();
  for (const it of items) {
    if (!it.name.trim()) continue;
    const k = key(it.name);
    const prev: T | undefined = touched.get(k) ?? (() => {
      const ex = inv.find((x) => key(x.name) === k);
      // un produs obișnuit care se terminase pornește de la zero
      return ex ? { id: ex.id, quantity: ex.out ? 0 : ex.quantity ?? null, unit: ex.unit ?? null, isNew: false, purchases: ex.purchases ?? 0, wasOut: !!ex.out, bought: ex.lastBought ?? null } : undefined;
    })();
    if (!prev) {
      const rec: InventoryItem = { ...store.base('inventory'), name: it.name.trim(), quantity: it.quantity ?? null, unit: it.unit ?? null, confidence: it.confidence ?? 'confirmed', expiresOn: it.expiresOn ?? null, purchases: it.bought ? 1 : 0, lastBought: it.bought ?? null };
      touched.set(k, { id: rec.id, quantity: rec.quantity ?? null, unit: rec.unit ?? null, isNew: true, rec, bought: it.bought ?? null, purchases: rec.purchases });
      continue;
    }
    if (prev.quantity === 0 && prev.wasOut) { prev.unit = it.unit ?? prev.unit; }
    if (it.bought) { if (prev.bought !== it.bought) { prev.purchases = (prev.purchases ?? 0) + 1; prev.bought = it.bought; } prev.boughtNow = true; }
    const a = prev.unit ? FACT[prev.unit.toLowerCase()] : undefined;
    const b = it.unit ? FACT[it.unit.toLowerCase()] : undefined;
    let q: number | null = prev.quantity;
    if (prev.quantity != null && it.quantity != null) {
      if (a && b && a[0] === b[0]) q = (prev.quantity * a[1] + it.quantity * b[1]) / a[1];
      else if ((prev.unit ?? '') === (it.unit ?? '')) q = prev.quantity + it.quantity;
      else q = null; // unități diferite: cantitate necunoscută
    } else if (it.quantity == null) q = prev.quantity == null ? null : prev.quantity;
    touched.set(k, { ...prev, quantity: q != null ? Math.round(q * 100) / 100 : null, rec: prev.rec ? { ...prev.rec, quantity: q } : undefined });
  }
  for (const [, t] of touched) {
    if (t.isNew && t.rec) ops.push({ type: 'put', collection: 'inventory', record: { ...t.rec, quantity: t.quantity } as InventoryItem });
    else ops.push({ type: 'patch', collection: 'inventory', id: t.id, changes: { quantity: t.quantity, confidence: t.quantity == null ? 'unconfirmed' : 'confirmed', ...(t.boughtNow ? { lastBought: t.bought, purchases: t.purchases ?? 1, out: false } : {}) } });
  }
  return ops;
}

/** Produsele de mâncare de pe un bon, cu denumirea uzuală (fără marcă) și cantitatea cumpărată. */
export function receiptInventoryItems(items: { name: string; generic?: string | null; food?: boolean | null; quantity: number | null; unit: string | null }[]) {
  const out = new Map<string, { name: string; quantity: number | null; unit: string | null; raw: string[] }>();
  for (const i of items) {
    if (i.food === false) continue;
    const name = (i.generic || i.name).trim();
    const unit = i.unit ? i.unit.toLowerCase().replace(/^gr$/, 'g').replace(/^bucat[aă]$|^pcs$/, 'buc') : null;
    const k = key(name);
    const cur = out.get(k);
    if (!cur) { out.set(k, { name, quantity: i.quantity, unit, raw: [i.name] }); continue; }
    cur.raw.push(i.name);
    cur.quantity = cur.quantity != null && i.quantity != null && (cur.unit ?? '') === (unit ?? '') ? cur.quantity + i.quantity : cur.quantity ?? i.quantity;
  }
  return [...out.values()];
}

/** Adaugă în inventar (pornește inventarul dacă era oprit) și ține minte ce cumperi de obicei. */
export async function addPurchasesToInventory(store: Store, items: InventoryInput[], date: LocalDate) {
  const ops = inventoryUpsertOps(store, items.map((i) => ({ ...i, bought: date, confidence: 'confirmed' as const })));
  const p = store.all('profile')[0];
  if (p && !p.kitchen?.inventoryEnabled) ops.push({ type: 'patch', collection: 'profile', id: p.id, changes: { kitchen: { ...(p.kitchen ?? {}), inventoryEnabled: true } } });
  if (!ops.length) return null;
  return store.commit({ actor: 'user', kind: 'inventory.receipt', description: `Inventar din bon: ${items.length} produse`, ops });
}

/** „De obicei în casă”: produsele cumpărate de cel puțin două ori. */
export const isStaple = (i: InventoryItem) => (i.purchases ?? 0) >= 2;
