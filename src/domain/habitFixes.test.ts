import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { confirmSuccess, createHabit, dayState, habitStats, logFor, markMissed, migrateNoSugar, toggleHabit } from './habits';
import { habitIllustration } from './habitArt';
import { addDays, toLocalDate } from './time';
import type { Habit } from './types';
import { addWater, deleteWater, editWater, isDoubleTap, setWaterTotal, undoWaterAction, waterEntries, waterOn } from './wellnessDaily';

let store: Store;
const D = '2027-01-02';
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); });
const total = (d = D) => waterOn(store.all('hydrationLogs'), d);

describe('No sugar: din renunțare în bifă simplă', () => {
  const st = (h: Habit, d: string, today = D) => dayState(h, d, store.all('habitLogs'), today);
  it('păstrează istoricul zi cu zi, numele și ilustrația; celelalte obiceiuri rămân neatinse', async () => {
    const base = { type: 'quit' as const, color: 'sea', icon: 'ban', frequency: { kind: 'daily' as const } };
    const h0 = await createHabit(store, { ...base, title: 'No sugar', illustration: 'apple' }, '2026-12-28');
    const other = await createHabit(store, { ...base, title: 'Fără fumat' }, '2026-12-28');
    for (const d of ['2026-12-28', '2026-12-30']) await confirmSuccess(store, h0, d);
    await markMissed(store, h0, '2026-12-29');
    await confirmSuccess(store, other, '2026-12-28');
    const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
    const before = days.map((d) => st(h0, d)), logs = store.all('habitLogs').length, o = JSON.stringify([store.get('habits', other.id), logFor(store.all('habitLogs'), other.id, '2026-12-28')]);
    expect(before).toEqual(['done', 'missed', 'done', 'unlogged']);
    await migrateNoSugar(store, D);
    const h = store.get('habits', h0.id)!;
    expect(h).toMatchObject({ type: 'check', title: 'No sugar', startDate: '2026-12-28', color: 'sea', icon: 'ban' });
    expect(habitIllustration(h)).toBe('apple');
    expect(days.map((d) => st(h, d))).toEqual(before);
    expect(store.all('habitLogs')).toHaveLength(logs);
    expect(habitStats(h, store.all('habitLogs'), D).total).toBe(2);
    expect(JSON.stringify([store.get('habits', other.id), logFor(store.all('habitLogs'), other.id, '2026-12-28')])).toBe(o);
    const n = store.history(500).length;
    await migrateNoSugar(store, addDays(D, 1));
    expect(store.history(500)).toHaveLength(n);
  });

  it('se bifează și se debifează; nebifat la final de zi = nerealizat, doar de la conversie', async () => {
    const h0 = await createHabit(store, { title: 'No sugar', type: 'quit', color: 'sea', icon: 'ban', frequency: { kind: 'daily' } }, '2026-12-28');
    await ensureDefaults(store); // la pornire
    const h = store.get('habits', h0.id)!;
    const today = h.uncheckedFrom!;
    expect(today).toBe(toLocalDate(new Date(), store.all('profile')[0].timezone));
    expect(st(h, today, today)).toBe('pending');
    await toggleHabit(store, h, today);
    expect(st(h, today, today)).toBe('done');
    await toggleHabit(store, h, today);
    expect(st(h, today, today)).toBe('pending');
    expect(st(h, today, addDays(today, 1))).toBe('missed');
    expect(st({ ...h, uncheckedFrom: undefined }, today, addDays(today, 1))).toBe('unlogged');
    await confirmSuccess(store, h, today); // cum o notează Milo
    expect(st(h, today, today)).toBe('done');
  });
});

describe('înregistrările de apă', () => {
  const habit = () => createHabit(store, { title: 'Hidratare', type: 'quantity', target: 2000, unit: 'ml', color: 'sea', icon: 'droplet', frequency: { kind: 'daily' } }, D);
  it('editarea și ștergerea individuală recalculează totalul și obiceiul', async () => {
    const h = await habit();
    const value = () => logFor(store.all('habitLogs'), h.id, D)?.value ?? 0;
    await addWater(store, D, 250, new Date('2027-01-02T07:00:00Z'));
    await addWater(store, D, 2500, new Date('2027-01-02T08:00:00Z'));
    const [b, a] = waterEntries(store.all('hydrationLogs'), D);
    expect([a.ml, b.ml]).toEqual([250, 2500]);
    await editWater(store, b.id, { ml: 500, at: '2027-01-02T06:00:00.000Z' });
    expect([total(), value()]).toEqual([750, 750]);
    expect(waterEntries(store.all('hydrationLogs'), D).map((x) => x.ml)).toEqual([250, 500]);
    for (const ml of [0, -100, 3001, Number.NaN]) await expect(editWater(store, a.id, { ml })).rejects.toThrow(/între 1/);
    await Promise.all([deleteWater(store, a.id), deleteWater(store, a.id)]);
    expect([total(), value()]).toEqual([500, 500]);
    await deleteWater(store, b.id);
    expect([total(), value()]).toEqual([0, 0]);
    await expect(editWater(store, b.id, { ml: 200 })).rejects.toThrow(/nu mai există/);
  });

  it('adăugări simultane: totalul din obicei rămâne corect; anularea scoate doar înregistrarea ei', async () => {
    const h = await habit();
    const [first] = await Promise.all([addWater(store, D, 250), addWater(store, D, 300), addWater(store, D, 500)]);
    expect(logFor(store.all('habitLogs'), h.id, D)?.value).toBe(1050);
    await undoWaterAction(store, first.id);
    await undoWaterAction(store, first.id);
    expect([total(), logFor(store.all('habitLogs'), h.id, D)?.value]).toEqual([800, 800]);
    const e = waterEntries(store.all('hydrationLogs'), D)[0];
    const del = (await deleteWater(store, e.id))!;
    await undoWaterAction(store, del.id);
    expect(total()).toBe(800);
    await setWaterTotal(store, D, -50);
    expect(total()).toBe(0);
  });

  it('atingerea dublă nu se înregistrează de două ori', () => {
    expect([isDoubleTap(D, 250, 10_000), isDoubleTap(D, 250, 10_300), isDoubleTap(D, 300, 10_400), isDoubleTap(D, 300, 11_000)]).toEqual([false, true, false, false]);
  });
});
