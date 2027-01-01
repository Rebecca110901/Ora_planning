import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { updateRecipe, type RecipeDraft } from './kitchen';
import { recipeIllustration } from './recipeArt';
import { RECIPE_ART } from './recipeArtIndex';
import { importRecipes, previewRecipeImport } from './recipes';
import type { Recipe } from './types';

const seed = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
async function cookbook() {
  const store = new Store(new MemoryAdapter()); await store.init();
  for (const f of ['seedRecipes', 'seedRecipes64']) await importRecipes(store, previewRecipeImport(store.all('recipes'), seed(f)).drafts);
  return store;
}
const draft = (r: Recipe, x: Partial<RecipeDraft> = {}): RecipeDraft => ({ ...r, prepMinutes: r.prepMinutes, ...x }) as RecipeDraft;

describe('ilustrațiile din Cookbook', () => {
  it('toate cele 33 de rețete Breakfast își găsesc imaginea, celelalte rămân fără', async () => {
    const all = (await cookbook()).all('recipes');
    const bf = all.filter((r) => r.category === 'breakfast');
    expect(bf).toHaveLength(33);
    const got = bf.map((r) => recipeIllustration(r, all));
    expect(got).toEqual(bf.map((r) => r.externalId));
    expect(new Set(got).size).toBe(33);
    expect(all.filter((r) => r.category !== 'breakfast' && recipeIllustration(r, all))).toEqual([]);
    for (const x of RECIPE_ART) for (const d of ['', 'thumbs/']) expect(existsSync(`assets/cookbook/breakfast/${d}${x.key}.png`)).toBe(true);
  });

  it('fără ID: titlul exact, aceeași categorie, potrivire unică', async () => {
    const all = (await cookbook()).all('recipes').map((r) => ({ ...r, externalId: null as string | null }));
    const bf = all.filter((r) => r.category === 'breakfast');
    expect(bf.filter((r) => !recipeIllustration(r, all))).toEqual([]);
    const a = bf[0];
    expect(recipeIllustration({ ...a, title: ` ${a.title.toUpperCase()} ` }, all)).not.toBeNull();
    expect(recipeIllustration({ ...a, title: `${a.title} (varianta mea)` }, all)).toBeNull();
    expect(recipeIllustration({ ...a, category: 'snack' }, all)).toBeNull();
    expect(recipeIllustration(a, [...all, { ...a, id: 'copie' }])).toBeNull();
    const renamed = { ...a, title: 'Alt nume', externalId: 'ora-b01' };
    expect(recipeIllustration(renamed, all)).toBe('ora-b01');
  });

  it('imaginea proprie, scoaterea ei și alegerea manuală nu ating restul rețetei', async () => {
    const store = await cookbook();
    const get = () => store.all('recipes').find((r) => r.externalId === 'ora-b01')!;
    const before = get();
    await updateRecipe(store, get(), draft(get(), { imageUri: 'data:image/png;base64,AA' }));
    expect(get().imageUri).toMatch(/^data:/);
    await updateRecipe(store, get(), draft(get(), { imageUri: null }));
    expect(get().imageUri).toBeNull();
    await updateRecipe(store, get(), draft(get(), { illustration: null }));
    expect(recipeIllustration(get(), store.all('recipes'))).toBeNull();
    await updateRecipe(store, get(), draft(get(), { illustration: 'ora-b07' }));
    expect(recipeIllustration(get(), store.all('recipes'))).toBe('ora-b07');
    const core = (r: Recipe) => [r.ingredients, r.steps, r.nutrition, r.servings, r.totalMinutes, r.favorite, r.rating, r.tags, r.externalId, r.lastCookedOn];
    expect(core(get())).toEqual(core(before));
  });
});
