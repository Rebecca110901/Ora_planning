/**
 * Ce ilustrație are un produs din Skin Ritual. Se află la afișare, din brand și nume; produsele nu se modifică.
 * Ordinea: fotografia utilizatoarei (în UI) → ilustrația aleasă de ea → potrivirea cu manifestul.
 * Statusurile din manifest sunt doar de referință și nu se folosesc.
 */
import manifest from '../../assets/skin/manifest.json';
import type { SkinCategory, SkinProduct, SkinStep } from './types';

const norm = (s?: string | null) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = (s: string) => new Set(s.split(' ').filter(Boolean));

export const ILLUSTRATIONS = manifest.products.map((p) => ({ key: p.key, brand: p.brand, name: p.name }));
const KEYS = new Set(ILLUSTRATIONS.map((x) => x.key));

/** Același brand și: același nume sau unul îl conține pe celălalt (minimum două cuvinte). Dacă două se potrivesc la fel, niciuna. */
export function matchIllustration(brand: string | null | undefined, name: string): string | null {
  const b = norm(brand), n = norm(name);
  if (!n) return null;
  const list = ILLUSTRATIONS.map((x) => ({ key: x.key, b: norm(x.brand), n: norm(x.name) })).filter((x) => (b ? b === x.b : ` ${n} `.includes(` ${x.b} `)));
  const clean = (s: string, br: string) => ` ${s} `.replace(` ${br} `, ' ').trim();
  const exact = list.find((x) => x.n === n || clean(x.n, x.b) === clean(n, x.b));
  if (exact) return exact.key;
  const scored = list.map((x) => {
    const p = words(clean(n, x.b)), m = words(clean(x.n, x.b));
    const common = [...p].filter((w) => m.has(w)).length;
    return { key: x.key, score: common >= 2 && common === Math.min(p.size, m.size) ? common / Math.max(p.size, m.size) : 0 };
  }).filter((x) => x.score > 0).sort((a, c) => c.score - a.score);
  return scored[0] && scored[0].score !== scored[1]?.score ? scored[0].key : null;
}

export function illustrationOf(p: Pick<SkinProduct, 'brand' | 'name' | 'illustration'>): string | null {
  if (p.illustration === null) return null;
  return p.illustration && KEYS.has(p.illustration) ? p.illustration : matchIllustration(p.brand, p.name);
}

/* ---------- Tipul unei seri (doar pentru accentul de culoare) ---------- */

export type RoutineTone = 'exfoliation' | 'retinol' | 'mask' | 'brightening' | 'calm';
const TREATMENT: SkinCategory[] = ['serum', 'ampoule', 'essence', 'toner'];

export function routineTone(steps: SkinStep[], products: SkinProduct[]): RoutineTone {
  const ps = steps.map((s) => products.find((p) => p.id === s.productId)).filter((p): p is SkinProduct => !!p);
  const has = (a: SkinProduct['actives'][number]) => ps.some((p) => p.actives.includes(a));
  if (has('exfoliant')) return 'exfoliation';
  if (has('retinoid')) return 'retinol';
  if (ps.some((p) => p.category === 'mask')) return 'mask';
  return ps.some((p) => TREATMENT.includes(p.category) && p.actives.some((a) => ['azelaic', 'vitamin_c', 'arbutin', 'tranexamic'].includes(a))) ? 'brightening' : 'calm';
}
