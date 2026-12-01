/**
 * Import rețetă dintr-un link: citește pagina publică și extrage datele structurate schema.org/Recipe (JSON-LD).
 * Nu inventează nimic: dacă pagina nu are o rețetă structurată (ex. Instagram), întoarce doar titlul,
 * iar aplicația păstrează linkul și cere completarea.
 */
import { checkAccess, json, readJson } from '../_lib/common';

const BLOCKED = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1\]?|172\.(1[6-9]|2\d|3[01])\.)/i;

function iso(d: unknown): number | null {
  if (typeof d !== 'string') return null;
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(d.trim());
  if (!m) return null;
  const v = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return v > 0 ? v : null;
}

function text(v: unknown): string {
  return typeof v === 'string' ? v.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() : '';
}

function steps(v: unknown): string[] {
  if (!v) return [];
  if (typeof v === 'string') return v.split(/\n+|(?<=\.)\s+(?=\d+\.)/).map(text).filter(Boolean);
  if (Array.isArray(v)) return v.flatMap((x) => (typeof x === 'string' ? [text(x)] : x && typeof x === 'object' ? ('itemListElement' in x ? steps((x as { itemListElement: unknown }).itemListElement) : [text((x as { text?: unknown }).text ?? (x as { name?: unknown }).name)]) : [])).filter(Boolean);
  return [];
}

function findRecipe(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findRecipe(n); if (r) return r; } return null; }
  const o = node as Record<string, unknown>;
  const t = o['@type'];
  if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) return o;
  return findRecipe(o['@graph']) ?? findRecipe(o.mainEntity);
}

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  const body = await readJson<{ url?: string }>(request, 4000);
  let url: URL;
  try {
    url = new URL(String(body?.url ?? ''));
  } catch {
    return json(400, { error: 'bad_url', message: 'Linkul nu e valid.' });
  }
  if (!/^https?:$/.test(url.protocol) || BLOCKED.test(url.hostname)) return json(400, { error: 'bad_url', message: 'Linkul nu e permis.' });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  let html = '';
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (compatible; OraPlanning/1.0; recipe import)', accept: 'text/html' } });
    if (!r.ok) return json(200, { ok: false, reason: `Pagina a răspuns cu ${r.status}.` });
    const reader = r.body?.getReader();
    if (reader) {
      const dec = new TextDecoder();
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        html += dec.decode(value, { stream: true });
        if (size > 2_500_000) break;
      }
    }
  } catch {
    return json(200, { ok: false, reason: 'Pagina nu a putut fi deschisă.' });
  } finally {
    clearTimeout(timer);
  }
  const title = text(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i.exec(html)?.[1] ?? /<title>([^<]+)/i.exec(html)?.[1] ?? '') || null;
  const ogImage = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i.exec(html)?.[1] ?? null;
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const rec = findRecipe(JSON.parse(m[1].trim()));
      if (!rec) continue;
      const img = rec.image;
      const image = typeof img === 'string' ? img : Array.isArray(img) ? (typeof img[0] === 'string' ? img[0] : (img[0] as { url?: string })?.url ?? null) : (img as { url?: string } | undefined)?.url ?? ogImage;
      const y = rec.recipeYield;
      const servings = Number(String(Array.isArray(y) ? y[0] : y ?? '').match(/\d+/)?.[0] ?? NaN);
      return json(200, {
        ok: true,
        recipe: {
          title: text(rec.name) || title, servings: Number.isFinite(servings) ? servings : null,
          ingredients: (Array.isArray(rec.recipeIngredient) ? rec.recipeIngredient : []).map(text).filter(Boolean).slice(0, 80),
          steps: steps(rec.recipeInstructions).slice(0, 60), prepMinutes: iso(rec.prepTime), cookMinutes: iso(rec.cookTime) ?? iso(rec.totalTime),
          image: typeof image === 'string' && /^https:\/\//.test(image) ? image : null,
        },
      });
    } catch {
      // JSON invalid — încercăm următorul bloc
    }
  }
  return json(200, { ok: false, reason: 'Pagina nu are o rețetă structurată. Am păstrat linkul — completează ingredientele.', recipe: { title, servings: null, ingredients: [], steps: [], prepMinutes: null, cookMinutes: null, image: ogImage && /^https:\/\//.test(ogImage) ? ogImage : null } });
}
