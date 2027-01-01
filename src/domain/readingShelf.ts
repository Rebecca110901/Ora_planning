/** Aspectul cotoarelor din Reading Room: derivat din ID-ul cărții, deci stabil și fără date noi salvate. */
import type { Book } from './types';

export function bookHash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

export const SPINE_TONES = 8;
export const SPINE_VARIANTS = 5;

/** Culoarea, modelul și mărimea cotorului; grosimea urmează numărul de pagini, când e cunoscut. */
export function spineLook(b: Pick<Book, 'id' | 'pages'>) {
  const h = bookHash(b.id);
  return {
    tone: h % SPINE_TONES,
    variant: (h >>> 5) % SPINE_VARIANTS,
    height: 104 + ((h >>> 9) % 9) * 4,
    width: b.pages ? 24 + Math.round((Math.min(b.pages, 800) / 800) * 14) : 26 + ((h >>> 14) % 4) * 3,
  };
}

/** Așază cotoarele pe rânduri, în ordinea primită. */
export function packShelf<X extends { width: number }>(items: X[], available: number, gap: number): X[][] {
  const rows: X[][] = [];
  let used = 0;
  for (const x of items) {
    const row = rows[rows.length - 1];
    if (row && used + gap + x.width <= available) { row.push(x); used += gap + x.width; }
    else { rows.push([x]); used = x.width; }
  }
  return rows;
}
