import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { addPurchasesToInventory, isStaple, receiptInventoryItems } from './inventory';
import { parseReceiptResponse } from './shopping';

let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); });
const inv = () => store.all('inventory').filter((i) => !i.deletedAt);

describe('inventar din bon', () => {
  const text = JSON.stringify({ merchant: 'Lidl', date: '2026-12-12', total: 84.5, items: [
    { name: 'LAPTE ZUZU 1.5% 1L', generic: 'lapte', food: true, quantity: 2, unit: 'l', price: 15 },
    { name: 'OUA L10 CAMPIE', generic: 'Ouă', food: true, quantity: 10, unit: 'buc', price: 12 },
    { name: 'HARTIE IGIENICA 8R', generic: 'hârtie igienică', food: false, quantity: 1, unit: 'buc', price: 20 },
    { name: 'LAPTE PILOS 1L', generic: 'lapte', food: true, quantity: 1, unit: 'l', price: 6 },
  ] });

  it('păstrează doar mâncarea, cu denumirea uzuală, și însumează același produs', () => {
    const p = parseReceiptResponse(text);
    const xs = receiptInventoryItems(p.items);
    expect(xs.map((x) => [x.name, x.quantity, x.unit])).toEqual([['lapte', 3, 'l'], ['ouă', 10, 'buc']]);
  });

  it('pornește inventarul, ține minte ce cumperi des și ce s-a terminat', async () => {
    const xs = receiptInventoryItems(parseReceiptResponse(text).items);
    await addPurchasesToInventory(store, xs, '2026-12-12');
    expect(store.all('profile')[0].kitchen?.inventoryEnabled).toBe(true);
    expect(inv().find((i) => i.name === 'lapte')).toMatchObject({ quantity: 3, unit: 'l', purchases: 1, lastBought: '2026-12-12' });
    expect(isStaple(inv().find((i) => i.name === 'lapte')!)).toBe(false);
    // al doilea bon → „de obicei în casă”
    await addPurchasesToInventory(store, [{ name: 'lapte', quantity: 1, unit: 'l' }], '2026-12-19');
    const lapte = inv().find((i) => i.name === 'lapte')!;
    expect(lapte).toMatchObject({ quantity: 4, purchases: 2 });
    expect(isStaple(lapte)).toBe(true);
    // același bon de două ori în aceeași zi nu umflă numărul de cumpărări
    await addPurchasesToInventory(store, [{ name: 'lapte', quantity: 1, unit: 'l' }], '2026-12-19');
    expect(inv().find((i) => i.name === 'lapte')!.purchases).toBe(2);
    // s-a terminat → la următorul bon pornește de la zero
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'inventory', id: lapte.id, changes: { out: true, quantity: 0 } }] });
    await addPurchasesToInventory(store, [{ name: 'Lapte', quantity: 2, unit: 'l' }], '2026-12-26');
    expect(inv().find((i) => i.name === 'lapte')).toMatchObject({ quantity: 2, out: false, purchases: 3 });
  });
});
