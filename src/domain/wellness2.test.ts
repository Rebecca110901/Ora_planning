import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { doseData, dosesOn, toggleTaken } from './dose';
import { autoDate, ensureChecklist, healthReminderItems, saveHealthItem } from './health';
import { ensureWellnessSettings, logActivity, movementData, plannedOn } from './movement';
import { setupConsultPlan } from './treatment';
import type { Workout } from './types';
import {
  addWater, checkinDate, hydrationGoal, moveWeek, rampFrom, saveCheckin, saveSleep, saveWellnessSettings, setupMovementPlan, sleepMinutes, splitDay, undoWater, waterOn,
} from './wellnessDaily';
import { syncWellnessPlanner } from './wellnessPlanner';

const TZ = 'Europe/Bucharest';
let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); await ensureWellnessSettings(store); });
const settings = () => store.all('wellnessSettings').filter((x) => !x.deletedAt)[0];

describe('hidratare', () => {
  it('pahare de 250 ml, anulare, obiectiv progresiv', async () => {
    await addWater(store, '2026-12-11', 250); await addWater(store, '2026-12-11', 250); await addWater(store, '2026-12-12', 500);
    expect(waterOn(store.all('hydrationLogs'), '2026-12-11')).toBe(500);
    await undoWater(store, '2026-12-11');
    expect(waterOn(store.all('hydrationLogs'), '2026-12-11')).toBe(250);
    expect(hydrationGoal(settings(), '2026-12-11')).toBe(2000);
    await saveWellnessSettings(store, { hydration: { goalMl: 2000, glassMl: 250, ramp: rampFrom('2026-12-11'), reminders: [] } });
    expect([hydrationGoal(settings(), '2026-12-11'), hydrationGoal(settings(), '2026-12-18'), hydrationGoal(settings(), '2026-12-25'), hydrationGoal(settings(), '2027-01-01'), hydrationGoal(settings(), '2027-02-01')]).toEqual([1000, 1250, 1500, 2000, 2000]);
  });
});

describe('mișcare fără dublarea minutelor', () => {
  const w = (date: string, minutes: number, intensity: Workout['intensity'], type: Workout['type'] = 'walking') => ({ id: Math.random().toString(), date, minutes, intensity, type, status: 'done', kind: 'activity', exercises: [], name: 'x' }) as unknown as Workout;
  it('ușor umple ziua, intensul merge la săptămână', () => {
    expect(splitDay([w('2026-12-14', 30, 'light')], '2026-12-14')).toMatchObject({ daily: 30, intense: 0 });
    expect(splitDay([w('2026-12-14', 45, 'vigorous', 'strength'), w('2026-12-14', 20, 'light')], '2026-12-14')).toMatchObject({ daily: 20, intense: 45, total: 65 });
    expect(splitDay([w('2026-12-14', 60, 'moderate')], '2026-12-14')).toMatchObject({ daily: 30, intense: 30, total: 60 });
    const wk = moveWeek([w('2026-12-14', 30, 'light'), w('2026-12-16', 50, 'vigorous', 'strength'), w('2026-12-16', 30, 'light')], '2026-12-14');
    expect(wk).toMatchObject({ intense: 50, activeDays: 2, total: 110 });
  });
  it('planul din consult: plimbări în decembrie, sală din ianuarie', async () => {
    await setupMovementPlan(store, '2026-12-10');
    const md = () => movementData((k) => store.all(k));
    expect(plannedOn(md(), '2026-12-14').map((p) => `${p.routine.name} ${p.time}`)).toEqual(['Plimbare 18:15']);
    expect(plannedOn(md(), '2026-12-19').map((p) => p.routine.name)).toEqual(['Activitate în aer liber']);
    expect(plannedOn(md(), '2027-01-04').map((p) => p.routine.name).sort()).toEqual(['Plimbare', 'Sală']);
    expect(plannedOn(md(), '2027-01-05').map((p) => p.routine.name)).toEqual(['Plimbare']);
  });
});

describe('somn și check-in', () => {
  it('durata peste miezul nopții și un singur jurnal pe zi', async () => {
    expect(sleepMinutes('22:30', '06:45')).toBe(495);
    await saveSleep(store, { date: '2026-12-11', bed: '22:30', wake: '06:45', quality: 4 });
    await saveSleep(store, { date: '2026-12-11', bed: '23:00', wake: '06:45', quality: 3 });
    expect(store.all('sleepLogs').filter((x) => !x.deletedAt)).toHaveLength(1);
    expect(checkinDate('2026-12-11')).toBe('2026-12-13');
    await saveCheckin(store, '2026-12-13', { energy: 3, focus: 4 }, 'Am avut mai multă energie la muncă.');
    await expect(saveCheckin(store, '2026-12-13', { energy: 7 }, null)).rejects.toThrow();
  });
});

describe('Health Journey', () => {
  it('analizele la ~4 săptămâni după ultima doză de fier; consultațiile fără dată', async () => {
    await setupConsultPlan(store, { ironStock: null, d3Stock: null, toLibrary: [] });
    await ensureChecklist(store); await ensureChecklist(store);
    const items = store.all('healthItems');
    expect(items).toHaveLength(9);
    const by = (t: string) => items.find((i) => i.title.startsWith(t))!;
    const sups = store.all('supplements'), logs = store.all('doseLogs');
    expect(autoDate(by('Finalizarea tratamentului cu fier'), sups, logs, '2026-12-11')).toBe('2027-03-09');
    expect(autoDate(by('Analize'), sups, logs, '2026-12-11')).toBe('2027-04-06');
    expect(autoDate(by('Începerea etapei'), sups, logs, '2026-12-11')).toBe('2027-03-11');
    expect(autoDate(by('Consult endocrinologic'), sups, logs, '2026-12-11')).toBeNull();
    await saveHealthItem(store, { title: 'Consult endocrinologic', kind: 'consult', date: '2026-12-20', time: '10:30', location: 'Clinica', doctor: null, notes: null, remindDays: 1 }, by('Consult endocrinologic').id);
    expect(healthReminderItems(store.all('healthItems'), '2026-12-11').map((r) => `${r.date} ${r.time}`)).toEqual(['2026-12-19 19:00', '2026-12-20 09:30']);
  });
});

describe('Wellness în Planner, fără dubluri, cu bifări în ambele sensuri', () => {
  it('suplimentele apar în timeline și bifa se sincronizează', async () => {
    await setupConsultPlan(store, { ironStock: 30, d3Stock: 30, toLibrary: [] });
    await syncWellnessPlanner(store, '2026-12-11', TZ);
    await syncWellnessPlanner(store, '2026-12-11', TZ);
    const tasks = () => store.all('tasks').filter((t) => !t.deletedAt && t.wellnessKey);
    const day = tasks().filter((t) => t.wellnessKey!.includes('2026-12-11') && t.wellnessKey!.startsWith('dose|'));
    expect(day.map((t) => t.title).sort()).toEqual(['Fier · 2 capsule', 'Vitamina D · 1 capsulă']);
    expect(tasks().filter((t) => t.wellnessKey!.startsWith('dose|') && t.wellnessKey!.includes('2026-12-12'))).toHaveLength(1); // fără fier
    expect(tasks().some((t) => t.wellnessKey?.startsWith('evening|'))).toBe(false); // doar vitaminele, fără Evening Review
    // bifez în Wellness → activitatea din Planner se bifează
    const it = dosesOn(doseData((k) => store.all(k)), '2026-12-11').find((x) => x.supplement.name.startsWith('Zenyth'))!;
    await toggleTaken(store, it);
    expect(tasks().find((t) => t.wellnessKey === `dose|${it.key}`)!.status).toBe('done');
    // bifez fierul în Planner → se înregistrează administrarea și scade stocul
    const ironTask = day.find((t) => t.title.startsWith('Fier'))!;
    await new Promise((r) => setTimeout(r, 5));
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'tasks', id: ironTask.id, changes: { status: 'done' } }] });
    await syncWellnessPlanner(store, '2026-12-11', TZ);
    expect(store.all('supplements').find((s) => s.name.startsWith('SiderAL'))!.stock!.qty).toBe(28);
    // debifez din Wellness → și Planner se debifează (nu revine)
    await toggleTaken(store, dosesOn(doseData((k) => store.all(k)), '2026-12-11').find((x) => x.supplement.name.startsWith('SiderAL'))!);
    await syncWellnessPlanner(store, '2026-12-11', TZ);
    expect(store.all('tasks').find((t) => t.id === ironTask.id)!.status).not.toBe('done');
    expect(store.all('supplements').find((s) => s.name.startsWith('SiderAL'))!.stock!.qty).toBe(30);
  });

  it('plimbarea bifată în Planner se înregistrează o singură dată', async () => {
    await setupMovementPlan(store, '2026-12-10');
    const md = () => movementData((k) => store.all(k));
    const { syncPlanner } = await import('./movement');
    await syncPlanner(store, md(), '2026-12-14', TZ);
    const t = store.all('tasks').find((x) => !x.deletedAt && x.workoutKey?.startsWith('2026-12-14'))!;
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { status: 'done' } }] });
    await syncWellnessPlanner(store, '2026-12-14', TZ);
    await syncWellnessPlanner(store, '2026-12-14', TZ);
    expect(store.all('workouts').filter((w) => !w.deletedAt && w.planKey === t.workoutKey)).toHaveLength(1);
    expect(splitDay(store.all('workouts'), '2026-12-14').daily).toBe(30);
    await logActivity(store, { type: 'walking', date: '2026-12-14', minutes: 30, planKey: t.workoutKey }); // dublură ignorată
    expect(store.all('workouts').filter((w) => !w.deletedAt && w.planKey === t.workoutKey)).toHaveLength(1);
  });
});

describe('obiceiul „Hidratare” legat de tracker', () => {
  it('o singură sursă: apa din Wellness apare în obicei, +250 din obicei ajunge în tracker', async () => {
    const { createHabit, addToHabit } = await import('./habits');
    await createHabit(store, { title: 'Hidratare', type: 'quantity', color: 'blue', icon: 'droplet', target: 2000, unit: 'ml', quickAdd: 250, frequency: { kind: 'daily' } } as never, '2026-12-11');
    const h = () => store.all('habits').find((x) => x.title === 'Hidratare')!;
    const log = () => store.all('habitLogs').find((l) => !l.deletedAt && l.habitId === h().id && l.date === '2026-12-11');
    await addWater(store, '2026-12-11', 250);
    expect(h().linkedTo).toBe('hydration');
    expect(log()).toMatchObject({ value: 250, status: 'partial' });
    await addToHabit(store, h(), '2026-12-11', 250);
    expect(waterOn(store.all('hydrationLogs'), '2026-12-11')).toBe(500);
    expect(log()!.value).toBe(500);
    await saveWellnessSettings(store, { hydration: { goalMl: 2000, glassMl: 250, ramp: rampFrom('2026-12-11'), reminders: [] } });
    await addWater(store, '2026-12-11', 500);
    expect(h().target).toBe(1000); // ținta obiceiului = obiectivul progresiv al zilei
    expect(log()).toMatchObject({ value: 1000, status: 'done' });
    await undoWater(store, '2026-12-11');
    expect(log()).toMatchObject({ value: 500, status: 'partial' });
  });
});
