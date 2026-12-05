import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { kitchenProfile, saveKitchenProfile } from './kitchen';
import {
  buildGrocery, excludeFromMenuGrocery, groceryCategory, groceryText, moveMeal, pairedLunch, planWithPairing, removeWithPair, replaceMeal, setServings, shoppingMeals,
  startMenuGrocery, syncMenuGrocery,
} from './menu';
import { detectProtein, filterRecipes, importRecipes, lastCooked, previewRecipeImport, suggest } from './recipes';
import type { Recipe } from './types';

const TZ = 'Europe/Bucharest';
const SEED = JSON.parse(readFileSync(new URL('../data/seedRecipes.json', import.meta.url), 'utf8'));
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
});
const recipes = () => store.all('recipes').filter((r) => !r.deletedAt);
const byTitle = (t: string) => recipes().find((r) => r.title.startsWith(t)) as Recipe;
async function seed() { const p = previewRecipeImport(recipes(), SEED); await importRecipes(store, p.drafts); return p; }
const live = () => store.all('mealPlans').filter((m) => !m.deletedAt);
const menuItems = () => store.all('shoppingItems').filter((i) => !i.deletedAt);

describe('biblioteca de rețete', () => {
  it('importă cele 76 de rețete pe 7 categorii, fără dubluri la reimport', async () => {
    const p = await seed();
    expect(p.drafts).toHaveLength(76);
    expect(p.invalid).toBe(0);
    expect(Object.keys(p.byCategory).sort()).toEqual(['Bowls', 'Breakfast', 'Fresh Salads', 'Italian', 'Oven & Gratin', 'Quick & Modern', 'Traditional']);
    const r = byTitle('Ardei umpluți');
    expect(r).toMatchObject({ category: 'traditional', servings: 4, totalMinutes: 45, pantry: ['sare', 'piper'], externalId: 'ora-recipe-001' });
    expect(r.ingredients[0]).toMatchObject({ name: 'ardei gras', quantity: 800, unit: 'g' });
    expect(r.steps.length).toBeGreaterThan(2);
    expect(r.safety).toContain('74°C');
    const again = previewRecipeImport(recipes(), SEED);
    expect(again.drafts).toHaveLength(0);
    expect(again.duplicates).toHaveLength(76);
    const b = byTitle('Overnight oats');
    expect(b).toMatchObject({ servings: 1, totalMinutes: 5, externalId: 'ora-b01', nutrition: { kcal: 310, protein: 24, carbs: 39, fat: 6 } });
    expect(b.tags).toContain('mic dejun');
    expect(b.category).toBe('breakfast');
    expect(b.notes).toContain('seara');
  });

  it('citește și formatul colecției My Kitchen (name/item/steps)', () => {
    const p = previewRecipeImport(recipes(), { recipes: [{ id: 'x-1', name: 'Test oats', meal_type: 'mic_dejun', servings: 1, time_minutes: 5,
      ingredients: [{ item: 'ovăz', quantity: 30, unit: 'g' }], steps: ['Amestecă.'], nutrition_per_serving_estimate: { kcal: 300, protein_g: 20, carbs_g: 30, fat_g: 5 }, tags: ['birou'], meal_prep_tip: 'Seara.' }] });
    expect(p.drafts[0]).toMatchObject({ title: 'Test oats', totalMinutes: 5, steps: ['Amestecă.'], tags: ['mic dejun', 'birou'], notes: 'Seara.', nutrition: { kcal: 300, protein: 20, carbs: 30, fat: 5 } });
    expect(p.drafts[0].ingredients[0]).toMatchObject({ name: 'ovăz', quantity: 30, unit: 'g' });
  });

  it('filtre: categorie, proteină, timp, favorite', async () => {
    await seed();
    expect(filterRecipes(recipes(), { category: 'italian' }).every((r) => r.category === 'italian')).toBe(true);
    expect(filterRecipes(recipes(), { maxMinutes: 25 }).every((r) => (r.totalMinutes ?? 0) <= 25)).toBe(true);
    const turkey = filterRecipes(recipes(), { protein: 'curcan' });
    expect(turkey.length).toBeGreaterThan(0);
    expect(detectProtein(byTitle('Ardei umpluți'))).toBe('curcan');
    expect(filterRecipes(recipes(), { favorites: true })).toHaveLength(0);
  });
});

describe('meniul: cina devine prânzul de a doua zi', () => {
  it('cina implicit 4 porții, prânzul-pereche apare doar dacă e liber', async () => {
    await seed();
    expect(kitchenProfile(store.all('profile')[0]).dinnerServings).toBe(4);
    const r = byTitle('Ardei umpluți');
    const { meal, paired } = await planWithPairing(store, { date: '2026-12-07', meal: 'cină', recipeId: r.id, servings: 4 }, { tz: TZ });
    expect(paired).toMatchObject({ date: '2026-12-08', meal: 'prânz', recipeId: r.id, leftoverOf: meal.id, servings: 2 });
    // prânzul de marți ocupat → cina de luni nu mai adaugă nimic
    const other = byTitle('Paste');
    await planWithPairing(store, { date: '2026-12-10', meal: 'prânz', recipeId: other.id, servings: 2 }, { tz: TZ });
    const x = await planWithPairing(store, { date: '2026-12-09', meal: 'cină', recipeId: r.id, servings: 4 }, { tz: TZ });
    expect(x.paired).toBeNull();
  });

  it('înlocuirea, mutarea, porțiile și scoaterea iau și prânzul-pereche', async () => {
    await seed();
    const a = byTitle('Ardei umpluți'), b = byTitle('Paste');
    const { meal } = await planWithPairing(store, { date: '2026-12-07', meal: 'cină', recipeId: a.id, servings: 4 }, { tz: TZ });
    await replaceMeal(store, store.get('mealPlans', meal.id)!, b);
    expect(pairedLunch(live(), store.get('mealPlans', meal.id)!)).toMatchObject({ recipeId: b.id, title: b.title });
    await moveMeal(store, store.get('mealPlans', meal.id)!, '2026-12-09', 'cină');
    expect(pairedLunch(live(), store.get('mealPlans', meal.id)!)?.date).toBe('2026-12-10');
    await setServings(store, store.get('mealPlans', meal.id)!, 6);
    expect(pairedLunch(live(), store.get('mealPlans', meal.id)!)?.servings).toBe(3);
    await removeWithPair(store, store.get('mealPlans', meal.id)!);
    expect(live()).toHaveLength(0);
  });

  it('se poate opri împerecherea din Profil', async () => {
    await seed();
    await saveKitchenProfile(store, { pairLunch: false });
    const x = await planWithPairing(store, { date: '2026-12-07', meal: 'cină', recipeId: byTitle('Ardei').id, servings: 4 }, { tz: TZ });
    expect(x.paired).toBeNull();
  });
});

describe('lista de cumpărături din meniu', () => {
  it('însumează ingredientele comune, sare peste cămară și nu dublează prânzul', async () => {
    await seed();
    const a = byTitle('Ardei umpluți');
    await planWithPairing(store, { date: '2026-12-07', meal: 'cină', recipeId: a.id, servings: 4 }, { tz: TZ });
    await planWithPairing(store, { date: '2026-12-09', meal: 'cină', recipeId: a.id, servings: 8 }, { tz: TZ });
    const meals = shoppingMeals(live(), '2026-12-07', '2026-12-13');
    expect(meals).toHaveLength(2); // prânzurile-pereche nu aduc ingrediente
    const lines = buildGrocery(meals, recipes());
    const ardei = lines.find((l) => l.name === 'ardei gras')!;
    expect(ardei.quantity! * (ardei.unit === 'kg' ? 1000 : 1)).toBe(2400); // 800 + 1600
    expect(lines.some((l) => /^(sare|piper)$/.test(l.name))).toBe(false);
    expect(lines.find((l) => l.name === 'passata')?.category).toBe('Cămară');
    expect(groceryCategory('ou')).toBe('Lactate & ouă');
    expect(groceryCategory('mazăre')).toBe('Legume & fructe');
  });

  it('se ține la zi cu meniul și nu readuce ce ai acasă sau ai cumpărat', async () => {
    await seed();
    const a = byTitle('Ardei umpluți'), b = byTitle('Paste');
    const { meal } = await planWithPairing(store, { date: '2026-12-07', meal: 'cină', recipeId: a.id, servings: 4 }, { tz: TZ });
    await startMenuGrocery(store, '2026-12-07', '2026-12-13', ['ceapa']);
    expect(menuItems().some((i) => i.name === 'ardei gras')).toBe(true);
    expect(menuItems().some((i) => i.name === 'ceapă')).toBe(false); // „am acasă”
    // bifez și o mână adăugată manual rămâne
    const orez = menuItems().find((i) => i.name === 'orez')!;
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'shoppingItems', id: orez.id, changes: { checked: true } }] });
    await setServings(store, store.get('mealPlans', meal.id)!, 8);
    await syncMenuGrocery(store);
    expect(menuItems().find((i) => i.name === 'ardei gras')!.quantity).toBe(1.6);
    expect(menuItems().find((i) => i.name === 'orez')!.checked).toBe(true);
    await replaceMeal(store, store.get('mealPlans', meal.id)!, b);
    await syncMenuGrocery(store);
    expect(menuItems().some((i) => i.name === 'ardei gras')).toBe(false);
    expect(menuItems().some((i) => i.name === 'orez' && i.checked)).toBe(true);
    await excludeFromMenuGrocery(store, 'orez');
    expect(kitchenProfile(store.all('profile')[0]).menuGrocery?.excluded).toContain('orez');
    expect(groceryText(menuItems())).toContain('•');
  });
});

describe('Ce gătim?', () => {
  it('evită ce ai gătit recent, respectă timpul și variază proteina', async () => {
    await seed();
    const a = byTitle('Ardei umpluți');
    await planWithPairing(store, { date: '2026-12-06', meal: 'cină', recipeId: a.id, servings: 4 }, { tz: TZ });
    const s = suggest(recipes(), live(), { date: '2026-12-07', maxMinutes: 30 }, 3);
    expect(s).toHaveLength(3);
    expect(s.every((x) => (x.recipe.totalMinutes ?? 0) <= 30)).toBe(true);
    expect(s.some((x) => x.recipe.id === a.id)).toBe(false);
    expect(s.filter((x) => detectProtein(x.recipe) === 'curcan').length).toBeLessThan(3);
    const next = suggest(recipes(), live(), { date: '2026-12-07', maxMinutes: 30, exclude: s.map((x) => x.recipe.id), seed: 1 }, 3);
    expect(next.some((x) => s.some((y) => y.recipe.id === x.recipe.id))).toBe(false);
  });

  it('ultima dată gătită vine din meniu sau din „Am gătit-o azi”', async () => {
    await seed();
    const a = byTitle('Ardei umpluți');
    expect(lastCooked(a, live())).toBeNull();
    const { meal } = await planWithPairing(store, { date: '2026-12-02', meal: 'cină', recipeId: a.id, servings: 4 }, { tz: TZ });
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'mealPlans', id: meal.id, changes: { prepared: true } }] });
    expect(lastCooked(a, live())).toBe('2026-12-02');
  });
});

describe('mic dejun și gustare în meniu', () => {
  it('profilul nou are toate cele patru mese', () => {
    expect(kitchenProfile(store.all('profile')[0]).meals).toEqual(['mic dejun', 'prânz', 'cină', 'gustare']);
  });

  it('profilul vechi primește o singură dată micul dejun și gustarea', async () => {
    await saveKitchenProfile(store, { meals: ['prânz', 'cină'] });
    // simulăm un profil de dinainte de migrare
    (store as unknown as { actions: { idempotencyKey?: string }[] }).actions = (store as unknown as { actions: { idempotencyKey?: string }[] }).actions.filter((a) => a.idempotencyKey !== 'migrate.kitchen.meals.breakfast-snack');
    await ensureDefaults(store);
    expect(kitchenProfile(store.all('profile')[0]).meals).toEqual(['mic dejun', 'prânz', 'cină', 'gustare']);
    // dacă le scoate din Profil, nu revin
    await saveKitchenProfile(store, { meals: ['prânz', 'cină'] });
    await ensureDefaults(store);
    expect(kitchenProfile(store.all('profile')[0]).meals).toEqual(['prânz', 'cină']);
  });

  it('„Ce gătim?” nu propune rețete de mic dejun', async () => {
    await seed();
    const s = suggest(recipes(), [], { date: '2026-12-07', maxMinutes: 120 }, 100);
    expect(s.length).toBeGreaterThan(0);
    expect(s.some((x) => x.recipe.tags.includes('mic dejun'))).toBe(false);
  });
});

describe('categorii noi în Cookbook', () => {
  it('rețetele de mic dejun importate fără categorie primesc «breakfast», cele moderne «modern»', async () => {
    const p = await seed();
    expect(p.drafts.length).toBe(76);
    const ids = recipes().filter((r) => r.category === 'breakfast' || r.category === 'modern').map((r) => r.id);
    // simulăm rețete importate înainte de categoriile noi
    for (const id of ids) await store.commit({ actor: 'user', kind: 'test', description: 't', ops: [{ type: 'patch', collection: 'recipes', id, changes: { category: null } }] });
    await ensureDefaults(store);
    expect(byTitle('Overnight oats').category).toBe('breakfast');
    expect(byTitle('Quesadilla').category).toBe('modern');
    expect(recipes().filter((r) => !r.category)).toHaveLength(0);
  });
});
