import { describe, expect, it } from 'vitest';
import { QUOTES, quoteOfDay } from './quotes';
import { addDays } from './time';

describe('gândul zilei', () => {
  it('e același toată ziua și diferit de la o zi la alta', () => {
    expect(quoteOfDay('2026-12-06')).toBe(quoteOfDay('2026-12-06'));
    let d = '2026-01-01';
    const seen: string[] = [];
    for (let i = 0; i < QUOTES.length; i++) { seen.push(quoteOfDay(d)); d = addDays(d, 1); }
    expect(new Set(seen).size).toBe(QUOTES.length); // nu se repetă până nu trec toate
  });
  it('are destule citate, fără dubluri', () => {
    expect(QUOTES.length).toBeGreaterThanOrEqual(100);
    expect(new Set(QUOTES).size).toBe(QUOTES.length);
  });
});
