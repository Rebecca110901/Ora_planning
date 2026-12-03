import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { newId } from '@/data/ids';
import { Store } from '@/data/store';
import {
  byMoment, daysLeft, dayStatus, doseData, doseReminderItems, dosesOn, markSkipped, pauseSupplement, restock, resumeSupplement, saveSupplement,
  scheduledOn, snoozeGroup, stockAlerts, takeAll, toggleTaken, type SupplementDraft,
} from './dose';
import {
  activeWorkout, dayKind, ensureWellnessSettings, exerciseHistory, finishWorkout, lastResult, logActivity, missedRecently, movementData,
  movementReminderItems, movePlanned, pauseWorkout, plannedOn, personalRecords, resumeWorkout, saveRoutine, saveWellnessSettings, setPlan,
  skipPlanned, startWorkout, summarize, syncPlanner, toggleSet, updateExercises, weekProgress, type RoutineDraft,
} from './movement';
import { planNotifications } from './notifications';

const TZ = 'Europe/Bucharest';
let store: Store;
const md = () => movementData((k) => store.all(k));
const dd = () => doseData((k) => store.all(k));

beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  await ensureWellnessSettings(store);
});

const lower: RoutineDraft = {
  name: 'Lower Body', type: 'strength', estMinutes: 45, notes: null,
  exercises: [
    { id: 'e1', name: 'Hip Thrust', sets: 3, reps: 10, weight: 40, restSec: 90 },
    { id: 'e2', name: 'Romanian Deadlift', sets: 3, reps: 8, weight: 30 },
  ],
};

// 2026-11-30 luni … 2026-12-06 duminică
describe('Movement · rutine și plan', () => {
  it('validări; plan săptămânal; mutare și omitere doar pentru o dată', async () => {
    await expect(saveRoutine(store, { ...lower, name: ' ' })).rejects.toThrow(/nume/);
    await expect(saveRoutine(store, { ...lower, exercises: [{ id: 'x', name: 'A', sets: 0 }] })).rejects.toThrow(/seriile/);
    const rid = await saveRoutine(store, lower);
    await setPlan(store, [{ id: 'p1', weekday: 1, routineId: rid, time: '18:00', showInPlanner: false }]);
    expect(plannedOn(md(), '2026-11-30').map((p) => p.routine.name)).toEqual(['Lower Body']);
    expect(plannedOn(md(), '2026-12-07')).toHaveLength(1);
    await movePlanned(store, plannedOn(md(), '2026-12-07')[0], '2026-12-08');
    expect(plannedOn(md(), '2026-12-07')).toEqual([]);
    expect(plannedOn(md(), '2026-12-08')[0]).toMatchObject({ movedFrom: '2026-12-07', time: '18:00' });
    expect(plannedOn(md(), '2026-12-14')).toHaveLength(1);
    await skipPlanned(store, plannedOn(md(), '2026-12-14')[0]);
    expect(plannedOn(md(), '2026-12-14')).toEqual([]);
    expect(plannedOn(md(), '2026-12-21')).toHaveLength(1);
    expect(dayKind(md(), '2026-11-30', '2026-12-02')).toBe('missed');
    expect(dayKind(md(), '2026-12-01', '2026-12-02')).toBe('rest');
  });

  it('planner: doar dacă aleg; fără duplicate; mutarea și omiterea se reflectă', async () => {
    const rid = await saveRoutine(store, lower);
    await setPlan(store, [{ id: 'p1', weekday: 3, routineId: rid, time: '18:00', showInPlanner: true }, { id: 'p2', weekday: 5, routineId: rid, time: null, showInPlanner: false }]);
    await syncPlanner(store, md(), '2026-12-01', TZ);
    await syncPlanner(store, md(), '2026-12-01', TZ);
    const ws = () => store.all('tasks').filter((t) => t.workoutKey && !t.deletedAt);
    expect(ws()).toHaveLength(4);
    expect(ws().every((t) => t.title === 'Lower Body')).toBe(true);
    await skipPlanned(store, plannedOn(md(), '2026-12-02')[0]);
    await syncPlanner(store, md(), '2026-12-01', TZ);
    expect(ws().map((t) => t.workoutKey!.slice(0, 10)).sort()).toEqual(['2026-12-09', '2026-12-16', '2026-12-23']);
    // fără memento dublat din planner
    const plan = planNotifications({ tasks: store.all('tasks'), categories: store.all('categories'), rituals: [], permissions: store.all('permissions')[0], profile: { ...store.all('profile')[0], timezone: TZ }, now: new Date('2026-12-01T08:00:00Z') });
    expect(plan.filter((n) => n.taskId && ws().some((t) => t.id === n.taskId))).toEqual([]);
  });
});

describe('Movement · antrenament activ', () => {
  it('precompletează din ultima sesiune, salvează automat, pauză/reluare, PR, șablonul rămâne neschimbat', async () => {
    const rid = await saveRoutine(store, lower);
    const r = store.get('workoutRoutines', rid)!;
    const w1 = await startWorkout(store, md(), { date: '2026-11-30', routine: r, planKey: null, now: new Date('2026-11-30T16:00:00Z') });
    expect(activeWorkout(md())?.id).toBe(w1.id);
    expect(await startWorkout(store, md(), { date: '2026-11-30', routine: r })).toMatchObject({ id: w1.id });
    const ex = store.get('workouts', w1.id)!.exercises[0];
    expect(ex.sets.map((s) => s.weight)).toEqual([40, 40, 40]);
    for (const s of ex.sets) await toggleSet(store, store.get('workouts', w1.id)!, ex.id, s.id, new Date('2026-11-30T16:10:00Z'), null);
    await finishWorkout(store, store.get('workouts', w1.id)!, new Date('2026-11-30T16:45:00Z'));
    expect(store.get('workouts', w1.id)).toMatchObject({ status: 'done', minutes: 45 });
    expect(lastResult(md(), 'hip thrust')?.sets).toHaveLength(3);

    const w2 = await startWorkout(store, md(), { date: '2026-12-02', routine: r, now: new Date('2026-12-02T16:00:00Z') });
    const ex2 = store.get('workouts', w2.id)!.exercises[0];
    // ajustare rapidă + set suplimentar
    await updateExercises(store, store.get('workouts', w2.id)!, (xs) => xs.map((e) => e.id === ex2.id ? { ...e, sets: [...e.sets.map((s) => ({ ...s, weight: 45 })), { id: newId(), reps: 8, weight: 45, done: false }] } : e));
    const cur = store.get('workouts', w2.id)!;
    await toggleSet(store, cur, ex2.id, cur.exercises[0].sets[0].id, new Date('2026-12-02T16:05:00Z'), 90);
    expect(store.get('workouts', w2.id)!.restUntil).toBe('2026-12-02T16:06:30.000Z');
    await pauseWorkout(store, store.get('workouts', w2.id)!, new Date('2026-12-02T16:10:00Z'));
    await resumeWorkout(store, store.get('workouts', w2.id)!, new Date('2026-12-02T16:30:00Z'));
    const s = summarize(md(), store.get('workouts', w2.id)!);
    expect(s.prs.map((p) => [p.name, p.weight])).toEqual([['Hip Thrust', 45]]);
    await finishWorkout(store, store.get('workouts', w2.id)!, new Date('2026-12-02T16:50:00Z'));
    expect(store.get('workouts', w2.id)!.minutes).toBe(30);
    expect(store.get('workoutRoutines', rid)!.exercises[0]).toMatchObject({ sets: 3, weight: 40 });
    expect(personalRecords(md()).get('hip thrust')).toMatchObject({ weight: 45 });
    expect(exerciseHistory(md(), 'hip thrust').map((h) => h.maxWeight)).toEqual([40, 45]);
  });

  it('terminarea bifează activitatea din planner; activitatea rapidă; obiectiv săptămânal; ratat ieri', async () => {
    const rid = await saveRoutine(store, lower);
    await setPlan(store, [{ id: 'p1', weekday: 2, routineId: rid, time: '18:00', showInPlanner: true }]);
    await syncPlanner(store, md(), '2026-12-01', TZ);
    const p = plannedOn(md(), '2026-12-01')[0];
    const w = await startWorkout(store, md(), { date: '2026-12-01', routine: p.routine, planKey: p.key });
    await finishWorkout(store, store.get('workouts', w.id)!);
    expect(store.all('tasks').find((t) => t.workoutKey === p.key)?.status).toBe('done');
    await expect(logActivity(store, { type: 'walking', date: '2026-12-02', minutes: 0 })).rejects.toThrow(/Durata/);
    await logActivity(store, { type: 'walking', date: '2026-12-02', minutes: 40 });
    await saveWellnessSettings(store, { weeklyGoal: 3 });
    expect(weekProgress(md(), '2026-11-30')).toEqual({ done: 2, goal: 3 });
    expect(missedRecently(md(), '2026-12-09').map((x) => x.routine.name)).toEqual(['Lower Body']);
    await saveWellnessSettings(store, { workoutReminder: '17:00' });
    expect(movementReminderItems(md(), ['2026-12-08', '2026-12-09']).map((x) => x.date)).toEqual(['2026-12-08']);
    expect(movementReminderItems(md(), ['2026-12-01'])).toEqual([]);
  });
});

const vitD: SupplementDraft = {
  name: 'Vitamin D3', dose: 1, doseUnit: 'capsulă', slots: [{ id: 's1', moment: 'morning', time: '08:00' }], frequency: { kind: 'daily' },
  startDate: '2026-12-01', endDate: null, notify: true, status: 'active', pauses: [],
  stock: { enabled: true, qty: 10, unit: 'capsule', perDose: 1, threshold: 5 },
};

describe('Daily Dose', () => {
  it('programul se generează din setări; frecvențe; pauză fără a pierde istoricul', async () => {
    await expect(saveSupplement(store, { ...vitD, name: '' })).rejects.toThrow(/Numele/);
    await expect(saveSupplement(store, { ...vitD, slots: [] })).rejects.toThrow(/moment/);
    const id = await saveSupplement(store, vitD);
    await saveSupplement(store, { ...vitD, name: 'Magnesium', stock: null, slots: [{ id: 's2', moment: 'evening', time: '21:00' }], frequency: { kind: 'weekdays', days: [1, 3, 5] } });
    await saveSupplement(store, { ...vitD, name: 'Fier', stock: null, frequency: { kind: 'every_n', n: 2 }, endDate: '2026-12-05' });
    expect(dosesOn(dd(), '2026-11-30')).toEqual([]);
    expect(dosesOn(dd(), '2026-12-02').map((x) => x.supplement.name)).toEqual(['Vitamin D3', 'Magnesium']);
    expect(dosesOn(dd(), '2026-12-03').map((x) => x.supplement.name)).toEqual(['Fier', 'Vitamin D3']);
    expect(byMoment(dosesOn(dd(), '2026-12-02')).map((g) => g.moment)).toEqual(['morning', 'evening']);
    expect(scheduledOn(store.all('supplements').find((s) => s.name === 'Fier')!, '2026-12-07')).toBe(false);
    await toggleTaken(store, dosesOn(dd(), '2026-12-02')[0]);
    await pauseSupplement(store, store.get('supplements', id)!, '2026-12-04');
    expect(dosesOn(dd(), '2026-12-05').map((x) => x.supplement.name)).not.toContain('Vitamin D3');
    expect(dosesOn(dd(), '2026-12-02')[0].log?.status).toBe('taken');
    await resumeSupplement(store, store.get('supplements', id)!, '2026-12-06');
    expect(dosesOn(dd(), '2026-12-06').map((x) => x.supplement.name)).toContain('Vitamin D3');
    expect(dosesOn(dd(), '2026-12-05').map((x) => x.supplement.name)).not.toContain('Vitamin D3');
  });

  it('stocul scade o singură dată, revine la anulare; restock; zile rămase; alerte', async () => {
    const id = await saveSupplement(store, vitD);
    const item = () => dosesOn(dd(), '2026-12-02')[0];
    await toggleTaken(store, item());
    expect(store.get('supplements', id)!.stock!.qty).toBe(9);
    await takeAll(store, [item()]);
    expect(store.get('supplements', id)!.stock!.qty).toBe(9);
    expect(store.all('doseLogs')).toHaveLength(1);
    await toggleTaken(store, item());
    expect(store.get('supplements', id)!.stock!.qty).toBe(10);
    await markSkipped(store, item());
    expect(item().log?.status).toBe('skipped');
    expect(store.get('supplements', id)!.stock!.qty).toBe(10);
    expect(daysLeft(store.get('supplements', id)!, '2026-12-02')).toBe(10);
    expect(stockAlerts(dd(), '2026-12-02')).toEqual([]);
    for (const d of ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']) await toggleTaken(store, dosesOn(dd(), d)[0]);
    expect(stockAlerts(dd(), '2026-12-07')[0].text).toMatch(/mai ai 5 capsule/);
    await restock(store, store.get('supplements', id)!, 60);
    expect(store.get('supplements', id)!.stock!.qty).toBe(65);
    const half = await saveSupplement(store, { ...vitD, name: 'Colagen', dose: 10, doseUnit: 'g', stock: { enabled: true, qty: 300, unit: 'g', perDose: 10, threshold: 30 } });
    await toggleTaken(store, dosesOn(dd(), '2026-12-02').find((x) => x.supplement.id === half)!);
    expect(store.get('supplements', half)!.stock!.qty).toBe(290);
  });

  it('calendar: complet / parțial / neconfirmat / neutru', async () => {
    await saveSupplement(store, { ...vitD, stock: null });
    await saveSupplement(store, { ...vitD, name: 'Omega 3', stock: null });
    await takeAll(store, dosesOn(dd(), '2026-12-01'));
    await toggleTaken(store, dosesOn(dd(), '2026-12-02')[0]);
    expect(dayStatus(dd(), '2026-12-01', '2026-12-04')).toBe('complete');
    expect(dayStatus(dd(), '2026-12-02', '2026-12-04')).toBe('partial');
    expect(dayStatus(dd(), '2026-12-03', '2026-12-04')).toBe('none');
    expect(dayStatus(dd(), '2026-12-05', '2026-12-04')).toBe('neutral');
    expect(dayStatus(dd(), '2026-11-29', '2026-12-04')).toBe('neutral');
  });

  it('notificări grupate pe oră, oprite după confirmare; „remind me later”', async () => {
    await saveSupplement(store, { ...vitD, stock: null });
    await saveSupplement(store, { ...vitD, name: 'Omega 3', stock: null });
    await saveSupplement(store, { ...vitD, name: 'Magnesium', stock: null, notify: false, slots: [{ id: 'm', moment: 'evening', time: '21:00' }] });
    const now = new Date('2026-12-02T05:00:00Z');
    let items = doseReminderItems(dd(), ['2026-12-02'], now);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ time: '08:00', title: 'Your daily dose of care.' });
    expect(items[0].body).toMatch(/Omega 3, Vitamin D3/);
    await toggleTaken(store, dosesOn(dd(), '2026-12-02').find((x) => x.supplement.name === 'Vitamin D3')!);
    items = doseReminderItems(dd(), ['2026-12-02'], now);
    expect(items[0].body).not.toMatch(/Vitamin D3/);
    const st = store.all('wellnessSettings')[0];
    await snoozeGroup(store, st.id, st.doseSnoozes, '2026-12-02', '08:00', 30, new Date('2026-12-02T06:05:00Z'));
    items = doseReminderItems(dd(), ['2026-12-02'], new Date('2026-12-02T06:06:00Z'));
    expect(items.find((x) => x.key.startsWith('dose:snooze'))?.fireAt).toBe('2026-12-02T06:35:00.000Z');
    await takeAll(store, dosesOn(dd(), '2026-12-02'));
    expect(doseReminderItems(dd(), ['2026-12-02'], now)).toEqual([]);
  });
});
