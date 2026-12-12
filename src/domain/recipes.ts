/**
 * Recipe Library pentru My kitchen: categorii, proteine, baza (cartofi/orez/paste), filtre,
 * „gătită ultima dată”, import din JSON (fără dubluri) și „What should we cook?”.
 * Nu e un contor de calorii: valorile nutriționale apar doar dacă există în rețetă.
 */
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { updateRecipe, createRecipe, recipeMinutes, type RecipeDraft } from './kitchen';
import { addDays } from './time';
import type { InventoryItem, LocalDate, MealPlan, Recipe, RecipeCategory } from './types';

export const CATEGORY_LABEL: Record<RecipeCategory, string> = {
  breakfast: 'Breakfast', traditional: 'Traditional', italian: 'Italian', oven: 'Oven & Gratin', bowl: 'Bowls', salad: 'Fresh Salads', modern: 'Quick & Modern', snack: 'Snacks',
};
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as RecipeCategory[];

const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const CATEGORY_IN: [RegExp, RecipeCategory][] = [
  [/mic dejun|breakfast/, 'breakfast'], [/gustar|snack/, 'snack'], [/tradi/, 'traditional'], [/ital/, 'italian'], [/salat|salad/, 'salad'], [/cuptor|gratin|oven/, 'oven'], [/bowl/, 'bowl'], [/modern|rapid|quick/, 'modern'],
];
export function mapCategory(raw?: string | null): RecipeCategory | null {
  if (!raw) return null;
  const f = fold(raw);
  return CATEGORY_IN.find(([re]) => re.test(f))?.[1] ?? null;
}

/* ---------- Proteine și bază ---------- */

export const PROTEINS = ['pui', 'curcan', 'vită', 'porc', 'pește', 'fructe de mare', 'ou', 'vegetarian'] as const;
const PROTEIN_WORDS: [string, string[]][] = [
  ['fructe de mare', ['creveti', 'midii', 'calamar']],
  ['pește', ['somon', 'ton', 'peste', 'cod', 'dorada', 'pastrav', 'macrou']],
  ['curcan', ['curcan']],
  ['pui', ['pui', 'piept de pui', 'pulpe']],
  ['vită', ['vita', 'vitel']],
  ['porc', ['porc', 'ceafa', 'muschiulet', 'cotlet']],
];

export function detectProtein(r: Pick<Recipe, 'ingredients'> & { protein?: string | null }): string {
  if (r.protein) return r.protein;
  const names = r.ingredients.map((i) => fold(i.name));
  for (const [p, words] of PROTEIN_WORDS) if (names.some((n) => words.some((w) => n.includes(w)))) return p;
  if (names.some((n) => /^ou(a|ă)?\b|^oua\b/.test(n) || n === 'ou')) return 'ou';
  return 'vegetarian';
}

export type Base = 'cartofi' | 'orez' | 'paste' | 'pâine' | 'altele';
export function detectBase(r: Pick<Recipe, 'ingredients'>): Base {
  const names = r.ingredients.map((i) => fold(i.name));
  if (names.some((n) => n.includes('paste'))) return 'paste';
  if (names.some((n) => n.includes('orez'))) return 'orez';
  if (names.some((n) => n.includes('cartof'))) return 'cartofi';
  if (names.some((n) => n.includes('paine'))) return 'pâine';
  return 'altele';
}

/* ---------- Gătită ultima dată ---------- */

export function lastCooked(r: Recipe, meals: MealPlan[]): LocalDate | null {
  const fromMeals = meals.filter((m) => !m.deletedAt && m.prepared && m.recipeId === r.id && !m.leftoverOf).map((m) => m.date).sort().reverse()[0] ?? null;
  return [fromMeals, r.lastCookedOn ?? null].filter((x): x is string => !!x).sort().reverse()[0] ?? null;
}

export function markCookedToday(store: Store, r: Recipe, date: LocalDate) {
  return store.commit({ actor: 'user', kind: 'recipe.cooked', description: `Gătit: ${r.title}`, ops: [{ type: 'patch', collection: 'recipes', id: r.id, changes: { lastCookedOn: date } }] });
}

export function toggleFavorite(store: Store, r: Recipe) {
  return store.commit({ actor: 'user', kind: 'recipe.favorite', description: `${r.title}: ${r.favorite ? 'nu mai e favorită' : 'favorită'}`, ops: [{ type: 'patch', collection: 'recipes', id: r.id, changes: { favorite: !r.favorite } }] });
}

/* ---------- Filtre ---------- */

export interface RecipeFilter { q?: string; category?: RecipeCategory | null; protein?: string | null; maxMinutes?: number | null; favorites?: boolean; tag?: HealthTag | null }

/* ---------- Etichete din ingredientele reale (nu atribuite arbitrar) ---------- */

export type HealthTag = 'high_protein' | 'healthy_fats' | 'iron' | 'fiber' | 'quick_breakfast' | 'meal_prep' | 'balanced' | 'office_lunch';
export const HEALTH_TAG_LABEL: Record<HealthTag, string> = {
  high_protein: 'High protein', healthy_fats: 'Healthy fats', iron: 'Iron sources', fiber: 'High fiber',
  quick_breakfast: 'Quick breakfast', meal_prep: 'Meal prep', balanced: 'Balanced meal', office_lunch: 'Office lunch',
};
export const HEALTH_TAGS = Object.keys(HEALTH_TAG_LABEL) as HealthTag[];

const PROTEIN_RE = /\b(pui|piept|pulp|curcan|somon|ton|cod|pastrav|macrou|sardin|peste|creveti|ou|oua|vita|porc|carne|cottage|branza|iaurt grecesc|ricotta|mozzarella|parmezan|naut|linte|fasole)\b/;
const FATS_RE = /ulei de masline|avocado|nuc|migdal|alun|caju|seminte|chia|in macinat|somon|macrou|sardin|pastrav/;
const IRON_RE = /\b(vita|ficat|spanac|fasole|linte|naut|ou|oua|quinoa|seminte de dovleac|sardin|creveti|broccoli|mazare|curcan)\b/;
const FIBER_RE = /integral|ovaz|quinoa|fasole|linte|naut|broccoli|mazare|morcov|dovlecel|ardei|varza|conopid|spanac|seminte|chia|orz|bulgur|mere|pere/;
const VEG_RE = /ardei|rosi|castravet|salat|spanac|broccoli|dovlecel|morcov|ceapa|varza|conopid|mazare|vinete|ciuperc|rucola|fasole verde|sparanghel|praz|telina/;
const CARB_RE = /paste|spaghete|penne|orez|cartof|paine|lipii|wrap|tortilla|quinoa|bulgur|cuscus|gnocchi|ovaz|lasagn/;

export function healthTags(r: Recipe): HealthTag[] {
  const names = r.ingredients.map((i) => fold(i.name));
  const all = names.join(' | ');
  const out: HealthTag[] = [];
  const perServing = (re: RegExp) => r.ingredients.filter((i) => re.test(fold(i.name)) && (i.unit === 'g' || i.unit === 'kg')).reduce((s, i) => s + (i.quantity ?? 0) * (i.unit === 'kg' ? 1000 : 1), 0) / Math.max(1, r.servings || 1);
  const meat = /\b(pui|piept|pulp|curcan|somon|ton|cod|pastrav|macrou|peste|creveti|vita|porc|carne)\b/;
  const eggs = r.ingredients.filter((i) => /\bou(a)?\b/.test(fold(i.name))).reduce((s, i) => s + (i.unit ? 0 : i.quantity ?? 0), 0) / Math.max(1, r.servings || 1);
  if ((r.nutrition?.protein ?? 0) >= 20 || perServing(meat) >= 100 || eggs >= 2) out.push('high_protein');
  if (FATS_RE.test(all)) out.push('healthy_fats');
  if (names.some((n) => IRON_RE.test(n))) out.push('iron');
  if (names.filter((n) => FIBER_RE.test(n)).length >= 3) out.push('fiber');
  const mins = recipeMinutes(r);
  if (mins > 0 && mins <= 15 && /ovaz|iaurt|\bou|oua|paine|banan|fruct|granola|branza/.test(all)) out.push('quick_breakfast');
  const keeps = /zile|frigider|congelator/.test(fold(r.storage ?? ''));
  if (keeps) out.push('meal_prep');
  if (PROTEIN_RE.test(all) && VEG_RE.test(all) && CARB_RE.test(all)) out.push('balanced');
  if (keeps && r.category !== 'salad' && !/supa|ciorba/.test(fold(r.title))) out.push('office_lunch');
  else if (keeps && r.category === 'salad' && !/rucola|salata verde/.test(all)) out.push('office_lunch');
  return out;
}

const SOY_RE = /soia|soy|tofu|edamame|tempeh|miso|tamari|teriyaki|hoisin|lecitin/;
/** Ingredientele care conțin ceva de evitat (alergii sau ce nu-ți place). */
export function avoidHits(r: Recipe, words: string[]) {
  const ws = words.map((w) => fold(w.trim())).filter(Boolean);
  const hits = new Set<string>();
  for (const i of [...r.ingredients.map((x) => x.name), ...(r.pantry ?? [])]) {
    const n = fold(i);
    for (const w of ws) {
      const stem = w.replace(/(ul|uri|e|i|a)$/, '');
      if ((w === 'soia' || w === 'soy') ? SOY_RE.test(n) : n.includes(stem.length >= 4 ? stem : w)) hits.add(i);
    }
  }
  return [...hits];
}
export const containsSoy = (r: Recipe) => r.ingredients.some((i) => SOY_RE.test(fold(i.name))) || (r.pantry ?? []).some((p) => SOY_RE.test(fold(p)));

export function filterRecipes(recipes: Recipe[], f: RecipeFilter) {
  const q = fold(f.q?.trim() ?? '');
  return recipes.filter((r) => !r.deletedAt)
    .filter((r) => !f.category || r.category === f.category)
    .filter((r) => !f.protein || detectProtein(r) === f.protein)
    .filter((r) => !f.maxMinutes || (recipeMinutes(r) > 0 && recipeMinutes(r) <= f.maxMinutes))
    .filter((r) => !f.favorites || r.favorite)
    .filter((r) => !f.tag || healthTags(r).includes(f.tag))
    .filter((r) => !q || fold(`${r.title} ${r.ingredients.map((i) => i.name).join(' ')} ${r.tags.join(' ')}`).includes(q))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.title.localeCompare(b.title, 'ro'));
}

/* ---------- Import JSON ---------- */

export interface RecipeImportPreview { drafts: RecipeDraft[]; duplicates: string[]; invalid: number; byCategory: Record<string, number>; /** aceeași rețetă (același id) cu conținut corectat */ updates?: { recipeId: string; draft: RecipeDraft }[] }

/** Rețete gândite pentru o anumită masă (eticheta „mic dejun” / „gustare”). */
export const isLightMealTag = (t: string) => t === 'mic dejun' || t === 'gustare';
export function mealTagsOf(r: Pick<Recipe, 'tags'>) { return (r.tags ?? []).map((t) => t.toLowerCase()).filter(isLightMealTag); }

const MEAL_TAG: Record<string, string> = { mic_dejun: 'mic dejun', pranz: 'prânz', cina: 'cină', gustare: 'gustare' };

const recipeKey = (title: string) => fold(title).replace(/[^a-z0-9]+/g, ' ').trim();

/** Fișier „Ora rețete” (schemaVersion 1), colecția „My Kitchen” (name/item/steps/time_minutes) sau o listă simplă de rețete. */
export function previewRecipeImport(existing: Recipe[], json: unknown): RecipeImportPreview {
  const root = json as { recipes?: unknown; foodSafety?: string; defaultServings?: number } | unknown[];
  const list = Array.isArray(root) ? root : Array.isArray((root as { recipes?: unknown })?.recipes) ? ((root as { recipes: unknown[] }).recipes) : null;
  if (!list) throw new Error('Fișierul nu conține o listă de rețete.');
  const safety = !Array.isArray(root) && typeof root?.foodSafety === 'string' ? root.foodSafety : null;
  const defServ = !Array.isArray(root) && Number(root?.defaultServings) > 0 ? Number(root.defaultServings) : 4;
  const seen = new Set(existing.filter((r) => !r.deletedAt).map((r) => recipeKey(r.title)));
  const ext = new Set(existing.filter((r) => !r.deletedAt && r.externalId).map((r) => r.externalId!));
  const byExt = new Map(existing.filter((r) => !r.deletedAt && r.externalId).map((r) => [r.externalId!, r]));
  const pending: { recipe: Recipe; o: Record<string, unknown> }[] = [];
  const out: RecipeImportPreview = { drafts: [], duplicates: [], invalid: 0, byCategory: {} };
  for (const raw of list) {
    const o = raw as Record<string, unknown>;
    const rawTitle = typeof o?.title === 'string' ? o.title : typeof o?.name === 'string' ? o.name : '';
    const title = rawTitle.replace(/\s+/g, ' ').trim();
    if (!title) { out.invalid++; continue; }
    const id = typeof o.id === 'string' ? o.id : null;
    if (id && byExt.has(id)) { pending.push({ recipe: byExt.get(id)!, o }); continue; }
    if ((id && ext.has(id)) || seen.has(recipeKey(title))) { out.duplicates.push(title); continue; }
    seen.add(recipeKey(title));
    if (id) ext.add(id);
    const ings = Array.isArray(o.ingredients) ? (o.ingredients as Record<string, unknown>[]).map((i) => ({
      id: newId(), name: String(i?.name ?? i?.item ?? '').trim(), quantity: Number.isFinite(Number(i?.quantity)) && i?.quantity != null ? Number(i.quantity) : null, unit: typeof i?.unit === 'string' && i.unit ? i.unit : null,
    })).filter((i) => i.name) : [];
    const steps = Array.isArray(o.instructions) ? (o.instructions as unknown[]).map(String) : Array.isArray(o.steps) ? (o.steps as unknown[]).map(String) : [];
    const category = mapCategory(typeof o.category === 'string' ? o.category : null) ?? (o.meal_type === 'mic_dejun' ? 'breakfast' : o.meal_type === 'gustare' ? 'snack' : null) ?? mapCategory(typeof o.cuisine === 'string' ? o.cuisine : null);
    const n = (o.nutrition ?? o.nutrition_per_serving_estimate) as Record<string, unknown> | undefined;
    const meal = typeof o.meal_type === 'string' ? MEAL_TAG[o.meal_type] ?? null : null;
    const tags = [...(meal ? [meal] : []), ...(Array.isArray(o.tags) ? (o.tags as unknown[]).map(String) : [])];
    const notes = typeof o.notes === 'string' ? o.notes : typeof o.meal_prep_tip === 'string' ? o.meal_prep_tip : undefined;
    const num = (x: unknown) => (Number.isFinite(Number(x)) && x != null ? Number(x) : null);
    out.drafts.push({
      title, servings: Math.min(50, Math.max(1, Math.round(Number(o.servings) || defServ))), ingredients: ings, steps,
      totalMinutes: num(o.totalMinutes ?? o.time_minutes), prepMinutes: num(o.prepMinutes) ?? undefined, cookMinutes: num(o.cookMinutes) ?? undefined,
      category, pantry: Array.isArray(o.pantrySeasonings) ? (o.pantrySeasonings as unknown[]).map(String) : [],
      storage: typeof o.storage === 'string' ? o.storage : null, safety,
      nutrition: n ? { kcal: num(n.kcal ?? n.calories), protein: num(n.protein ?? n.protein_g), carbs: num(n.carbs ?? n.carbs_g), fat: num(n.fat ?? n.fat_g) } : null,
      tags, notes, externalId: id,
    });
    const k = category ? CATEGORY_LABEL[category] : 'Fără categorie';
    out.byCategory[k] = (out.byCategory[k] ?? 0) + 1;
  }
  // Același id ca o rețetă existentă: versiunea corectată o actualizează (favorita și „gătită ultima dată” rămân).
  if (pending.length) {
    const again = previewRecipeImport([], { recipes: pending.map((p) => p.o), foodSafety: safety ?? undefined, defaultServings: defServ });
    out.updates = [];
    again.drafts.forEach((d, i) => {
      const r = pending[i].recipe;
      const same = JSON.stringify([r.title, r.servings, r.ingredients.map((x) => [x.name, x.quantity, x.unit]), r.steps, r.totalMinutes ?? null, r.storage ?? null])
        === JSON.stringify([d.title, d.servings, d.ingredients.map((x) => [x.name, x.quantity, x.unit]), d.steps, d.totalMinutes ?? null, d.storage ?? null]);
      if (same) out.duplicates.push(d.title);
      else out.updates!.push({ recipeId: r.id, draft: { ...d, favorite: r.favorite, imageUri: r.imageUri ?? null, sourceUrl: r.sourceUrl ?? d.sourceUrl ?? null } });
    });
  }
  return out;
}

export async function applyRecipeUpdates(store: Store, updates: { recipeId: string; draft: RecipeDraft }[]) {
  let n = 0;
  for (const u of updates) {
    const r = store.get('recipes', u.recipeId);
    if (!r || r.deletedAt) continue;
    await updateRecipe(store, r, u.draft);
    n++;
  }
  return n;
}

export async function importRecipes(store: Store, drafts: RecipeDraft[]) {
  let n = 0;
  for (const d of drafts) { await createRecipe(store, d, 'user'); n++; }
  return n;
}

/* ---------- What should we cook? ---------- */

export interface Suggestion { recipe: Recipe; reasons: string[]; score: number }

export interface SuggestOptions {
  /** alergii și alimente evitate: rețetele care le conțin nu sunt recomandate */
  avoid?: string[];
  date: LocalDate;
  maxMinutes: number;
  available?: string[];
  inventory?: InventoryItem[];
  exclude?: string[];
  seed?: number;
}

function hash(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; }

/**
 * Recomandări din biblioteca ta: evită ce ai gătit/planificat recent, alternează stilul, proteina
 * și baza (cartofi / orez / paste), respectă timpul, preferă ce ai în casă și favoritele.
 * Nimic nu se planifică singur.
 */
export function suggest(recipes: Recipe[], meals: MealPlan[], o: SuggestOptions, limit = 3): Suggestion[] {
  const recent = meals.filter((m) => !m.deletedAt && !m.leftoverOf && m.recipeId && m.date <= addDays(o.date, 3) && m.date >= addDays(o.date, -14))
    .sort((a, b) => b.date.localeCompare(a.date));
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const recentRecipes = recent.map((m) => ({ m, r: byId.get(m.recipeId!) })).filter((x): x is { m: MealPlan; r: Recipe } => !!x.r);
  const last = recentRecipes.filter((x) => x.m.date <= o.date).slice(0, 3);
  const have = [...(o.available ?? []), ...(o.inventory ?? []).filter((x) => !x.deletedAt).map((x) => x.name)].map(fold).filter(Boolean);
  const out: Suggestion[] = [];
  for (const r of recipes) {
    if (r.deletedAt || o.exclude?.includes(r.id) || !r.ingredients.length) continue;
    if (mealTagsOf(r).length) continue; // „Ce gătim?” e pentru prânz/cină
    if (o.avoid?.length && avoidHits(r, o.avoid).length) continue;
    const mins = recipeMinutes(r);
    if (mins && mins > o.maxMinutes) continue;
    let score = 50;
    const reasons: string[] = [];
    const prot = detectProtein(r), base = detectBase(r);
    const used = recentRecipes.find((x) => x.r.id === r.id);
    const lc = lastCooked(r, meals);
    if (used) { const days = Math.abs((Date.parse(o.date) - Date.parse(used.m.date)) / 86400000); score -= days <= 7 ? 60 : 25; }
    if (lc) {
      const days = Math.round((Date.parse(o.date) - Date.parse(lc)) / 86400000);
      if (days >= 0 && days < 7) score -= 40;
      else if (days >= 14) { score += 6; reasons.push(`n-ai mai gătit-o de ${days} zile`); }
    } else if (!used) score += 4;
    if (last[0]) {
      if (detectProtein(last[0].r) === prot) score -= 18; else if (!last.slice(0, 2).some((x) => detectProtein(x.r) === prot)) { score += 8; reasons.push(`altă proteină decât ${detectProtein(last[0].r)}`); }
      const lb = detectBase(last[0].r);
      if (lb === base && base !== 'altele') score -= 14; else if (base !== 'altele' && lb !== 'altele') { score += 6; if (base !== 'pâine' && lb !== 'pâine') reasons.push(`${base} după ${lb}`); }
      if (last[0].r.category && last[0].r.category === r.category) score -= 8;
    }
    if (have.length) {
      const main = r.ingredients.filter((i) => !/ulei|sare|piper/.test(fold(i.name)));
      const hit = main.filter((i) => have.some((h) => fold(i.name).includes(h) || h.includes(fold(i.name)))).length;
      if (hit) { score += Math.round((hit / Math.max(1, main.length)) * 25); reasons.push(`ai deja ${hit} din ${main.length} ingrediente`); }
    }
    if (r.favorite) { score += 10; reasons.push('favorită'); }
    // variație ușoară, diferită de la o zi la alta și la fiecare „Alte idei”
    score += (hash(`${r.id}:${o.date}:${o.seed ?? 0}`) % 1000) / 100;
    if (mins) reasons.push(`${mins} min`);
    out.push({ recipe: r, reasons: reasons.slice(0, 3), score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
