import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { addToWorkout, deleteRoutine, deleteWorkout, editLog, finishWorkout, lastNote, logActivity, movementData, restoreWorkout, saveRoutine, sessionsOn, startSession, toggleSet, updateExercises } from './movement';
import { challengeProgress, CHALLENGE_TEMPLATES, goalText, previewRules, restartChallenge, rules, saveChallenge, validateChallenge, addEntry, toggleCheckIn, type ChallengeDraft } from './movementChallenges';
import { addCustomExercise, builtInLibrary, deleteCustomExercise, editCustomExercise, ensureMovement, entryFor, equipmentOf, filterExercises, movementSettings, muscleGroups } from './movementLibrary';
import { effectiveMinutes, energyOf, totalEnergy } from './movementMinutes';
import { addSession, duplicateSession, editSession, moveSession, originalDate, programChanges, removeSession, restoreProgram, restoreSession, sessionIdFor, setSessionSkipped, swapSessions, syncSessions, taskIdFor, activateProgram } from './movementProgram';
import { exerciseSeries, periodStats, victories } from './movementStats';
import { splitDay } from './wellnessDaily';
import type { MovementChallenge, TrainingProgram, Workout } from './types';

const TZ = 'Europe/Bucharest', TODAY = '2027-01-04';
let store: Store;
const d = () => movementData((k) => store.all(k));
const ctx = () => ({ profiles: store.all('machineProfiles'), mset: movementSettings(store) ?? null });
const def = (id: string) => store.get('exercises', id)!;
const P = 'prog';
const sess = (src: string) => store.get('plannedSessions', sessionIdFor(P, src))!;
const task = (id: string) => store.get('tasks', taskIdFor(id));
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); await ensureMovement(store); });

async function program() {
  const e = (id: string) => ({ ...entryFor(def(id)), id: `t-${id}`, sets: 2 });
  const s = (w: number, code: string, dayOffset: number) => ({ id: `w${w}-${code}`, code, dayOffset, title: `Sesiunea ${code}`, kind: 'strength' as const, required: true, estimatedMinutes: [40, 50] as [number, number], entries: [e('leg-press'), e('chest-press')] });
  const rec = { ...store.base('import', { id: P }), name: 'P', schemaVersion: 1, startDate: null, timezone: TZ, durationWeeks: 2, requiredPerWeek: 2, optionalPerWeek: 0, progression: {}, short: null, status: 'imported', extras: { challengeTemplates: [], sources: [], weekStartsOnProgramStart: true, units: 'kg', locale: 'ro-RO' }, weeks: [1, 2].map((w) => ({ week: w, phase: '', goal: '', sessions: [s(w, 'A', 0), s(w, 'B', 2)] })) } as unknown as TrainingProgram;
  await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'put', collection: 'trainingPrograms', record: rec }] });
  await activateProgram(store, P, { startDate: TODAY, time: '18:00', locationId: null, agendaOptional: true, replacesWeekly: false }, TODAY);
}
const train = async (src: string, kg = 30, note?: string, now = new Date('2027-01-04T16:00:00Z')) => {
  const s = sess(src);
  const w = await startSession(store, d(), ctx(), { session: s, date: s.date, locationId: null, now });
  const live = () => store.get('workouts', w.id)!;
  await updateExercises(store, live(), (xs) => xs.map((x) => ({ ...x, note: x.exerciseId === 'leg-press' ? note : null, sets: x.sets.map((y) => ({ ...y, weight: kg, done: true })) })));
  await finishWorkout(store, live(), new Date(now.getTime() + 50 * 60000));
  return live();
};
const walk = (date: string, minutes: number, x = {}) => logActivity(store, { type: 'walking', date, minutes, intensity: 'light', ...x }) as Promise<Workout>;
const challenge = async (x: Partial<ChallengeDraft>) => { const id = await saveChallenge(store, { title: 'C', metric: 'active_days', target: 15, dailyMinutes: 30, cadence: null, perWeek: null, startDate: '2027-01-02', durationDays: 30, restWeekdays: [], ...x }); return () => store.get('movementChallenges', id)!; };
const prog = (c: MovementChallenge, today = TODAY) => challengeProgress(c, d().workouts, ctx().mset, today);

describe('planul se adaptează', () => {
  it('mutare, revenire la data inițială, Planner și anulare, într-un singur pas', async () => {
    await program();
    await moveSession(store, sess('w1-A'), '2027-01-05', '07:30', TODAY);
    expect([sess('w1-A').moved, task(`${P}/w1-A`)!.start]).toEqual([true, '2027-01-05T05:30:00.000Z']);
    expect(originalDate(sess('w1-A'), store.get('trainingPrograms', P))).toBe(TODAY);
    expect(await syncSessions(store, TODAY, TZ)).toBe(0);
    await store.undo(store.history(1)[0].id);
    expect([sess('w1-A').date, task(`${P}/w1-A`)!.start]).toEqual([TODAY, '2027-01-04T16:00:00.000Z']);
    await moveSession(store, sess('w1-A'), '2027-01-05', null, TODAY);
    await moveSession(store, sess('w1-A'), TODAY, '18:00', TODAY);
    expect(sess('w1-A').moved).toBe(false);
  });
  it('schimbul de zile, copia și o sesiune ratată care rămâne neatinsă', async () => {
    await program();
    await swapSessions(store, sess('w1-A'), sess('w1-B'), TODAY);
    expect([sess('w1-A').date, sess('w1-B').date]).toEqual(['2027-01-06', TODAY]);
    const id = await duplicateSession(store, sess('w1-B'), '2027-01-09', null, TODAY);
    expect(task(id)!.allDayDate).toBe('2027-01-09');
    await syncSessions(store, '2027-01-08', TZ);
    expect([sess('w1-B').status, store.all('workouts').length, task(`${P}/w1-B`)!.status]).toEqual(['planned', 0, 'planned']);
  });
  it('ștearsă din program dispare și din agendă; programul restaurat o readuce, fără să atingă istoricul', async () => {
    await program();
    const done = await train('w1-A');
    await removeSession(store, sess('w1-B'));
    expect([sessionsOn(d(), '2027-01-06').length, task(`${P}/w1-B`)]).toEqual([0, undefined]);
    await setSessionSkipped(store, sess('w2-A'), true, TODAY);
    await editSession(store, sess('w2-B'), { title: 'Altfel', entries: sess('w2-B').entries.slice(0, 1) }, 'this', TODAY);
    await moveSession(store, sess('w2-B'), '2027-01-20', null, TODAY);
    const own = await addSession(store, { title: 'Al meu', date: '2027-01-07', time: null, entries: [entryFor(def('plank'))], locationId: null }, TODAY);
    const p = store.get('trainingPrograms', P)!;
    expect(programChanges(store, p)).toBe(3);
    await restoreProgram(store, p, TODAY);
    expect(programChanges(store, p)).toBe(0);
    expect([sess('w1-B').status, sess('w2-A').status, sess('w2-B').title, sess('w2-B').date, sess('w2-B').entries.length]).toEqual(['planned', 'planned', 'Sesiunea B', '2027-01-13', 2]);
    expect([!!task(`${P}/w1-B`), !!store.get('plannedSessions', own), store.get('workouts', done.id)!.exercises]).toEqual([true, true, done.exercises]);
  });
  it('varianta originală a unei sesiuni; „viitoare de același tip” merge și la șabloane', async () => {
    await program();
    await editSession(store, sess('w1-A'), { entries: [] .concat(sess('w1-A').entries.slice(0, 1) as never) }, 'this', TODAY);
    await restoreSession(store, sess('w1-A'), TODAY);
    expect([sess('w1-A').entries.length, sess('w1-A').customized]).toEqual([2, false]);
    const r = await saveRoutine(store, { name: 'Glute', type: 'strength', estMinutes: 40, notes: null, exercises: [entryFor(def('hip-thrust'))] });
    const add = (date: string) => addSession(store, { title: 'Glute', date, time: null, entries: store.get('workoutRoutines', r)!.exercises, locationId: null, routineId: r }, TODAY);
    const [a, b] = [await add('2027-01-05'), await add('2027-01-12')];
    const g = (id: string) => store.get('plannedSessions', id)!;
    await editSession(store, g(a), { entries: [...g(a).entries, entryFor(def('plank'))] }, 'future', TODAY);
    expect([g(a).entries.length, g(b).entries.length]).toEqual([2, 2]);
    await restoreSession(store, g(a), TODAY);
    expect([g(a).entries.length, g(b).entries.length]).toEqual([1, 2]);
    await deleteRoutine(store, store.get('workoutRoutines', r)!);
    expect([!!g(b), !!store.get('workoutRoutines', r)]).toEqual([true, false]);
  });
});

describe('antrenamentul deschis', () => {
  it('se editează și revine la original, cu seriile bifate păstrate; seria se debifează', async () => {
    await program();
    const w = await startSession(store, d(), ctx(), { session: sess('w1-A'), date: TODAY, locationId: null });
    const live = () => store.get('workouts', w.id)!;
    const e0 = live().exercises[0];
    await toggleSet(store, live(), e0.id, e0.sets[0].id, new Date(), null);
    await addToWorkout(store, d(), ctx(), live(), entryFor(def('plank')));
    await updateExercises(store, live(), (xs) => xs.filter((x) => x.exerciseId !== 'chest-press').map((x) => (x.id === e0.id ? { ...x, sets: [x.sets[0]] } : x)));
    await restoreWorkout(store, d(), ctx(), live(), sess('w1-A').entries);
    expect(live().exercises.map((x) => [x.exerciseId, x.sets.map((s) => s.done)])).toEqual([['leg-press', [true, false]], ['chest-press', [false, false]]]);
    await toggleSet(store, live(), e0.id, live().exercises[0].sets[0].id, new Date(), null);
    expect(live().exercises[0].sets[0].done).toBe(false);
    // rezistă la închiderea aplicației
    expect(d().workouts.find((x) => x.id === w.id)!.status).toBe('active');
  });
  it('ultima notiță, record și victorii doar din fapte', async () => {
    await program();
    const a = await train('w1-A', 30, 'scaun 4');
    expect(a.minutes).toBe(50);
    expect(lastNote(d(), { key: 'leg press', exerciseId: 'leg-press' })).toEqual({ date: TODAY, text: 'scaun 4' });
    const x = { challenges: [], mset: ctx().mset, weekStart: TODAY };
    expect(victories(d(), a, x)).toEqual(['Primul tău antrenament în Ora.']);
    const b = await train('w1-B', 35, undefined, new Date('2027-01-06T16:00:00Z'));
    expect(victories(d(), b, x)[0]).toBe('Record personal la Leg Press: 35 kg.');
    const c = await train('w2-A', 35, undefined, new Date('2027-01-11T16:00:00Z'));
    expect(victories(d(), c, { ...x, weekStart: '2027-01-11' })).toEqual([]);
    const pts = exerciseSeries(d()).find((s) => s.exerciseId === 'leg-press')!.points;
    expect([pts[0].weight, pts.at(-1)!.weight, pts[0].note, pts[1].log.length]).toEqual([30, 35, 'scaun 4', 2]);
  });
});

describe('minute și calorii', () => {
  it('partea suprapusă se numără o dată; fără oră nu se ghicește nimic', async () => {
    await program();
    const w = await train('w1-A'); // 18:00–18:50
    const inside = await walk(TODAY, 20, { startedAt: '2027-01-04T16:40:00Z' });
    await walk(TODAY, 15);
    const eff = effectiveMinutes(d().workouts);
    expect([eff.get(w.id), eff.get(inside.id)]).toEqual([50, 10]);
    expect(periodStats(d(), TODAY, TODAY, TODAY)).toMatchObject({ minutes: 75, strengthMinutes: 50, strength: 1, activities: 2, activeDays: 1, sets: 4, energy: null });
    expect(splitDay(d().workouts, TODAY)).toMatchObject({ light: 25, vigorous: 50 });
  });
  it('estimarea cere durată, tip și greutate; valoarea ta are întâietate', async () => {
    const w = await walk(TODAY, 60);
    expect(energyOf(w)).toBeNull();
    expect(energyOf(w, 60)).toEqual({ kcal: 108, estimated: true });
    expect(energyOf({ ...w, calories: 150 }, 60)).toEqual({ kcal: 150, estimated: false });
    expect(energyOf({ ...w, type: 'other' }, 60)).toBeNull();
    // 10 minute de bandă dintr-un antrenament de 40 nu se adaugă peste durată
    const s = { ...w, type: 'strength', minutes: 40, intensity: null, exercises: [{ id: 'e', name: 'T', key: 't', exerciseId: 'treadmill', loadMode: 'cardio_time', sets: [{ id: 's', done: true, minutes: 10 }] }] } as Workout;
    expect(energyOf(s, 60)!.kcal).toBe(Math.round(1.8 * 10 + 2.5 * 30));
    expect(totalEnergy([w, { ...w, id: 'x', type: 'other' }], 60)).toEqual({ kcal: 108, estimated: true, missing: 1 });
  });
  it('corectarea și ștergerea unei activități', async () => {
    const w = await walk(TODAY, 30, { startedAt: '2027-01-04T10:00:00Z', distanceKm: 2.5, notes: ' parc ' });
    await editLog(store, w, { date: '2027-01-03', minutes: 40, name: 'Plimbare' });
    expect(store.get('workouts', w.id)).toMatchObject({ date: '2027-01-03', minutes: 40, name: 'Plimbare', startedAt: '2027-01-03T10:00:00.000Z', notes: 'parc' });
    await expect(editLog(store, w, { minutes: 0 })).rejects.toThrow('Durata');
    await expect(async () => editLog(store, w, { calories: 9000 })).rejects.toThrow('Caloriile');
  });
});

describe('provocări', () => {
  it('30 de minute în 15 zile: zile unice, minute adunate, recalculare după ștergere', async () => {
    const c = await challenge({});
    expect(goalText(c())).toBe('30 de minute de mișcare în 15 zile diferite');
    const a = await walk('2027-01-03', 15); await walk('2027-01-03', 15); await walk('2027-01-03', 40);
    await walk(TODAY, 10);
    expect(prog(c())).toMatchObject({ value: 1, target: 15, today: 'Azi: 10/30 minute', need: 'Mai ai nevoie de 14 zile active.', state: 'active' });
    const only = await challenge({ types: ['walking'], target: 1 });
    await editLog(store, a, { minutes: 1 });
    expect(prog(only())).toMatchObject({ value: 1, state: 'complete', completedOn: '2027-01-03' });
    for (const w of d().workouts.filter((x) => x.date === '2027-01-03' && x.minutes === 40)) await deleteWorkout(store, w);
    expect([prog(c()).value, prog(only()).value]).toEqual([0, 0]);
  });
  it('tipurile eligibile: un antrenament contribuie la mers doar cu banda', async () => {
    await program();
    await train('w1-A');
    const [all, mers, forta] = [await challenge({}), await challenge({ types: ['walking'] }), await challenge({ metric: 'workouts', types: ['strength'], target: 3 })];
    expect([prog(all()).value, prog(mers()).value, prog(forta()).value]).toEqual([1, 0, 1]);
  });
  it('zile la rând, cu azi în așteptare; total de minute; notat de mine', async () => {
    const s = await challenge({ metric: 'streak', target: 3, dailyMinutes: 10 });
    await walk('2027-01-02', 10); await walk('2027-01-03', 10);
    expect(prog(s())).toMatchObject({ value: 2, best: 2, need: 'Mai ai nevoie de 1 zi la rând.' });
    expect(prog(s(), '2027-01-05')).toMatchObject({ value: 0, best: 2 });
    await walk(TODAY, 12);
    expect(prog(s(), '2027-01-09')).toMatchObject({ value: 3, state: 'complete', completedOn: TODAY });
    const m = await challenge({ metric: 'total_minutes', target: 100, dailyMinutes: null });
    expect(prog(m())).toMatchObject({ value: 32, need: 'Mai ai nevoie de 68 minute.' });
    const x = await challenge({ metric: 'custom', target: 10, unitLabel: 'ture' });
    await addEntry(store, x(), TODAY, 4);
    expect(prog(x())).toMatchObject({ value: 4, unit: 'ture' });
    const t = await challenge({ manual: true, target: 2 });
    await toggleCheckIn(store, t(), TODAY);
    expect([prog(t()).value, goalText(t())]).toEqual([1, 'O bifă pusă de tine în 2 zile diferite']);
  });
  it('regulile noi se văd înainte de salvare; reînceperea păstrează provocarea veche', async () => {
    const c = await challenge({});
    await walk('2027-01-03', 20);
    expect(previewRules(c(), { ...c(), dailyMinutes: 20 }, d().workouts, null, TODAY).value).toBe(1);
    expect(prog(c()).value).toBe(0);
    const id = await restartChallenge(store, c(), TODAY);
    expect([c().status, store.get('movementChallenges', id)!.startDate]).toEqual(['ended', TODAY]);
    expect(validateChallenge({ ...c(), target: 40 })).toMatch('30 zile');
    for (const t of CHALLENGE_TEMPLATES) { expect(validateChallenge({ ...t.draft, startDate: TODAY })).toBeNull(); expect(rules(t.draft).length).toBeGreaterThan(1); }
  });
});

describe('biblioteca', () => {
  it('filtre și exerciții proprii', async () => {
    const xs = store.all('exercises');
    expect(xs.every((e) => ['cardio', 'recovery'].includes(e.category) || muscleGroups(e).length > 0)).toBe(true);
    expect(filterExercises(xs, { muscle: 'Brațe' }).some((e) => e.id === 'leg-press')).toBe(false);
    expect(filterExercises(xs, { equipment: 'Gantere' }).map((e) => e.id).sort()).toEqual(['biceps-curl', 'dumbbell-row', 'goblet-squat', 'lateral-raises', 'overhead-triceps-extension', 'reverse-lunge', 'romanian-deadlift', 'sumo-squat']);
    const e = await addCustomExercise(store, { name: 'Hip Hinge', nameRo: 'Balama', category: 'lower', loadMode: 'total_kg', notes: 'pas 1\n\npas 2', muscles: ['Fesieri'] });
    expect([e.execution, muscleGroups(e), equipmentOf(e)]).toEqual([['pas 1', 'pas 2'], ['Fesieri'], 'Bară sau discuri']);
    await editCustomExercise(store, e, { name: 'Hinge', category: 'lower', loadMode: 'total_kg' });
    await deleteCustomExercise(store, store.get('exercises', e.id)!);
    await expect(deleteCustomExercise(store, def('leg-press'))).rejects.toThrow();
    await ensureMovement(store);
    expect(store.all('exercises').length).toBe(builtInLibrary().exercises.length);
  });
});
