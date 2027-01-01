/**
 * My kitchen (spec cap. 8): rețete, meniu, inventar opțional.
 * Reguli: ajustarea porțiilor recalculează cantitățile; lista de cumpărături nu primește dubluri;
 * costul estimat nu devine cheltuială fără confirmare; stocul nu scade pentru o masă doar planificată —
 * doar după „Am gătit”; timpul de gătit apare în Planner doar la cerere.
 */
import { newId } from '@/data/ids';
import type { Actor, Op, Store } from '@/data/store';
import { inventoryUpsertOps, type InventoryInput } from './inventory';
import { addItemsOps, defaultList, itemKey, normUnit, type ItemDraft } from './shopping';
import { localToInstant } from './time';
import type { ID, Ingredient, InventoryItem, KitchenProfile, LocalDate, MealPlan, Recipe, Task } from './types';

export const DEFAULT_KITCHEN: KitchenProfile = {
  people: 1, meals: ['mic dejun', 'prânz', 'cină', 'gustare'], exclusions: [], preferences: [], allergies: [], weeklyBudgetMinor: null, stores: [],
  maxCookMinutesWeekday: 45, maxCookMinutesWeekend: 90, appliances: ['plită', 'cuptor'], leftovers: false, varietyDays: 7, inventoryEnabled: false,
  cookTimes: { 'mic dejun': '08:00', 'prânz': '12:30', 'cină': '18:30', gustare: '16:00' },
  dinnerServings: 4, pairLunch: true, menuGrocery: null,
};

export function kitchenProfile(p: { kitchen?: KitchenProfile }): KitchenProfile {
  return { ...DEFAULT_KITCHEN, ...(p.kitchen ?? {}), cookTimes: { ...DEFAULT_KITCHEN.cookTimes, ...(p.kitchen?.cookTimes ?? {}) } };
}

export async function saveKitchenProfile(store: Store, k: Partial<KitchenProfile>) {
  const p = store.all('profile')[0];
  const next = { ...kitchenProfile(p), ...k };
  if (next.people < 1 || next.people > 20) throw new Error('Numărul de persoane trebuie să fie între 1 și 20.');
  return store.commit({ actor: 'user', kind: 'kitchen.profile', description: 'Profil alimentar actualizat', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { kitchen: next } }] });
}

/* ---------- Ingrediente ---------- */

const FRAC: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const UNITS = ['kg', 'g', 'gr', 'l', 'ml', 'buc', 'bucăți', 'bucata', 'bucată', 'lingură', 'linguri', 'linguriță', 'lingurițe', 'cană', 'căni', 'cană', 'pachet', 'pachete', 'conservă', 'conserve', 'cățel', 'căței', 'felie', 'felii', 'legătură', 'praf', 'tbsp', 'tsp', 'cup', 'cups', 'oz', 'lb'];

/** „200 g făină”, „2 ouă”, „½ linguriță sare”, „sare după gust” → ingredient. */
export function parseIngredient(line: string): Ingredient {
  let s = line.trim().replace(/^[-•*]\s*/, '');
  let quantity: number | null = null;
  const m = /^(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[½¼¾⅓⅔])\s*/.exec(s);
  if (m) {
    const raw = m[1];
    quantity = FRAC[raw] ?? (raw.includes('/') ? Number(raw.split('/')[0]) / Number(raw.split('/')[1]) : Number(raw.replace(',', '.')));
    s = s.slice(m[0].length);
    const f = /^([½¼¾⅓⅔])\s*/.exec(s);
    if (f) { quantity += FRAC[f[1]]; s = s.slice(f[0].length); }
  }
  let unit: string | null = null;
  const um = new RegExp(`^(${UNITS.join('|')})\\.?(?=\\s|$)`, 'i').exec(s);
  if (um && quantity != null) { unit = um[1].toLowerCase().replace(/^gr$/, 'g'); s = s.slice(um[0].length).trim(); }
  s = s.replace(/^de\s+/i, '').trim();
  const note = /\(([^)]+)\)/.exec(s)?.[1];
  const name = s.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  return { id: newId(), name: name ? name.charAt(0).toLocaleUpperCase('ro-RO') + name.slice(1) : line.trim(), quantity: quantity != null && Number.isFinite(quantity) ? Math.round(quantity * 100) / 100 : null, unit, note };
}

export function fmtIngredient(i: Pick<Ingredient, 'quantity' | 'unit' | 'name'>) {
  const q = i.quantity != null ? new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format(i.quantity) : '';
  return [q, i.unit, i.name].filter(Boolean).join(' ');
}

/** Ajustarea porțiilor: cantitățile se scalează proporțional; ingredientele fără cantitate rămân așa. */
export function scaleIngredients(r: Pick<Recipe, 'servings' | 'ingredients'>, servings: number): Ingredient[] {
  const f = servings / Math.max(1, r.servings);
  return r.ingredients.map((i) => {
    if (i.quantity == null) return i;
    let q = i.quantity * f;
    let unit = i.unit;
    const u = normUnit(unit);
    if (u && u.base !== 'buc') {
      const base = q * u.factor;
      if (base >= 1000 && u.factor === 1) { q = base / 1000; unit = u.base === 'g' ? 'kg' : 'l'; }
      else if (base < 1000 && u.factor === 1000) { q = base; unit = u.base; }
    }
    const round = unit && /^(buc|bucăți|ou)/i.test(unit) ? Math.max(1, Math.round(q * 2) / 2) : Math.round(q * 100) / 100;
    return { ...i, quantity: round, unit };
  });
}

/* ---------- Inventar ---------- */

export function inventoryMatch(inv: InventoryItem[], name: string) {
  const k = itemKey(name);
  return inv.filter((x) => !x.deletedAt).find((x) => { const ik = itemKey(x.name); return ik === k || k.includes(ik) || ik.includes(k); });
}

/**
 * Ce lipsește pentru o rețetă: fără inventar activ, totul e „de verificat” (nu presupunem că ai);
 * cu inventar, comparăm cantitățile când unitățile se potrivesc; stocul neconfirmat e marcat ca atare.
 */
export function ingredientStatus(ings: Ingredient[], inv: InventoryItem[], enabled: boolean) {
  return ings.map((i) => {
    if (!enabled) return { ingredient: i, status: 'unknown' as const };
    const have = inventoryMatch(inv, i.name);
    if (!have) return { ingredient: i, status: 'missing' as const };
    if (have.confidence === 'unconfirmed') return { ingredient: i, status: 'unconfirmed' as const, have };
    if (i.quantity == null || have.quantity == null) return { ingredient: i, status: 'have' as const, have };
    const a = normUnit(i.unit), b = normUnit(have.unit);
    if (a && b && a.base === b.base) return { ingredient: i, status: have.quantity * b.factor >= i.quantity * a.factor ? 'have' as const : 'missing' as const, have };
    return { ingredient: i, status: 'have' as const, have };
  });
}

export async function upsertInventory(store: Store, items: InventoryInput[], actor: Actor = 'user') {
  const ops = inventoryUpsertOps(store, items);
  if (!ops.length) return null;
  return store.commit({ actor, kind: 'inventory.update', description: `Inventar: ${items.length} produse`, ops });
}

export async function setInventoryItem(store: Store, it: InventoryItem, changes: Partial<InventoryItem>) {
  return store.commit({ actor: 'user', kind: 'inventory.edit', description: `Inventar: ${changes.name ?? it.name}`, ops: [{ type: 'patch', collection: 'inventory', id: it.id, changes: { ...changes, confidence: 'confirmed' } }] });
}

export async function removeInventoryItem(store: Store, it: InventoryItem) {
  return store.commit({ actor: 'user', kind: 'inventory.delete', description: `Scos din inventar: ${it.name}`, ops: [{ type: 'delete', collection: 'inventory', id: it.id }] });
}

/* ---------- Rețete ---------- */

export interface RecipeDraft {
  title: string;
  servings: number;
  ingredients: Ingredient[];
  steps: string[];
  prepMinutes?: number;
  cookMinutes?: number;
  estimatedCostMinor?: number | null;
  tags?: string[];
  sourceUrl?: string | null;
  imageUri?: string | null;
  illustration?: string | null;
  notes?: string;
  rating?: number | null;
  category?: Recipe['category'];
  protein?: string | null;
  totalMinutes?: number | null;
  pantry?: string[];
  storage?: string | null;
  safety?: string | null;
  nutrition?: Recipe['nutrition'];
  favorite?: boolean;
  externalId?: string | null;
}

const extras = (d: RecipeDraft) => ({
  category: d.category ?? null, protein: d.protein?.trim() || null, totalMinutes: d.totalMinutes ?? null,
  pantry: (d.pantry ?? []).map((x) => x.trim()).filter(Boolean), storage: d.storage?.trim() || null, safety: d.safety?.trim() || null,
  nutrition: d.nutrition && Object.values(d.nutrition).some((v) => v != null) ? d.nutrition : null,
});

export function validateRecipe(d: RecipeDraft) {
  if (!d.title.trim()) return 'Scrie numele rețetei.';
  if (!Number.isFinite(d.servings) || d.servings < 1 || d.servings > 50) return 'Porțiile trebuie să fie între 1 și 50.';
  if (d.sourceUrl && !/^https?:\/\//i.test(d.sourceUrl)) return 'Linkul trebuie să înceapă cu http.';
  return null;
}

export async function createRecipe(store: Store, d: RecipeDraft, actor: Actor = 'user') {
  const err = validateRecipe(d);
  if (err) throw new Error(err);
  const r: Recipe = {
    ...store.base(actor === 'milo' ? 'milo' : d.sourceUrl ? 'import' : 'manual'), title: d.title.trim(), servings: d.servings, ingredients: d.ingredients.filter((i) => i.name.trim()),
    steps: d.steps.map((s) => s.trim()).filter(Boolean), prepMinutes: d.prepMinutes, cookMinutes: d.cookMinutes, estimatedCostMinor: d.estimatedCostMinor ?? null, currency: 'RON',
    imageUri: d.imageUri ?? null, sourceUrl: d.sourceUrl ?? null, tags: [...new Set((d.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))], rating: d.rating ?? null, notes: d.notes,
    needsCompletion: !d.ingredients.length || !d.steps.length, ...(d.illustration !== undefined ? { illustration: d.illustration } : {}),
    ...extras(d), favorite: !!d.favorite, externalId: d.externalId ?? null, lastCookedOn: null,
  };
  await store.commit({ actor, kind: 'recipe.create', description: `Rețetă: ${r.title}`, ops: [{ type: 'put', collection: 'recipes', record: r }] });
  return r;
}

export async function updateRecipe(store: Store, r: Recipe, d: RecipeDraft) {
  const err = validateRecipe(d);
  if (err) throw new Error(err);
  const ingredients = d.ingredients.filter((i) => i.name.trim());
  const steps = d.steps.map((s) => s.trim()).filter(Boolean);
  return store.commit({ actor: 'user', kind: 'recipe.update', description: `Rețetă modificată: ${d.title}`, ops: [{ type: 'patch', collection: 'recipes', id: r.id, changes: {
    title: d.title.trim(), servings: d.servings, ingredients, steps, prepMinutes: d.prepMinutes, cookMinutes: d.cookMinutes, estimatedCostMinor: d.estimatedCostMinor ?? null,
    tags: [...new Set((d.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))], sourceUrl: d.sourceUrl ?? null, imageUri: d.imageUri !== undefined ? d.imageUri : r.imageUri ?? null, ...(d.illustration !== undefined ? { illustration: d.illustration } : {}), notes: d.notes, rating: d.rating ?? r.rating ?? null,
    needsCompletion: !ingredients.length || !steps.length,
    ...extras(d),
  } }] });
}

export async function deleteRecipe(store: Store, r: Recipe) {
  const ops: Op[] = [{ type: 'delete', collection: 'recipes', id: r.id }];
  for (const m of store.all('mealPlans').filter((x) => x.recipeId === r.id && !x.deletedAt && !x.prepared)) ops.push({ type: 'patch', collection: 'mealPlans', id: m.id, changes: { recipeId: null, title: r.title } });
  return store.commit({ actor: 'user', kind: 'recipe.delete', description: `Rețetă ștearsă: ${r.title}`, ops });
}

export function recipeMinutes(r: Pick<Recipe, 'prepMinutes' | 'cookMinutes'> & { totalMinutes?: number | null }) {
  return r.totalMinutes ?? (r.prepMinutes ?? 0) + (r.cookMinutes ?? 0);
}

export function mealCost(m: Pick<MealPlan, 'servings' | 'recipeId'>, recipes: Recipe[]) {
  const r = m.recipeId ? recipes.find((x) => x.id === m.recipeId) : undefined;
  if (!r || r.estimatedCostMinor == null) return null;
  return Math.round(r.estimatedCostMinor * (m.servings / Math.max(1, r.servings)));
}

/* ---------- Meniu ---------- */

export interface MealDraft {
  date: LocalDate;
  meal: string;
  recipeId?: ID | null;
  title?: string;
  servings: number;
}

export async function planMeal(store: Store, d: MealDraft, opts: { addMissing?: boolean; cookAt?: string | null; tz: string } , actor: Actor = 'user') {
  if (!d.recipeId && !d.title?.trim()) throw new Error('Alege o rețetă sau scrie ce mănânci.');
  if (d.servings < 1 || d.servings > 50) throw new Error('Porții între 1 și 50.');
  const r = d.recipeId ? store.get('recipes', d.recipeId) : undefined;
  if (d.recipeId && (!r || r.deletedAt)) throw new Error('Rețeta nu există.');
  const ops: Op[] = [];
  const meal: MealPlan = { ...store.base(actor === 'milo' ? 'milo' : 'manual'), date: d.date, meal: d.meal, recipeId: d.recipeId ?? null, title: d.title?.trim() || r?.title, servings: d.servings, cookTaskId: null, prepared: false };
  let added = 0, merged = 0;
  if (opts.cookAt) {
    const minutes = Math.max(15, r ? recipeMinutes(r) || 45 : 45);
    const start = localToInstant(d.date, opts.cookAt, opts.tz);
    const t: Task = {
      ...store.base('meal_plan'), kind: 'task', title: `Gătit: ${meal.title}`, status: 'planned', isPriority: false, priority: 'none', fixed: false,
      start: start.toISOString(), end: new Date(start.getTime() + minutes * 60000).toISOString(), allDay: false, allDayDate: null, estimatedMinutes: minutes, postponeCount: 0,
    } as Task;
    meal.cookTaskId = t.id;
    ops.push({ type: 'put', collection: 'tasks', record: t });
  }
  ops.unshift({ type: 'put', collection: 'mealPlans', record: meal });
  if (opts.addMissing && r) {
    const k = kitchenProfile(store.all('profile')[0]);
    const need = ingredientStatus(scaleIngredients(r, d.servings), store.all('inventory'), k.inventoryEnabled).filter((x) => x.status !== 'have').map((x) => x.ingredient);
    if (need.length) {
      const list = await defaultList(store);
      const res = addItemsOps(store, list.id, need.map((i): ItemDraft => ({ name: i.name, quantity: i.quantity, unit: i.unit, origin: { type: 'meal_plan', refId: r.id } })), actor);
      ops.push(...res.ops);
      added = res.added; merged = res.merged;
    }
  }
  const entry = await store.commit({ actor, kind: 'meal.plan', description: `Meniu: ${meal.title} (${d.date}, ${d.meal})`, ops });
  return { meal, entry, added, merged };
}

export async function addRecipeToShopping(store: Store, r: Recipe, servings: number, actor: Actor = 'user') {
  const k = kitchenProfile(store.all('profile')[0]);
  const need = ingredientStatus(scaleIngredients(r, servings), store.all('inventory'), k.inventoryEnabled).filter((x) => x.status !== 'have').map((x) => x.ingredient);
  if (!need.length) throw new Error('Ai deja tot ce trebuie, după inventar.');
  const list = await defaultList(store);
  const res = addItemsOps(store, list.id, need.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, origin: { type: 'recipe' as const, refId: r.id } })), actor);
  const entry = await store.commit({ actor, kind: 'shopping.add', description: `Ingrediente pentru ${r.title}`, ops: res.ops });
  return { entry, added: res.added, merged: res.merged, list };
}

export async function removeMeal(store: Store, m: MealPlan) {
  const ops: Op[] = [{ type: 'delete', collection: 'mealPlans', id: m.id }];
  if (m.cookTaskId) {
    const t = store.get('tasks', m.cookTaskId);
    if (t && !t.deletedAt && t.status !== 'done') ops.push({ type: 'delete', collection: 'tasks', id: t.id });
  }
  return store.commit({ actor: 'user', kind: 'meal.remove', description: `Scos din meniu: ${m.title ?? 'masă'}`, ops });
}

/**
 * „Am gătit”: masa e marcată pregătită, timpul de gătit din planner e bifat, iar — dacă inventarul e activ —
 * ingredientele se scad din stoc (doar acum, nu la planificare).
 */
export async function markPrepared(store: Store, m: MealPlan, prepared = true) {
  const ops: Op[] = [{ type: 'patch', collection: 'mealPlans', id: m.id, changes: { prepared } }];
  if (m.cookTaskId) {
    const t = store.get('tasks', m.cookTaskId);
    if (t && !t.deletedAt) ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { status: prepared ? 'done' : 'planned' } });
  }
  const k = kitchenProfile(store.all('profile')[0]);
  const r = m.recipeId ? store.get('recipes', m.recipeId) : undefined;
  if (k.inventoryEnabled && r) {
    const inv = store.all('inventory').filter((x) => !x.deletedAt);
    for (const ing of scaleIngredients(r, m.servings)) {
      const have = inventoryMatch(inv, ing.name);
      if (!have) continue;
      const a = normUnit(have.unit), b = normUnit(ing.unit);
      const sameRaw = (have.unit ?? '').trim().toLowerCase() === (ing.unit ?? '').trim().toLowerCase();
      if (have.quantity == null || ing.quantity == null || !((a && b && a.base === b.base) || sameRaw)) {
        ops.push({ type: 'patch', collection: 'inventory', id: have.id, changes: { confidence: 'unconfirmed' } });
        continue;
      }
      const delta = a && b ? (ing.quantity * b.factor) / a.factor : ing.quantity;
      const q = Math.round((have.quantity + (prepared ? -delta : delta)) * 100) / 100;
      if (q <= 0 && prepared) ops.push({ type: 'delete', collection: 'inventory', id: have.id });
      else ops.push({ type: 'patch', collection: 'inventory', id: have.id, changes: { quantity: q } });
    }
  }
  return store.commit({ actor: 'user', kind: prepared ? 'meal.prepared' : 'meal.unprepared', description: `${prepared ? 'Gătit' : 'Negătit'}: ${m.title ?? 'masă'}`, ops });
}

export function weekMeals(meals: MealPlan[], from: LocalDate, to: LocalDate) {
  return meals.filter((m) => !m.deletedAt && m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date));
}

/** Rețeta a fost folosită recent? (varietate) */
export function lastUsed(meals: MealPlan[], recipeId: ID) {
  return meals.filter((m) => !m.deletedAt && m.recipeId === recipeId).map((m) => m.date).sort().reverse()[0] ?? null;
}

/* ---------- Import din link ---------- */

export interface ImportedRecipe {
  title: string | null;
  servings: number | null;
  ingredients: string[];
  steps: string[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  image: string | null;
}

export function draftFromImport(url: string, imp: ImportedRecipe): RecipeDraft {
  return {
    title: imp.title ?? 'Rețetă din link', servings: imp.servings && imp.servings > 0 ? Math.min(50, Math.round(imp.servings)) : 2,
    ingredients: imp.ingredients.map(parseIngredient), steps: imp.steps, prepMinutes: imp.prepMinutes ?? undefined, cookMinutes: imp.cookMinutes ?? undefined,
    sourceUrl: url, imageUri: imp.image, tags: [],
  };
}

export const portions = (n: number) => `${n} ${n === 1 ? 'porție' : 'porții'}`;
