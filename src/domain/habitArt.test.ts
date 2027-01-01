import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { HABIT_ART, habitIllustration, searchHabitArt } from './habitArt';
import { createHabit, toggleHabit, updateHabit, type HabitDraft } from './habits';
import type { Habit } from './types';

const draft = (x: Partial<HabitDraft>): HabitDraft => ({ title: 'X', type: 'check', color: 'sea', icon: 'book', frequency: { kind: 'daily' }, ...x });
async function setup() { const s = new Store(new MemoryAdapter()); await s.init(); return s; }
/** Obicei salvat înainte de ilustrații: fără câmpul nou. */
async function old(store: Store, title: string) {
  const h = await createHabit(store, draft({ title }), '2026-12-01');
  const { illustration: _, ...rest } = store.get('habits', h.id)!;
  await store.commit({ actor: 'user', kind: 'test', description: 't', ops: [{ type: 'put', collection: 'habits', record: rest as Habit }] });
  return store.get('habits', h.id)!;
}

describe('ilustrațiile din My habits', () => {
  it('registrul și fișierele se potrivesc', () => {
    expect(HABIT_ART).toHaveLength(18);
    expect(new Set(HABIT_ART.map((x) => x.key)).size).toBe(18);
    expect(readdirSync('assets/habits/illustrations').sort()).toEqual(HABIT_ART.map((x) => x.image.split('/').pop()).sort());
  });

  it('implicit doar cele cinci nume exacte, neconfigurate; aliasurile nu asociază nimic', () => {
    const of = (title: string, illustration?: string | null) => habitIllustration({ title, illustration });
    expect(['Hidratare', 'No sugar', 'Suplimente', 'Read', ' plimbare '].map((t) => of(t))).toEqual(['hydration', 'apple', 'supplements', 'reading', 'walking']);
    expect(['Citit', 'Water', 'Plimbare cu câinele', 'Yoga'].map((t) => of(t))).toEqual([null, null, null, null]);
    expect(of('Read', null)).toBeNull();
    expect(of('Read', 'sleep')).toBe('sleep');
    expect(of('Read', 'cheie-stearsa')).toBeNull();
  });

  it('obicei nou: doar ce alege utilizatoarea, chiar dacă numele se potrivește', async () => {
    const s = await setup();
    const a = await createHabit(s, draft({ title: 'Read' }), '2026-12-01');
    expect(a.illustration).toBeNull();
    const b = await createHabit(s, draft({ title: 'Seara', illustration: 'sleep' }), '2026-12-01');
    const c = await createHabit(s, draft({ title: 'Somn', illustration: 'sleep' }), '2026-12-01');
    expect([b, c].map(habitIllustration)).toEqual(['sleep', 'sleep']);
  });

  it('redenumirea păstrează ilustrația, iar istoricul și setările rămân', async () => {
    const s = await setup();
    const h = await old(s, 'Read');
    await toggleHabit(s, h, '2026-12-02');
    const logs = JSON.stringify(s.all('habitLogs'));
    await updateHabit(s, h, { title: 'Citesc seara' });
    const r = s.get('habits', h.id)!;
    expect(habitIllustration(r)).toBe('reading');
    await updateHabit(s, r, { illustration: null });
    const n = s.get('habits', h.id)!;
    await updateHabit(s, n, { title: 'Read' });
    expect(habitIllustration(s.get('habits', h.id)!)).toBeNull();
    expect(JSON.stringify(s.all('habitLogs'))).toBe(logs);
    expect(s.get('habits', h.id)).toMatchObject({ type: h.type, frequency: h.frequency, startDate: h.startDate, icon: h.icon });
  });

  it('căutarea folosește eticheta și aliasurile, fără diacritice', () => {
    expect(searchHabitArt('YOGA').map((x) => x.key)).toEqual(['stretching']);
    expect(searchHabitArt('apa').map((x) => x.key)).toEqual(['hydration']);
    expect(searchHabitArt('zzz')).toEqual([]);
    expect(searchHabitArt(' ')).toHaveLength(18);
  });
});
