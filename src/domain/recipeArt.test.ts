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
  it('Breakfast 33, Traditional 41, Italian 21: fiecare rețetă are imaginea ei, celelalte rămân fără', async () => {
    const all = (await cookbook()).all('recipes');
    const label: Record<string, string> = { breakfast: 'Breakfast', traditional: 'Traditional', italian: 'Italian' };
    const used = new Set<string>();
    for (const [cat, n] of [['breakfast', 33], ['traditional', 41], ['italian', 21]] as const) {
      const rs = all.filter((r) => r.category === cat);
      expect(rs).toHaveLength(n);
      for (const r of rs) {
        const art = RECIPE_ART.find((x) => x.key === recipeIllustration(r, all));
        expect(art, r.title).toMatchObject({ title: r.title, category: label[cat] });
        used.add(art!.key);
        for (const d of ['', 'thumbs/']) expect(existsSync(`assets/cookbook/${cat}/${d}${art!.key}.png`)).toBe(true);
      }
    }
    expect(used.size).toBe(RECIPE_ART.length);
    expect(all.filter((r) => !label[r.category ?? ''] && recipeIllustration(r, all))).toEqual([]);
  });

  it('„Ardei umpluți”: oricare dintre cele două ID-uri, dar niciuna dacă există ambele rețete', async () => {
    const all = (await cookbook()).all('recipes');
    const a = all.find((r) => r.externalId === 'ora-recipe-001')!;
    const b = { ...a, id: 'alta', externalId: 'ora-l06' };
    expect(recipeIllustration(a, all)).toBe('ora-l06');
    expect(recipeIllustration(b, all.map((r) => (r.id === a.id ? b : r)))).toBe('ora-l06');
    expect([a, b].map((r) => recipeIllustration(r, [...all, b]))).toEqual([null, null]);
    expect(recipeIllustration({ ...a, illustration: 'ora-l06' }, [...all, b])).toBe('ora-l06');
  });

  it('fără ID: titlul exact, aceeași categorie, potrivire unică', async () => {
    const all = (await cookbook()).all('recipes').map((r) => ({ ...r, externalId: null as string | null }));
    const bf = all.filter((r) => r.category === 'breakfast');
    expect(all.filter((r) => ['traditional', 'italian'].includes(r.category ?? '') && !recipeIllustration(r, all))).toEqual([]);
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
