/**
 * Ilustrația unei rețete din Cookbook. Se află la afișare; rețetele nu se modifică.
 * Ordinea: imaginea utilizatoarei (`imageUri`, în UI) → ilustrația aleasă de ea → ID-ul original → titlul exact,
 * în aceeași categorie (când manifestul o știe pe cea din Ora) și doar dacă potrivirea e unică.
 */
import { CATEGORY_LABEL, mapCategory, mealTagsOf } from './recipes';
import { RECIPE_ART } from './recipeArtIndex';
import type { Recipe, RecipeCategory } from './types';

type R = Pick<Recipe, 'id' | 'title' | 'category' | 'tags' | 'externalId' | 'illustration' | 'deletedAt'>;
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const KEYS = new Set(RECIPE_ART.map((x) => x.key));
/** ID original → ilustrație; unele rețete au existat cu două ID-uri, în fișiere diferite */
const KEY_OF = new Map(RECIPE_ART.flatMap((x) => [x.key, ...(x.also ?? [])].map((id) => [id, x.key] as const)));
const SHARED = new Set(RECIPE_ART.filter((x) => x.also?.length).map((x) => x.key));
const byTitle = new Map<string, typeof RECIPE_ART>();
for (const x of RECIPE_ART) byTitle.set(norm(x.title), [...(byTitle.get(norm(x.title)) ?? []), x]);

const byId = (r: R) => KEY_OF.get(r.externalId ?? '') ?? KEY_OF.get(r.id) ?? null;
function byName(r: R): string | null {
  const own = r.category ?? (mealTagsOf(r).includes('mic dejun') ? 'breakfast' : null);
  const found = (byTitle.get(norm(r.title)) ?? []).filter((x) => x.group || (own && mapCategory(x.category) === own));
  return found.length === 1 ? found[0].key : null;
}

export function recipeIllustration(r: R, all: R[]): string | null {
  if (r.illustration === null) return null;
  if (r.illustration && KEYS.has(r.illustration)) return r.illustration;
  const id = byId(r);
  // o imagine cu două ID-uri originale: dacă există ambele rețete, alege utilizatoarea
  if (id) return SHARED.has(id) && all.some((o) => o.id !== r.id && !o.deletedAt && byId(o) === id) ? null : id;
  const key = byName(r);
  // altă rețetă are deja ilustrația (după ID) sau același titlu: nu ghicim
  return key && !all.some((o) => o.id !== r.id && !o.deletedAt && (byId(o) ?? byName(o)) === key) ? key : null;
}

/** Grupurile din galeria de ilustrații. */
export const artGroup = (x: (typeof RECIPE_ART)[number]) => x.group ?? CATEGORY_LABEL[mapCategory(x.category)!];
export const ART_GROUPS = [...new Set(RECIPE_ART.map(artGroup))];
const GROUP_OF: Partial<Record<RecipeCategory, string>> = { bowl: 'Bowls & Salads', salad: 'Bowls & Salads', oven: 'Modern & Oven', modern: 'Modern & Oven', snack: 'Snacks' };
export function groupForCategory(c?: RecipeCategory | null): string {
  const g = c ? GROUP_OF[c] ?? CATEGORY_LABEL[c] : '';
  return ART_GROUPS.includes(g) ? g : ART_GROUPS[0];
}
