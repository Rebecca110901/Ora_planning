/**
 * Meal Planner + Smart Grocery List.
 * - Cina se gătește implicit pentru 4 porții și devine automat prânzul zilei următoare (masa-pereche
 *   nu aduce ingrediente în plus).
 * - Mutarea / înlocuirea / schimbarea porțiilor cinei se propagă la prânzul-pereche.
 * - Lista din meniu însumează ingredientele comune, sare condimentele de cămară și ce ai acasă,
 *   se grupează pe raft și se ține la zi când schimbi meniul (doar produsele ei, nebifate).
 */
import type { Op, Store } from '@/data/store';
import { kitchenProfile, planMeal, removeMeal, saveKitchenProfile, scaleIngredients } from './kitchen';
import { addQuantities, defaultList, guessCategory, itemKey } from './shopping';
import { addDays } from './time';
import type { ID, Ingredient, LocalDate, MealPlan, Recipe, ShoppingItem } from './types';

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);
export const LUNCH = 'prânz';
export const DINNER = 'cină';

export function pairedLunch(meals: MealPlan[], dinner: MealPlan) {
  return live(meals).find((m) => m.leftoverOf === dinner.id) ?? null;
}

export function defaultServings(store: Store, meal: string) {
  const k = kitchenProfile(store.all('profile')[0]);
  return meal === DINNER ? k.dinnerServings ?? 4 : k.people;
}

/** Planifică o masă; la cină adaugă (dacă slotul e liber) prânzul de a doua zi din aceleași porții. */
export async function planWithPairing(store: Store, d: { date: LocalDate; meal: string; recipeId?: ID | null; title?: string; servings: number }, opts: { addMissing?: boolean; cookAt?: string | null; tz: string }) {
  const res = await planMeal(store, d, opts);
  const k = kitchenProfile(store.all('profile')[0]);
  let paired: MealPlan | null = null;
  if (d.meal === DINNER && k.pairLunch !== false) {
    const next = addDays(d.date, 1);
    const busy = live(store.all('mealPlans')).some((m) => m.date === next && m.meal === LUNCH);
    if (!busy) {
      paired = { ...store.base('meal_plan'), date: next, meal: LUNCH, recipeId: res.meal.recipeId ?? null, title: res.meal.title, servings: Math.max(1, Math.round(d.servings / 2)), cookTaskId: null, prepared: false, leftoverOf: res.meal.id };
      await store.commit({ actor: 'user', kind: 'meal.pair', description: `Prânz din cina de ieri: ${res.meal.title}`, ops: [{ type: 'put', collection: 'mealPlans', record: paired }] });
    }
  }
  return { ...res, paired };
}

/** Înlocuiește rețeta (și la prânzul-pereche). */
export function replaceMeal(store: Store, m: MealPlan, r: Recipe | null, title?: string) {
  const ops: Op[] = [{ type: 'patch', collection: 'mealPlans', id: m.id, changes: { recipeId: r?.id ?? null, title: r?.title ?? title ?? m.title } }];
  const p = pairedLunch(store.all('mealPlans'), m);
  if (p && !p.prepared) ops.push({ type: 'patch', collection: 'mealPlans', id: p.id, changes: { recipeId: r?.id ?? null, title: r?.title ?? title ?? p.title } });
  if (m.cookTaskId) {
    const t = store.get('tasks', m.cookTaskId);
    if (t && !t.deletedAt && t.status !== 'done') ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { title: `Gătit: ${r?.title ?? title ?? m.title}` } });
  }
  return store.commit({ actor: 'user', kind: 'meal.replace', description: `Înlocuit cu: ${r?.title ?? title}`, ops });
}

/** Mută o masă (cina își ia prânzul-pereche cu ea, pe ziua de după). */
export function moveMeal(store: Store, m: MealPlan, date: LocalDate, meal: string) {
  const ops: Op[] = [{ type: 'patch', collection: 'mealPlans', id: m.id, changes: { date, meal } }];
  const p = pairedLunch(store.all('mealPlans'), m);
  if (p && !p.prepared) {
    if (meal === DINNER) ops.push({ type: 'patch', collection: 'mealPlans', id: p.id, changes: { date: addDays(date, 1) } });
    else ops.push({ type: 'delete', collection: 'mealPlans', id: p.id });
  }
  if (m.cookTaskId) {
    const t = store.get('tasks', m.cookTaskId);
    if (t && !t.deletedAt && t.status !== 'done') ops.push({ type: 'delete', collection: 'tasks', id: t.id }, { type: 'patch', collection: 'mealPlans', id: m.id, changes: { date, meal, cookTaskId: null } });
  }
  return store.commit({ actor: 'user', kind: 'meal.move', description: `Mutat: ${m.title} → ${date}, ${meal}`, ops });
}

export function setServings(store: Store, m: MealPlan, servings: number) {
  if (servings < 1 || servings > 50) throw new Error('Porții între 1 și 50.');
  const ops: Op[] = [{ type: 'patch', collection: 'mealPlans', id: m.id, changes: { servings } }];
  const p = pairedLunch(store.all('mealPlans'), m);
  if (p) ops.push({ type: 'patch', collection: 'mealPlans', id: p.id, changes: { servings: Math.max(1, Math.round(servings / 2)) } });
  return store.commit({ actor: 'user', kind: 'meal.servings', description: `${m.title}: ${servings} porții`, ops });
}

/** Scoate o masă; la cină dispare și prânzul-pereche negătit. */
export async function removeWithPair(store: Store, m: MealPlan) {
  const p = pairedLunch(store.all('mealPlans'), m);
  await removeMeal(store, m);
  if (p && !p.prepared) await store.commit({ actor: 'user', kind: 'meal.remove', description: `Scos și prânzul: ${p.title}`, ops: [{ type: 'delete', collection: 'mealPlans', id: p.id }] });
}

/* ---------- Smart Grocery List ---------- */

const CATEGORY_OVERRIDES: [RegExp, string][] = [
  [/^ou(a|ă)?$|^oua$/, 'Lactate & ouă'],
  [/passata|pesmet|mustar|muștar|arborio|supa de legume|supă de legume|bulion/, 'Cămară'],
  [/mazare|mazăre/, 'Legume & fructe'],
  [/creveti|creveți/, 'Carne & pește'],
];
export function groceryCategory(name: string) {
  const f = name.toLowerCase();
  const n = f.normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const [re, cat] of CATEGORY_OVERRIDES) if (re.test(f) || re.test(n)) return cat;
  return guessCategory(name);
}

export interface GroceryLine { key: string; name: string; quantity: number | null; unit: string | null; category: string; from: string[] }

/** Mesele care aduc ingrediente: au rețetă, nu sunt gătite și nu sunt prânzuri din cina de ieri. */
export function shoppingMeals(meals: MealPlan[], from: LocalDate, to: LocalDate) {
  return live(meals).filter((m) => m.recipeId && !m.prepared && !m.leftoverOf && m.date >= from && m.date <= to);
}

export function buildGrocery(meals: MealPlan[], recipes: Recipe[]): GroceryLine[] {
  const byKey = new Map<string, GroceryLine>();
  const extra: GroceryLine[] = [];
  for (const m of meals) {
    const r = recipes.find((x) => x.id === m.recipeId && !x.deletedAt);
    if (!r) continue;
    const pantry = new Set((r.pantry ?? []).map(itemKey));
    for (const i of scaleIngredients(r, m.servings) as Ingredient[]) {
      const key = itemKey(i.name);
      if (pantry.has(key)) continue;
      const cur = byKey.get(key);
      if (!cur) { byKey.set(key, { key, name: i.name, quantity: i.quantity, unit: i.unit, category: groceryCategory(i.name), from: [r.title] }); continue; }
      const sum = addQuantities(cur, i);
      if (sum) { cur.quantity = sum.quantity; cur.unit = sum.unit; if (!cur.from.includes(r.title)) cur.from.push(r.title); }
      else extra.push({ key: `${key}#${extra.length}`, name: i.name, quantity: i.quantity, unit: i.unit, category: groceryCategory(i.name), from: [r.title] });
    }
  }
  return [...byKey.values(), ...extra].sort((a, b) => a.category.localeCompare(b.category, 'ro') || a.name.localeCompare(b.name, 'ro'));
}

export const MENU_REF = 'menu';
const isMenuItem = (i: ShoppingItem) => i.origin.some((o) => o.type === 'meal_plan' && o.refId === MENU_REF);

/**
 * Ține lista la zi cu meniul: adaugă ce lipsește, actualizează cantitățile produselor din meniu
 * nebifate și le scoate pe cele care nu mai sunt în meniu. Produsele bifate sau adăugate manual
 * rămân neatinse; ce ai marcat „am acasă” nu revine.
 */
export async function syncMenuGrocery(store: Store) {
  const k = kitchenProfile(store.all('profile')[0]);
  const g = k.menuGrocery;
  if (!g?.enabled) return { added: 0, updated: 0, removed: 0 };
  const lines = buildGrocery(shoppingMeals(store.all('mealPlans'), g.from, g.to), store.all('recipes'));
  const want = lines.filter((l) => !g.excluded.includes(l.key.split('#')[0]));
  const list = await defaultList(store);
  const items = live(store.all('shoppingItems')).filter((i) => i.listId === list.id);
  const ops: Op[] = [];
  let added = 0, updated = 0, removed = 0;
  const wantKeys = new Set(want.map((l) => l.key));
  for (const it of items.filter(isMenuItem)) {
    const k2 = itemKey(it.name);
    const line = want.find((l) => l.key === k2) ?? want.find((l) => l.key.startsWith(`${k2}#`) && l.unit === it.unit);
    if (!line) { if (!it.checked) { ops.push({ type: 'delete', collection: 'shoppingItems', id: it.id }); removed++; } continue; }
    wantKeys.delete(line.key);
    if (!it.checked && (it.quantity !== line.quantity || it.unit !== line.unit)) { ops.push({ type: 'patch', collection: 'shoppingItems', id: it.id, changes: { quantity: line.quantity, unit: line.unit, note: line.from.join(', ') } }); updated++; }
  }
  for (const l of want.filter((x) => wantKeys.has(x.key))) {
    const base = l.key.split('#')[0];
    if (items.some((i) => !isMenuItem(i) && itemKey(i.name) === base && !i.checked)) continue; // îl ai deja pe listă, pus de tine
    const rec: ShoppingItem = { ...store.base('meal_plan'), listId: list.id, name: l.name, quantity: l.quantity, unit: l.unit, category: l.category, note: l.from.join(', '), checked: false, origin: [{ type: 'meal_plan', refId: MENU_REF }] };
    ops.push({ type: 'put', collection: 'shoppingItems', record: rec });
    added++;
  }
  if (ops.length) await store.commit({ actor: 'system', kind: 'shopping.menu', description: `Lista din meniu actualizată (+${added}, ~${updated}, −${removed})`, ops });
  return { added, updated, removed };
}

export async function startMenuGrocery(store: Store, from: LocalDate, to: LocalDate, excluded: string[]) {
  await saveKitchenProfile(store, { menuGrocery: { enabled: true, from, to, excluded } });
  return syncMenuGrocery(store);
}

export async function stopMenuGrocery(store: Store) {
  const k = kitchenProfile(store.all('profile')[0]);
  if (k.menuGrocery) await saveKitchenProfile(store, { menuGrocery: { ...k.menuGrocery, enabled: false } });
}

/** „Am acasă”, cumpărat sau șters din listă: nu mai revine la următoarea actualizare. */
export async function excludeFromMenuGrocery(store: Store, names: string | string[]) {
  const k = kitchenProfile(store.all('profile')[0]);
  if (!k.menuGrocery) return;
  const keys = (Array.isArray(names) ? names : [names]).map(itemKey).filter((x) => !k.menuGrocery!.excluded.includes(x));
  if (keys.length) await saveKitchenProfile(store, { menuGrocery: { ...k.menuGrocery, excluded: [...new Set([...k.menuGrocery.excluded, ...keys])] } });
}

export function isMenuGroceryItem(i: ShoppingItem) { return isMenuItem(i); }

export function groceryText(items: { name: string; quantity?: number | null; unit?: string | null; category?: string; checked?: boolean }[]) {
  const groups = new Map<string, string[]>();
  for (const i of items.filter((x) => !x.checked)) {
    const q = i.quantity != null ? `${new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format(i.quantity)}${i.unit ? ` ${i.unit}` : ''} ` : '';
    const c = i.category ?? 'Altele';
    groups.set(c, [...(groups.get(c) ?? []), `• ${q}${i.name}`]);
  }
  return [...groups].map(([c, xs]) => `${c}\n${xs.join('\n')}`).join('\n\n');
}
