import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { linkHabit, movementCard, orderIds, ritualItems, ritualOf, ritualSources, syncRitualHabits, visibleRituals } from './dailyRituals';
import { dosesOn, saveSupplement, takeAll, toggleTaken, type SupplementDraft } from './dose';
import { addToHabit, createHabit, logFor, setHabitValue, toggleHabit, type HabitDraft } from './habits';
import { addPlannedOn, deleteWorkout, logActivity, movementData, saveRoutine } from './movement';
import { logSession, readingData, saveBook, saveSettings } from './reading';
import { completeSlot, ensureSkinDefaults, resolveDay, skinData } from './skin';
import type { Habit, PlannedSession, ReadingSettings } from './types';
import { addWater } from './wellnessDaily';

const DAY = '2027-01-04';
let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); });
const src = () => ritualSources((k) => store.all(k));
const item = (id: string) => ritualItems(src(), DAY).find((x) => x.id === id);
const sync = () => syncRitualHabits(store, src(), DAY);
const H = (id: string) => store.get('habits', id)!;
const val = (id: string) => logFor(store.all('habitLogs'), id, DAY)?.value ?? 0;
const habit = (title: string, x: Partial<HabitDraft> = {}) => createHabit(store, { title, type: 'check', color: 'sage', icon: 'leaf', frequency: { kind: 'daily' }, ...x }, '2027-01-01');
const supp = (name: string, time = '08:00') => saveSupplement(store, { name, dose: 1, doseUnit: 'capsulă', slots: [{ id: `${name}-1`, time, moment: 'morning' }], frequency: { kind: 'daily' }, startDate: '2027-01-01', status: 'active', stock: null, pauses: [], skips: [], extraDates: [] } as unknown as SupplementDraft);

describe('ritualurile citesc din secțiunile lor', () => {
  it('apă, suplimente și mers', async () => {
    await addWater(store, DAY, 500);
    expect(item('hydration')).toMatchObject({ label: '500/2000 ml', fraction: 0.25, done: false });
    expect(item('supplements')).toBeUndefined();
    await supp('Fier'); await supp('D3');
    await toggleTaken(store, dosesOn(src().doses, DAY)[0]);
    expect(item('supplements')).toMatchObject({ label: '1/2', fraction: 0.5 });
    await takeAll(store, dosesOn(src().doses, DAY));
    expect(item('supplements')!.done).toBe(true);
    await logActivity(store, { type: 'walking', date: DAY, minutes: 15 });
    await logActivity(store, { type: 'yoga', date: DAY, minutes: 40 });
    expect(item('walk')).toMatchObject({ label: '15/30 min', fraction: 0.5 });
  });

  it('Skin ritual: dimineața și seara separat', async () => {
    expect(item('skin')).toBeUndefined();
    await ensureSkinDefaults(store);
    const day = resolveDay(skinData((k) => store.all(k)), DAY);
    await completeSlot(store, DAY, 'morning', day.morning.steps);
    expect(item('skin')).toMatchObject({ segments: [1, 0], fraction: 0.5, label: 'AM ✓ · PM', done: false });
  });

  it('lectura: obiectiv propriu, sesiunea apare și în obiceiul „Citit”', async () => {
    const h = await habit('Citit');
    const id = await saveBook(store, { title: 'X', status: 'reading', totalPages: 300 } as never);
    const d = () => readingData((k) => store.all(k));
    const b = d().books.find((x) => x.title === 'X' || x.id === (id as unknown as string))!;
    await saveSettings(store, d(), { dailyGoal: { unit: 'pages', value: 20 } });
    await logSession(store, d(), b, { mode: 'pages', value: 10, date: DAY });
    expect(item('reading')).toMatchObject({ label: '10/20 pag', fraction: 0.5, done: false });
    expect(val(h.id)).toBe(1);
    expect(item(`h:${h.id}`)).toBeUndefined();
  });
});

describe('fără dublare cu My habits', () => {
  it('potrivește doar nume fără echivoc', () => {
    const r = (title: string, type: Habit['type'] = 'check', unit?: string) => ritualOf({ title, type, unit, pauses: [] } as unknown as Habit);
    expect([r('Plimbare'), r('Suplimente'), r('Skincare'), r('Lectură'), r('Hidratare')]).toEqual(['walk', 'supplements', 'skin', 'reading', 'hydration']);
    expect([r('Mers la sală'), r('Vitamina D'), r('Citit emailuri'), r('Mers', 'quantity', 'pași')]).toEqual([null, null, null, null]);
    expect(ritualOf({ id: 'a', title: 'Citit', type: 'check' } as Habit, { habitId: 'b' } as ReadingSettings)).toBeNull();
  });

  it('bifa urmează sursa și nu șterge ce ai notat tu', async () => {
    const h = await habit('Plimbare');
    const mine = await habit('Skincare');
    await toggleHabit(store, H(mine.id), DAY);
    const w = await logActivity(store, { type: 'walking', date: DAY, minutes: 30 });
    await sync();
    expect([val(h.id), val(mine.id)]).toEqual([1, 1]);
    const n = store.history(50).length;
    await sync();
    expect(store.history(50)).toHaveLength(n); // idempotent
    await deleteWorkout(store, store.get('workouts', w!.id)!);
    await sync();
    expect([val(h.id), val(mine.id)]).toEqual([0, 1]);
  });

  it('minutele de mers notate în obicei ajung în Movement, o singură dată', async () => {
    const h = await habit('Mers', { type: 'duration', target: 40, unit: 'min' });
    await addToHabit(store, H(h.id), DAY, 10);
    await sync();
    await setHabitValue(store, H(h.id), DAY, 25);
    await sync();
    expect(item('walk')).toMatchObject({ label: '25/40 min' });
    expect(val(h.id)).toBe(25);
    expect(movementData((k) => store.all(k)).workouts.map((w) => w.minutes)).toEqual([10, 15]);
    await expect(addToHabit(store, H(h.id), DAY, -5)).rejects.toThrow(/Movement/);
  });

  it('separă și unește la cerere', async () => {
    const h = await habit('Plimbare');
    await linkHabit(store, H(h.id), null);
    expect(item(`h:${h.id}`)).toBeTruthy();
    await logActivity(store, { type: 'walking', date: DAY, minutes: 30 });
    await sync();
    expect(val(h.id)).toBe(0);
    const o = await habit('Aer curat');
    await linkHabit(store, H(h.id), 'walk');
    await linkHabit(store, H(o.id), 'walk');
    expect([ritualOf(H(h.id)), ritualOf(H(o.id))]).toEqual([null, 'walk']);
    await expect(linkHabit(store, H((await habit('Pași', { type: 'quantity', target: 8000, unit: 'pași' })).id), 'walk')).rejects.toThrow();
  });

  it('ordinea și ce e ascuns; obiceiurile noi vin la final', async () => {
    const h = await habit('Meditație');
    const ids = ritualItems(src(), DAY).map((x) => x.id);
    expect(ids).toEqual(['hydration', 'reading', 'walk', `h:${h.id}`]);
    expect(orderIds(ids, { order: ['walk', 'x', 'hydration'], hidden: [] })).toEqual(['walk', 'hydration', 'reading', `h:${h.id}`]);
    expect(visibleRituals(ritualItems(src(), DAY), { order: [], hidden: ['walk'] }, { showOnToday: false }).map((x) => x.id)).toEqual(['hydration', `h:${h.id}`]);
  });
});

describe('Today’s movement', () => {
  const card = () => movementCard(movementData((k) => store.all(k)), DAY, 'gym');
  const session = (x: Partial<PlannedSession>) => store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'put', collection: 'plannedSessions', record: { ...store.base('manual'), programId: null, sourceId: null, week: null, code: 'A', date: DAY, time: '18:15', title: 'Full Body A', kind: 'strength', required: true, estimatedMinutes: [45, 60], entries: [], locationId: null, status: 'planned', ...x } as PlannedSession }] });

  it('antrenament → finalizat; plimbarea rămâne menționată', async () => {
    const r = await saveRoutine(store, { name: 'Plimbare', type: 'walking', estMinutes: 30, exercises: [], notes: null });
    await addPlannedOn(store, DAY, r, '20:00');
    expect(card()).toMatchObject({ state: 'planned', title: 'Plimbare', type: 'walking', minutes: [30, 30] });
    await session({ id: 's1' });
    expect(card()).toMatchObject({ state: 'planned', title: 'Full Body A', time: '18:15', minutes: [45, 60], locationId: 'gym', also: { title: 'Plimbare', time: '20:00' } });
    const w = await logActivity(store, { type: 'strength', date: DAY, minutes: 52 });
    await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'workouts', id: w!.id, changes: { plannedSessionId: 's1' } }] });
    expect(card()).toMatchObject({ state: 'done', title: 'Full Body A', minutes: [52, 52], also: { title: 'Plimbare' } });
  });

  it('zi liberă cu următorul antrenament; activitate notată liber', async () => {
    expect(card()).toMatchObject({ state: 'rest', title: 'Rest day.', next: null });
    await session({ date: '2027-01-06' });
    expect(card().next).toEqual({ title: 'Full Body A', date: '2027-01-06', time: '18:15' });
    await session({ date: DAY, status: 'skipped' });
    expect(card().state).toBe('rest');
    await logActivity(store, { type: 'yoga', date: DAY, minutes: 20 });
    expect(card()).toMatchObject({ state: 'done', type: 'yoga', minutes: [20, 20] });
  });
});
