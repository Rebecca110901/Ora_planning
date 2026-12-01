import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { createRecipe, draftFromImport, ingredientStatus, markPrepared, parseIngredient, planMeal, saveKitchenProfile, scaleIngredients, upsertInventory } from './kitchen';
import { clearChecked, listItems, toggleItem } from './shopping';

const TZ = 'Europe/Bucharest';
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
});

const LASAGNA = ['500 g carne tocată', '250 g foi de lasagna', '2 cepe', '½ linguriță sare', 'Piper după gust', '1 kg roșii (decojite)'];

describe('ingrediente', () => {
  it('parsează rânduri obișnuite', () => {
    expect(parseIngredient('500 g carne tocată')).toMatchObject({ name: 'Carne tocată', quantity: 500, unit: 'g' });
    expect(parseIngredient('½ linguriță sare')).toMatchObject({ name: 'Sare', quantity: 0.5, unit: 'linguriță' });
    expect(parseIngredient('2 cepe')).toMatchObject({ name: 'Cepe', quantity: 2, unit: null });
    expect(parseIngredient('1 kg roșii (decojite)')).toMatchObject({ name: 'Roșii', quantity: 1, unit: 'kg', note: 'decojite' });
    expect(parseIngredient('Piper după gust')).toMatchObject({ name: 'Piper după gust', quantity: null });
  });

  it('porțiile scalează cantitățile, cu unități coerente', () => {
    const ings = LASAGNA.map(parseIngredient);
    const s = scaleIngredients({ servings: 4, ingredients: ings }, 10);
    expect(s[0]).toMatchObject({ quantity: 1.25, unit: 'kg' });
    expect(s[2].quantity).toBe(5);
    expect(s[4].quantity).toBeNull();
    expect(scaleIngredients({ servings: 4, ingredients: ings }, 2)[5]).toMatchObject({ quantity: 500, unit: 'g' });
  });

  it('importul fără ingrediente păstrează linkul și cere completare', async () => {
    const r = await createRecipe(store, draftFromImport('https://instagram.com/p/x', { title: 'Paste cremoase', servings: null, ingredients: [], steps: [], prepMinutes: null, cookMinutes: null, image: null }));
    expect(r.needsCompletion).toBe(true);
    expect(r.sourceUrl).toBe('https://instagram.com/p/x');
    expect(r.ingredients).toHaveLength(0);
  });
});

describe('flux lasagna', () => {
  it('„Vineri vreau lasagna”: meniu, lipsuri în Shopping fără dubluri, timp în Planner, stoc scăzut doar după gătit', async () => {
    await saveKitchenProfile(store, { inventoryEnabled: true, people: 2 });
    const r = await createRecipe(store, { title: 'Lasagna', servings: 4, ingredients: LASAGNA.map(parseIngredient), steps: ['Călește', 'Asamblează', 'Coace'], prepMinutes: 30, cookMinutes: 45, estimatedCostMinor: 8000 });
    await upsertInventory(store, [{ name: 'Cepe', quantity: 5 }, { name: 'Sare', quantity: 500, unit: 'g' }]);
    const st = ingredientStatus(scaleIngredients(r, 4), store.all('inventory'), true);
    expect(st.find((x) => x.ingredient.name === 'Cepe')!.status).toBe('have');
    const res = await planMeal(store, { date: '2026-12-04', meal: 'cină', recipeId: r.id, servings: 4 }, { addMissing: true, cookAt: '18:00', tz: TZ });
    expect(res.added).toBeGreaterThan(0);
    const list = store.all('shoppingLists')[0];
    const before = listItems(store.all('shoppingItems'), list.id).length;
    expect(listItems(store.all('shoppingItems'), list.id).some((i) => i.name === 'Cepe')).toBe(false);
    // a doua planificare însumează, nu dublează
    await planMeal(store, { date: '2026-12-06', meal: 'cină', recipeId: r.id, servings: 2 }, { addMissing: true, tz: TZ });
    const items = listItems(store.all('shoppingItems'), list.id);
    expect(items.length).toBe(before);
    expect(items.find((i) => i.name === 'Carne tocată')).toMatchObject({ quantity: 750, unit: 'g' });
    // timp de gătit în planner
    const cook = store.get('tasks', res.meal.cookTaskId!)!;
    expect(cook.title).toBe('Gătit: Lasagna');
    expect((Date.parse(cook.end!) - Date.parse(cook.start!)) / 60000).toBe(75);
    // stocul nu scade la planificare, doar la „Am gătit”
    expect(store.all('inventory').find((i) => i.name === 'Cepe')!.quantity).toBe(5);
    await markPrepared(store, store.get('mealPlans', res.meal.id)!);
    expect(store.all('inventory').find((i) => i.name === 'Cepe')!.quantity).toBe(3);
    expect(store.get('tasks', cook.id)!.status).toBe('done');
    expect(store.all('transactions')).toHaveLength(0); // costul estimat nu e cheltuială
    // cumpărăturile bifate intră în inventar la „Scoate cumpărate”
    await toggleItem(store, items.find((i) => i.name === 'Carne tocată')!);
    await clearChecked(store, list.id);
    expect(store.all('inventory').find((i) => i.name === 'Carne tocată')).toMatchObject({ quantity: 750, unit: 'g' });
  });
});
