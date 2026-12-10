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
