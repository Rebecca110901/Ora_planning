import { existsSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import raw from '@/data/movement/workouts-16.json';
import { deleteRoutine, duplicateRoutine, finishWorkout, movementData, saveRoutine, startSession, updateExercises } from './movement';
import { ensureMovement, movementSettings, muscleGroups, planText } from './movementLibrary';
import { addSession, moveSession, removeSession, taskIdFor } from './movementProgram';
import { canLighten, CATEGORIES, ensureWorkouts, importWorkouts, parseWorkouts, previewWorkouts, setBeginner, setFavorite, startArgs, versionOf } from './workoutLibrary';
import type { ID } from './types';

const TODAY = '2027-01-04';
let store: Store;
const d = () => movementData((k) => store.all(k));
const ctx = () => ({ profiles: store.all('machineProfiles'), mset: movementSettings(store) ?? null });
const byId = () => new Map(store.all('exercises').map((e) => [e.id, e]));
const r = (id: ID) => store.get('workoutRoutines', id)!;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); await ensureMovement(store); await ensureWorkouts(store); });

describe('biblioteca de antrenamente', () => {
  it('are cele 16, în toate categoriile, cu exerciții și coperte care există', () => {
    const xs = store.all('workoutRoutines');
    expect(xs).toHaveLength(16);
    expect(CATEGORIES.map((c) => xs.filter((x) => x.category === c.id).length)).toEqual([2, 2, 3, 2, 2, 1, 1, 3]);
    for (const x of xs) {
      expect(existsSync(`assets/movement/${byId().get(x.coverExerciseId!)!.illustration!.asset}`)).toBe(true);
      for (const e of x.exercises) { expect(byId().has(e.exerciseId!)).toBe(true); expect(e.weight).toBeNull(); expect(planText(e)).not.toContain('null'); }
    }
    expect(r('ora-glute-builder').exercises.map((e) => [e.exerciseId, e.sets, e.reps, e.restSec, e.perSide])).toEqual([['hip-thrust', 3, 12, 75, false], ['romanian-deadlift', 3, 10, 75, false], ['bulgarian-split-squat', 3, 10, 75, true], ['cable-kickback', 3, 12, 75, true], ['hip-abductor', 3, 15, 75, false]]);
    expect(r('ora-incline-walk').exercises.map((e) => [e.section, planText(e)])).toEqual([['warmup', '5 min'], ['main', '20 min · înclinație 3–6%'], ['cooldown', '5 min']]);
    expect(['ora-incline-walk', 'ora-mixed-cardio', 'ora-slow-movement', 'ora-quick-core'].map((x) => r(x).type)).toEqual(['walking', 'cardio', 'mobility', 'strength']);
    expect(muscleGroups(byId().get('side-plank')!)).toEqual(['Abdomen și trunchi']);
  });
  it('nu dublează, nu suprascrie modificările și nu readuce singură ce ai șters; la cerere, da', async () => {
    await saveRoutine(store, { ...r('ora-glute-focus'), name: 'Al meu' }, 'ora-glute-focus');
    await deleteRoutine(store, r('ora-quick-core'));
    await ensureWorkouts(store);
    expect(store.all('workoutRoutines')).toHaveLength(15);
    const f = parseWorkouts(raw as never, store.all('exercises'));
    expect(previewWorkouts(store, f)).toMatchObject({ existing: 15, added: [{ id: 'ora-quick-core' }] });
    await importWorkouts(store, f);
    expect(store.all('workoutRoutines')).toHaveLength(16);
    expect(r('ora-glute-focus').name).toBe('Al meu');
  });
  it('importul raportează ce nu se potrivește și le ia pe celelalte', () => {
    const [a, b] = structuredClone(raw.workouts) as unknown as Record<string, unknown>[];
    const f = parseWorkouts({ kind: raw.kind, schemaVersion: 1, workouts: [a, { ...b, id: 'x', exercises: [{ exerciseId: 'nu-exista', sets: 3, reps: 10 }] }, { ...b, id: 'y', category: 'altceva' }, { ...b, id: 'z', exercises: [{ exerciseId: 'plank', sets: 3 }] }, a] }, store.all('exercises'));
    expect([f.workouts.map((x) => x.id), f.missing, f.errors.length]).toEqual([['ora-glute-builder'], ['nu-exista'], 4]);
    expect(() => parseWorkouts({ kind: 'altul', schemaVersion: 1, workouts: [] }, [])).toThrow();
  });
  it('varianta pentru început: 2 serii la forță, cardio și mobilitatea rămân', async () => {
    await setBeginner(store, r('ora-full-body-strength'), true);
    const v = versionOf(r('ora-full-body-strength'), byId());
    expect(v.entries.every((e) => e.sets === 2)).toBe(true);
    expect(v.estMinutes).toBeLessThan(50);
    expect(r('ora-full-body-strength').exercises[0].sets).toBe(3);
    expect(['ora-slow-movement', 'ora-incline-walk', 'ora-quick-booty', 'ora-deep-core'].map((x) => canLighten(r(x), byId()))).toEqual([false, false, false, true]);
  });
});

describe('șablon, programare, istoric', () => {
  it('programat de mai multe ori; mutarea, ștergerea și editarea rămân separate', async () => {
    const t = r('ora-glute-builder'), before = JSON.stringify(t);
    const add = (date: string) => addSession(store, { title: t.name, entries: startArgs(t, byId()).entries, date, time: '18:00', locationId: null, estimatedMinutes: t.estMinutes, routineId: t.id, type: t.type }, TODAY);
    const [a, b, c] = [await add('2027-01-05'), await add('2027-01-05'), await add('2027-01-12')];
    await moveSession(store, store.get('plannedSessions', a)!, '2027-01-08', '18:00', TODAY);
    await removeSession(store, store.get('plannedSessions', c)!);
    expect(JSON.stringify(r(t.id))).toBe(before);
    expect([store.get('plannedSessions', a)!.date, store.get('plannedSessions', b)!.date, store.get('plannedSessions', c)]).toEqual(['2027-01-08', '2027-01-05', undefined]);
    expect([a, b, c].map((x) => !!store.get('tasks', taskIdFor(x)))).toEqual([true, true, false]);
    await saveRoutine(store, { ...t, exercises: t.exercises.slice(0, 1) }, t.id);
    await deleteRoutine(store, r(t.id));
    expect(store.get('plannedSessions', b)!.entries).toHaveLength(5);
  });
  it('sesiunea făcută își păstrează numele, seriile și greutățile după ce șablonul se schimbă', async () => {
    const t = r('ora-quick-upper');
    const w = await startSession(store, d(), ctx(), { ...startArgs(t, byId()), date: TODAY, locationId: null, now: new Date('2027-01-04T16:00:00Z') });
    await updateExercises(store, store.get('workouts', w.id)!, (xs) => xs.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, weight: 20, done: true })) })));
    await finishWorkout(store, store.get('workouts', w.id)!, new Date('2027-01-04T16:22:00Z'));
    const done = JSON.stringify(store.get('workouts', w.id));
    await saveRoutine(store, { ...t, name: 'Altul', exercises: [] }, t.id);
    await deleteRoutine(store, r(t.id));
    expect(JSON.stringify(store.get('workouts', w.id))).toBe(done);
    expect(store.get('workouts', w.id)).toMatchObject({ name: 'Quick Upper', minutes: 22, type: 'strength', routineId: t.id });
  });
  it('cardio și recovery se notează ca atare, nu ca forță, și direct, și din calendar', async () => {
    const t = r('ora-slow-movement');
    const id = await addSession(store, { title: t.name, entries: t.exercises, date: TODAY, time: null, locationId: null, routineId: t.id, type: t.type, intensity: t.intensity }, TODAY);
    const w = await startSession(store, d(), ctx(), { session: store.get('plannedSessions', id)!, date: TODAY, locationId: null });
    expect([w.type, w.intensity]).toEqual(['mobility', 'light']);
  });
  it('favorite și duplicare, cu Anulează', async () => {
    const a = await setFavorite(store, r('ora-deep-core'), true);
    expect(r('ora-deep-core').favorite).toBe(true);
    await store.undo(a.id);
    expect(!!r('ora-deep-core').favorite).toBe(false);
    const copy = r((await duplicateRoutine(store, r('ora-deep-core')))!);
    expect([copy.category, copy.coverExerciseId, copy.exercises.length, copy.exercises[0].id === r('ora-deep-core').exercises[0].id]).toEqual(['core', 'dead-bug', 5, false]);
  });
});
