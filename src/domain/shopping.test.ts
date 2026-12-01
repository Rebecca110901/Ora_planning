import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { createAccount, ensureFinanceDefaults, monthSummary } from './finance';
import { addItems, addQuantities, clearChecked, confirmReceipt, createList, guessCategory, hashString, listItems, matchReceiptItems, parseReceiptResponse, toggleItem } from './shopping';

let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureFinanceDefaults(store);
});

describe('agregare', () => {
  it('însumează unitățile compatibile și le păstrează separat pe cele incompatibile', async () => {
    expect(addQuantities({ quantity: 500, unit: 'g' }, { quantity: 1, unit: 'kg' })).toEqual({ quantity: 1.5, unit: 'kg' });
    expect(addQuantities({ quantity: 2, unit: 'buc' }, { quantity: 200, unit: 'g' })).toBeNull();
    const l = await createList(store, 'Lidl');
    await addItems(store, l.id, [{ name: 'Roșii', quantity: 500, unit: 'g', origin: { type: 'recipe', refId: 'r1' } }]);
    await addItems(store, l.id, [{ name: 'rosii', quantity: 300, unit: 'g', origin: { type: 'recipe', refId: 'r2' } }, { name: 'Roșii', quantity: 2, unit: 'buc' }]);
    const items = listItems(store.all('shoppingItems'), l.id);
    expect(items).toHaveLength(2);
    const g = items.find((i) => i.unit === 'g')!;
    expect(g.quantity).toBe(800);
    expect(g.origin.map((o) => o.refId)).toEqual(['r1', 'r2']);
    expect(g.category).toBe('Legume & fructe');
  });

  it('bifarea nu creează cheltuială; necumpăratele rămân', async () => {
    const l = await createList(store, 'Casă');
    await addItems(store, l.id, [{ name: 'Detergent' }, { name: 'Burete' }]);
    expect(guessCategory('Detergent rufe')).toBe('Casă & curățenie');
    const [a] = listItems(store.all('shoppingItems'), l.id);
    await toggleItem(store, a);
    expect(store.all('transactions')).toHaveLength(0);
    await clearChecked(store, l.id);
    expect(listItems(store.all('shoppingItems'), l.id)).toHaveLength(1);
  });
});

describe('bon', () => {
  const RESP = 'ok {"merchant":"Lidl","date":"2026-12-01","total":"87,40","items":[{"name":"LAPTE ZUZU 1.5%","quantity":2,"unit":"buc","price":13.98},{"name":"DETERGENT ARIEL","price":45.9},{"name":"","price":3}],"notes":null}';

  it('propunerea se citește defensiv; confirmarea înregistrează o singură tranzacție și blochează dublura', async () => {
    const p = parseReceiptResponse(RESP);
    expect(p.totalMinor).toBe(8740);
    expect(p.items).toHaveLength(2);
    expect(() => parseReceiptResponse('nu pot citi')).toThrow(/manual/);
    const l = await createList(store, 'Cumpărături');
    await addItems(store, l.id, [{ name: 'Lapte' }, { name: 'Detergent' }, { name: 'Pâine' }]);
    const matched = matchReceiptItems(p, listItems(store.all('shoppingItems'), l.id));
    expect(matched.map((m) => m.name).sort()).toEqual(['Detergent', 'Lapte']);
    const acc = await createAccount(store, { name: 'Card', type: 'card', openingBalanceMinor: 100000 });
    const img = 'data:image/jpeg;base64,AAAABBBBCCCC';
    await confirmReceipt(store, { imageUri: img, contentHash: hashString(img), merchant: 'Lidl', date: '2026-12-01', totalMinor: 8740, accountId: acc.id, listId: l.id, matched });
    expect(monthSummary(store.all('transactions'), '2026-12').expense).toBe(8740);
    expect(listItems(store.all('shoppingItems'), l.id).filter((i) => i.checked)).toHaveLength(2);
    await expect(confirmReceipt(store, { imageUri: img, contentHash: hashString(img), merchant: 'Lidl', date: '2026-12-01', totalMinor: 8740, accountId: acc.id, matched: [] })).rejects.toThrow(/deja înregistrat/);
    expect(store.all('transactions')).toHaveLength(1);
  });
});
