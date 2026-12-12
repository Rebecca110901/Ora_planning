import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { avoidHits, healthTags, previewRecipeImport, suggest } from './recipes';
import type { Recipe } from './types';

const SEED = JSON.parse(readFileSync(new URL('../data/seedRecipes.json', import.meta.url), 'utf8'));
const recipes = previewRecipeImport([], SEED).drafts.map((d, i) => ({ ...d, id: `r${i}`, createdAt: '', updatedAt: '', version: 1, deletedAt: null, source: 'import', tags: d.tags ?? [], needsCompletion: false } as unknown as Recipe));
const by = (t: string) => recipes.find((r) => r.title.startsWith(t))!;

describe('etichete din ingrediente și alimente evitate', () => {
  it('etichetele vin din ingredientele reale', () => {
    const salmon = by('Paste cu somon');
    expect(healthTags(salmon)).toEqual(expect.arrayContaining(['healthy_fats', 'high_protein', 'iron']));
    for (const r of recipes) {
      const t = healthTags(r);
      if (t.includes('healthy_fats')) expect(r.ingredients.some((i) => /ulei de măsline|avocado|nuc|migdal|semințe|somon|macrou|sardin|păstrăv|alun|caju|chia/i.test(i.name))).toBe(true);
    }
  });
  it('soia și ce nu-ți place nu apar în „Ce gătim?”', () => {
    const fake = { ...by('Paste cu somon'), id: 'soy', title: 'Pui teriyaki', ingredients: [{ id: 'x', name: 'sos de soia', quantity: 30, unit: 'ml' }, { id: 'y', name: 'piept de pui', quantity: 500, unit: 'g' }] } as Recipe;
    expect(avoidHits(fake, ['soia'])).toEqual(['sos de soia']);
    expect(avoidHits({ ...fake, ingredients: [{ id: 'z', name: 'pătrunjel verde', quantity: null, unit: null }] } as Recipe, ['pătrunjel'])).toHaveLength(1);
    const s = suggest([...recipes, fake], [], { date: '2026-12-14', maxMinutes: 60, avoid: ['soia', 'năut', 'linte', 'curry', 'măsline', 'pătrunjel'] }, 50);
    expect(s.some((x) => x.recipe.id === 'soy')).toBe(false);
    expect(s.every((x) => avoidHits(x.recipe, ['soia', 'năut', 'linte', 'curry', 'măsline', 'pătrunjel']).length === 0)).toBe(true);
  });
});

describe('colecția „64 rețete rapide”', () => {
  it('se importă toate, cu masa, timpul și nutriția; reimportul nu dublează; o rețetă corectată se actualizează', async () => {
    const { MemoryAdapter } = await import('@/data/adapters/memory');
    const { ensureDefaults } = await import('@/data/defaults');
    const { Store } = await import('@/data/store');
    const { importRecipes, applyRecipeUpdates } = await import('./recipes');
    const J = JSON.parse(readFileSync(new URL('../data/seedRecipes64.json', import.meta.url), 'utf8'));
    const store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store);
    const p = previewRecipeImport(store.all('recipes'), J);
    expect(p.drafts).toHaveLength(64);
    expect(p.invalid).toBe(0);
    const oats = p.drafts.find((d) => d.title.startsWith('Baked oats'))!;
    expect(oats).toMatchObject({ category: 'breakfast', totalMinutes: 25, servings: 1 });
    expect(oats.tags).toContain('mic dejun');
    expect(oats.nutrition).toMatchObject({ kcal: 355, protein: 24 });
    expect(p.drafts.every((d) => (d.totalMinutes ?? 0) <= 45)).toBe(true);
    await importRecipes(store, p.drafts);
    const again = previewRecipeImport(store.all('recipes'), J);
    expect(again.drafts).toHaveLength(0);
    expect(again.updates ?? []).toHaveLength(0);
    // aceeași rețetă (același id) cu o corectură → actualizare, favorita rămâne
    const r = store.all('recipes').find((x) => x.title.startsWith('Baked oats'))!;
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'recipes', id: r.id, changes: { favorite: true } }] });
    const fixed = { recipes: [{ ...J.recipes[0], time_minutes: 22 }] };
    const up = previewRecipeImport(store.all('recipes'), fixed);
    expect(up.updates).toHaveLength(1);
    await applyRecipeUpdates(store, up.updates!);
    expect(store.get('recipes', r.id)).toMatchObject({ totalMinutes: 22, favorite: true });
  });
});
