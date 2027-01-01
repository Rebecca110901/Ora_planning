import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../../assets/wellness/manifest.json';
import { HABIT_ART } from './habitArt';
import { SUPPLEMENT_ART, supplementArt, waterLevel } from './wellnessArt';

describe('ilustrațiile din Wellness', () => {
  it('registrul are fișierele lui, iar cele comune vin din My habits', () => {
    for (const x of [...SUPPLEMENT_ART.map((a) => a.image), manifest.hydration.base, manifest.hydration.mask]) expect(existsSync(`assets/wellness/${x}`), x).toBe(true);
    for (const x of manifest.shared) expect(HABIT_ART.some((h) => h.key === x.key)).toBe(true);
  });

  it('produsele se potrivesc doar după numele exact', () => {
    expect(supplementArt({ name: 'Zenyth Vitamin D3 + K2 Forte' })).toBe('zenyth_d3_k2');
    expect(supplementArt({ name: 'Vitamin D3+K2 Forte', brand: 'Zenyth' })).toBe('zenyth_d3_k2');
    expect(supplementArt({ name: ' sideral forte int ' })).toBe('sideral_forte');
    expect(supplementArt({ name: 'Vitamina D3 2000 UI' })).toBeNull();
    expect(supplementArt({ name: 'SiderAL' })).toBeNull();
  });

  it('nivelul carafei: 0, 50, 100%, peste obiectiv, fără obiectiv', () => {
    expect([0, 1000, 2000, 3500].map((t) => waterLevel(t, 2000))).toEqual([0, 0.5, 1, 1]);
    expect(waterLevel(500, 0)).toBeNull();
    expect(waterLevel(-50, 2000)).toBe(0);
  });
});
