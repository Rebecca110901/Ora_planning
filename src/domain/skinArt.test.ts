import { existsSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { ritualItems, ritualSources } from './dailyRituals';
import { completeSlot, ensureSkinDefaults, rangeStats, resolveDay, setProductImage, skinData } from './skin';
import { ILLUSTRATIONS, illustrationOf, matchIllustration, routineTone } from './skinArt';

let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureSkinDefaults(store); });
const d = () => skinData((k) => store.all(k));

describe('ilustrații', () => {
  it('fiecare produs din manifest își găsește imaginea, iar fișierele există', () => {
    for (const x of ILLUSTRATIONS) {
      expect(matchIllustration(x.brand, x.name)).toBe(x.key);
      for (const dir of ['illustrations', 'thumbs']) expect(existsSync(`assets/skin/${dir}/${x.key}.png`)).toBe(true);
    }
    expect(ILLUSTRATIONS).toHaveLength(21);
  });
  it('tolerează diferențe de scriere, dar nu ghicește', () => {
    expect(matchIllustration('skin1004', 'Madagascar Centella Poremizing Clear Toner')).toBe('skin1004-poremizing-clear-toner');
    expect(matchIllustration(null, 'COSRX BHA Blackhead Power Liquid')).toBe('cosrx-bha-blackhead-power-liquid');
    expect(matchIllustration('Purito', 'Cica Clearing BB Cream')).toBe('purito-bb-cream');
    expect(matchIllustration('SKIN1004', 'Madagascar Centella Poremizing Fresh Ampoule')).toBeNull(); // două la fel de apropiate
    for (const [b, n] of [[null, 'Apă micelară'], [null, 'SPF 50'], ['Purito', 'Serum'], ['CeraVe', 'Hydrating Cleanser'], ['Medicube', 'Cream']] as const) expect(matchIllustration(b, n)).toBeNull();
  });
  it('alegerea utilizatoarei are prioritate și nu schimbă restul fișei', async () => {
    const p = d().products.find((x) => x.seedKey === 'centella')!;
    expect(illustrationOf(p)).toBe('skin1004-centella-ampoule');
    await setProductImage(store, p.id, { illustration: 'purito-bb-cream' });
    const q = d().products.find((x) => x.id === p.id)!;
    expect(illustrationOf(q)).toBe('purito-bb-cream');
    expect({ ...q, illustration: undefined, version: 0, updatedAt: '' }).toEqual({ ...p, illustration: undefined, version: 0, updatedAt: '' });
    await setProductImage(store, p.id, { illustration: null });
    expect(illustrationOf(d().products.find((x) => x.id === p.id)!)).toBeNull();
  });
});

it('tipul serii vine din produsele configurate', () => {
  const day = d().schedules[0].days;
  const tones = day.map((x) => routineTone(x.evening, d().products));
  expect([tones[1], tones[3], tones[2]]).toEqual(['retinol', 'brightening', 'calm']);
  expect(routineTone(day[0].eveningAlt!, d().products)).toBe('exfoliation');
});

it('o rutină terminată apare în progres și în Daily rituals, fără altă bifă', async () => {
  const day = '2027-01-04';
  await completeSlot(store, day, 'evening', resolveDay(d(), day).evening.steps);
  expect(rangeStats(d(), day, day, day)).toMatchObject({ morning: 0, evening: 1, morningSlots: 1, eveningSlots: 1 });
  expect(ritualItems(ritualSources((k) => store.all(k)), day).find((x) => x.id === 'skin')).toMatchObject({ segments: [0, 1], label: 'AM · PM ✓' });
});
