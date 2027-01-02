import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { deleteWorkout, editSet, finishWorkout, lastElsewhere, movementData, plannedOn, reopenWorkout, sessionsOn, sessionState, setMachine, startSession, suggestedMinutes, syncPlanner, toggleSet, type StartContext } from './movement';
import { CHALLENGE_TEMPLATES, challengeProgress, minutesOn, saveChallenge, setPaused } from './movementChallenges';
import { addCustomExercise, builtInLibrary, confidenceOf, ensureMovement, entryFor, importLibrary, movementSettings, parseJson, parseLibrary, previewLibrary, saveProfile, seriesKey, setConfidence } from './movementLibrary';
import { activateProgram, agendaOps, applyEdit, editSession, exportProgram, importProgram, importState, moveSession, parseProgram, pauseProgram, sessionIdFor, setSessionSkipped, setShortVersion, syncSessions, taskIdFor, type ActivateOptions } from './movementProgram';
import { deleteBodyEntry, exerciseSeries, exportLibrary, periodStats, saveBodyEntry } from './movementStats';
import { deleteTask, moveTask, setDone } from './tasks';
import { toLocalDate, toLocalTime } from './time';
import type { PlannedSession, Workout } from './types';
import { logActivity } from './movement';
import { setupMovementPlan } from './wellnessDaily';

const TZ = 'Europe/Bucharest', TODAY = '2027-01-02';
/* Programul real se testează local, fără să ajungă în repo: ORA_PROGRAM_JSON=/cale/program.json npx vitest run */
const REAL = process.env.ORA_PROGRAM_JSON;

/** Un program cu aceeași structură: A/B/C + D opțional, varianta scurtă, menținere, pe fiecare parte, cardio. */
function sample(weeks = 12) {
  const r = { min: 60, max: 90 };
  const it = (exerciseId: string, sets: number, a: number, b = a, x = {}) => ({ exerciseId, sets, plannedWeightKg: null, perSide: false, optional: false, repsMin: a, repsMax: b, restSeconds: r, ...x });
  const hold = { exerciseId: 'plank', sets: 2, plannedWeightKg: null, perSide: false, optional: true, holdSecondsMin: 20, holdSecondsMax: 30, restSeconds: r };
  const warm = [{ exerciseId: 'treadmill', minutes: 7, intensity: 'ușoară', alternativeIds: ['stationary-bike'] }], cool = [{ exerciseId: 'treadmill', minutes: 5, intensity: 'ușoară', optional: true }];
  return {
    schemaVersion: 1, kind: 'ora.movement.program', id: 'test-12w-v1', name: 'Test', locale: 'ro-RO', startDate: null, suggestedStartDate: '2027-01-02', timezone: TZ, weekStartsOnProgramStart: true, durationWeeks: weeks,
    requiredSessionsPerWeek: 3, optionalSessionsPerWeek: 1, units: 'kg', activationNote: 'n', scheduleNote: 's', progression: { rule: 'r' },
    firstVisitShortVersion: { title: 'A fresh start', minutes: [25, 40], warmup: { exerciseId: 'treadmill', minutes: 7 }, items: [it('leg-press', 2, 12)], cooldown: { exerciseId: 'treadmill', minutes: 5, optional: true }, countsAs: 'w01-a', note: 'n' },
    challengeTemplates: [{ id: 'x', title: 'X', target: 12 }], sources: [{ title: 'S', url: 'https://acsm.org/' }],
    weeks: Array.from({ length: weeks }, (_, i) => {
      const w = `w${String(i + 1).padStart(2, '0')}`, sets = i < 2 ? 2 : 3;
      const s = (code: string, dayOffset: number, items: unknown[]) => ({ id: `${w}-${code.toLowerCase()}`, code, dayOffset, title: `Sesiunea ${code}`, kind: 'strength', required: true, estimatedMinutes: [35, 55], warmup: warm, warmupSets: 'probă', items, cooldown: cool, newMachineId: null, targetRir: { min: 3, max: 4 } });
      return { week: i + 1, phase: 'Adaptare', goal: 'g', sessions: [s('A', 0, [it('leg-press', sets, 10, 12), it('hip-abductor', 2, 15)]), s('B', 2, [it('chest-press', sets, 12), it('dead-bug', 2, 8, 10, { perSide: true }), hold]), s('C', 4, [it('goblet-squat', sets, 10), it('romanian-deadlift', 2, 10)]),
        { id: `${w}-d`, code: 'D', dayOffset: 5, title: 'Active Recovery', kind: 'recovery', required: false, estimatedMinutes: [20, 30], warmup: [], items: [{ exerciseId: 'treadmill', minutesMin: 10, minutesMax: 15, intensity: 'ușoară', alternativeIds: ['stationary-bike'], optional: false }], cooldown: [], notes: 'ușor' }] };
    }),
  };
}

let store: Store, adapter: MemoryAdapter;
const d = () => movementData((k) => store.all(k));
const ctx = (): StartContext => ({ profiles: store.all('machineProfiles'), mset: movementSettings(store) ?? null });
const parse = (o: unknown) => parseProgram(parseJson(JSON.stringify(o)), store.all('exercises'));
const sess = (src: string) => store.get('plannedSessions', sessionIdFor('test-12w-v1', src))!;
const task = (src: string) => store.get('tasks', taskIdFor(sessionIdFor('test-12w-v1', src)));
const OPT: ActivateOptions = { startDate: TODAY, time: '18:15', locationId: 'area-gym-coresi', agendaOptional: true, replacesWeekly: true };
const activate = async (o: Partial<ActivateOptions> = {}) => { await importProgram(store, parse(sample()), TODAY); await activateProgram(store, 'test-12w-v1', { ...OPT, ...o }, TODAY); };
const all = () => store.all('plannedSessions');
const train = async (s: PlannedSession, kg: number | null, loc = 'area-gym-coresi', date = TODAY) => {
  let w: Workout = await startSession(store, d(), ctx(), { session: s, date, locationId: loc });
  const e = w.exercises.find((x) => x.exerciseId === 'leg-press')!;
  if (kg != null) await editSet(store, store.get('workouts', w.id)!, e.id, e.sets[0].id, { weight: kg });
  for (const x of e.sets) await toggleSet(store, store.get('workouts', w.id)!, e.id, x.id, new Date(), null);
  w = store.get('workouts', w.id)!;
  await finishWorkout(store, w, new Date(), null, { minutes: 40 });
  return store.get('workouts', w.id)!;
};

beforeEach(async () => { adapter = new MemoryAdapter(); store = new Store(adapter); await store.init(); await ensureDefaults(store); await ensureMovement(store); });

describe('biblioteca', () => {
  it('are 47 de exerciții (18 + extensiile 01 și 02) cu ilustrații care există; repetarea nu dublează', async () => {
    expect(store.all('exercises')).toHaveLength(47);
    for (const e of store.all('exercises')) expect(existsSync(`assets/movement/${e.illustration!.asset}`)).toBe(true);
    const n = store.history(500).length;
    await ensureMovement(store);
    const p = await importLibrary(store, builtInLibrary());
    expect(p.unchanged).toBe(47);
    expect(store.history(500).length).toBe(n);
  });
  it('respinge fișiere greșite și ignoră căi din afara aplicației', () => {
    const raw = exportLibrary(store.all('exercises'), movementSettings(store)!) as never as { kind: string; exercises: { illustration: { asset: string }; loadMode: string }[] };
    expect(() => parseLibrary({ ...raw, schemaVersion: 9 })).toThrow(/Versiunea/);
    expect(() => parseLibrary({ ...raw, kind: 'x' })).toThrow();
    expect(() => parseJson('{')).toThrow(/JSON/);
    const evil = structuredClone(raw); evil.exercises[0].illustration.asset = 'https://rău.ro/x.svg';
    expect(parseLibrary(evil).exercises[0].illustration).toBeNull();
    const bad = structuredClone(raw); bad.exercises[0].loadMode = 'tone';
    expect(() => parseLibrary(bad)).toThrow(/încărcare/);
  });
  it('exportul se reimportă identic, inclusiv exercițiile proprii', async () => {
    await addCustomExercise(store, { name: 'Pistol Squat', category: 'lower', loadMode: 'dumbbell_each_kg' });
    const f = parseLibrary(JSON.parse(JSON.stringify(exportLibrary(store.all('exercises'), movementSettings(store)!))));
    expect(previewLibrary(store, f)).toMatchObject({ added: [], updated: [], unchanged: 48 });
  });
  it('familiar nu înseamnă „cu încredere”', async () => {
    const e = store.get('exercises', 'leg-press')!;
    expect(confidenceOf(movementSettings(store), e)).toBe('familiar');
    await setConfidence(store, 'leg-press', 'confident');
    expect(confidenceOf(movementSettings(store), e)).toBe('confident');
  });
});

describe('extensia 01', () => {
  const raw = () => JSON.parse(readFileSync('src/data/movement/exercises-expansion-01.json', 'utf8'));
  const seedOld = async () => { // telefonul cu versiunea anterioară: doar cele 18
    const a = new MemoryAdapter(); const s = new Store(a); await s.init(); await ensureDefaults(s);
    await importLibrary(s, parseLibrary(JSON.parse(readFileSync('src/data/movement/exercises.json', 'utf8'))), 'system');
    return { a, s };
  };
  it('adaugă extensiile la cele 18 fără să atingă programul, sesiunile, agenda, istoricul sau setările', async () => {
    const { a, s } = await seedOld();
    expect(s.all('exercises')).toHaveLength(18);
    await importProgram(s, parseProgram(JSON.parse(JSON.stringify(sample())), s.all('exercises')), TODAY);
    await activateProgram(s, 'test-12w-v1', OPT, TODAY);
    await logActivity(s, { type: 'walking', date: TODAY, minutes: 20 });
    await setConfidence(s, 'leg-press', 'confident');
    const before = new Map([...a.records].map(([k, v]) => [k, JSON.stringify(v)]));
    await ensureMovement(s); await ensureMovement(s);
    expect(s.all('exercises')).toHaveLength(47);
    expect(new Set(s.all('exercises').map((e) => e.name.toLowerCase())).size).toBe(47);
    for (const [k, v] of before) expect(JSON.stringify(a.records.get(k))).toBe(v);
    expect([...a.records.keys()].filter((k) => !before.has(k)).every((k) => k.startsWith('exercises/'))).toBe(true);
  });
  it('importul din fișier e idempotent, doar adaugă, iar alternativele se verifică pe ansamblu', async () => {
    const { s } = await seedOld();
    const ids = s.all('exercises').map((e) => e.id);
    expect(parseLibrary(raw(), ids).warnings).toEqual([]);
    expect((await importLibrary(s, parseLibrary(raw(), ids))).added).toHaveLength(12);
    const f = raw(); f.exercises[0].name = 'Altceva';
    expect(previewLibrary(s, parseLibrary(f, ids))).toMatchObject({ added: [], updated: [], unchanged: 12, warnings: [] });
    for (const e of s.all('exercises')) for (const x of e.alternativeIds) expect(s.get('exercises', x)).toBeDefined();
  });
  it('un exercițiu nou intră într-o sesiune cu valorile lui, fără greutate inventată', async () => {
    const e = (id: string) => entryFor(store.get('exercises', id)!);
    expect(['bulgarian-split-squat', 'step-up', 'bird-dog', 'dead-bug', 'glute-bridge'].map((x) => e(x).perSide)).toEqual([true, true, true, true, false]);
    expect(e('incline-leg-press')).toMatchObject({ loadMode: 'plate_total_kg', weight: null });
    await activate();
    await editSession(store, sess('w02-a'), { entries: sess('w02-a').entries.map((x) => (x.exerciseId === 'leg-press' ? { ...e('incline-leg-press'), id: x.id } : x)) }, 'this', TODAY);
    await train(sess('w01-a'), 40);
    const w = await startSession(store, d(), ctx(), { session: sess('w02-a'), date: '2027-01-09', locationId: 'area-gym-coresi' });
    expect(w.exercises.find((x) => x.exerciseId === 'incline-leg-press')!.sets.every((x) => x.weight === null && !x.done)).toBe(true);
    const f = parse(exportProgram(store.get('trainingPrograms', 'test-12w-v1')!, all()));
    expect(f.unknownExercises).toEqual([]);
  });
});

describe('programul', () => {
  it('se importă fără sesiuni, apoi activarea creează 36 principale + 12 opționale; reimportul nu dublează', async () => {
    const p = parse(sample());
    expect(p.counts).toEqual({ weeks: 12, sessions: 48, required: 36, optional: 12 });
    expect((await importProgram(store, p, TODAY)).state).toBe('new');
    expect(all()).toHaveLength(0);
    await activateProgram(store, 'test-12w-v1', OPT, TODAY);
    expect(all().filter((s) => s.required)).toHaveLength(36);
    expect(all().filter((s) => !s.required)).toHaveLength(12);
    expect(store.all('tasks').filter((t) => t.movementSessionId)).toHaveLength(48);
    const again = parse(sample());
    expect(importState(store, again.file)).toBe('same');
    await importProgram(store, again, TODAY);
    await syncSessions(store, TODAY, TZ);
    expect(all()).toHaveLength(48);
    expect(store.all('tasks').filter((t) => t.movementSessionId)).toHaveLength(48);
    expect(store.all('trainingPrograms')).toHaveLength(1);
  });
  it('datele nu alunecă la schimbarea orei (28 martie 2027)', async () => {
    await activate({ startDate: '2027-02-27' });
    expect(sess('w05-a').date).toBe('2027-03-27');
    expect(sess('w05-b').date).toBe('2027-03-29');
    for (const s of ['w05-a', 'w05-b', 'w12-d']) { const t = task(s)!; expect([toLocalDate(t.start!, TZ), toLocalTime(t.start!, TZ)]).toEqual([sess(s).date, '18:15']); }
  });
  it('un fișier greșit nu schimbă nimic', async () => {
    const before = JSON.stringify([...adapter.records]);
    const cases: [(f: ReturnType<typeof sample>) => void, RegExp][] = [
      [(f) => { (f.weeks[3].sessions[0].items[0] as { sets: number }).sets = -1; }, /serii/],
      [(f) => { (f.weeks[3].sessions[0].items[0] as { repsMax: number }).repsMax = 1; }, /maximul/],
      [(f) => { f.weeks.pop(); }, /conține 11/],
      [(f) => { f.weeks[1].sessions[0].id = 'w01-a'; }, /două ori/],
      [(f) => { f.schemaVersion = 2; }, /Versiunea/],
      [(f) => { (f.weeks[0].sessions[0].items[0] as { plannedWeightKg: unknown }).plannedWeightKg = '20'; }, /greutatea/],
    ];
    for (const [fn, re] of cases) { const f = sample(); fn(f); expect(() => parse(f)).toThrow(re); }
    const f = sample(); (f.weeks[0].sessions[0].items[0] as { exerciseId: string }).exerciseId = 'rocket-jump';
    const p = parse(f);
    expect(p.unknownExercises).toEqual(['rocket-jump']);
    await expect(importProgram(store, p, TODAY)).rejects.toThrow(/necunoscute/);
    expect(JSON.stringify([...adapter.records])).toBe(before);
  });
  it('un eșec la salvare nu lasă programul activat pe jumătate', async () => {
    await importProgram(store, parse(sample()), TODAY);
    adapter.failNext = true;
    await expect(activateProgram(store, 'test-12w-v1', OPT, TODAY)).rejects.toThrow();
    expect(all()).toHaveLength(0);
    expect(store.all('tasks').filter((t) => t.movementSessionId)).toHaveLength(0);
    expect(store.get('trainingPrograms', 'test-12w-v1')!.status).toBe('imported');
  });
  it('exportul păstrează toate detaliile fișierului', async () => {
    await activate();
    const out = exportProgram(store.get('trainingPrograms', 'test-12w-v1')!, all()) as Record<string, unknown>;
    expect({ ...out, startDate: null }).toEqual(sample());
    expect(importState(store, parse(out).file)).toBe('same');
  });
  it('clonarea creează un program separat', async () => {
    await activate();
    const r = await importProgram(store, parse(sample()), TODAY, { asCopy: true });
    expect(r.id).toBe('test-12w-v1-2');
    expect(store.get('trainingPrograms', r.id)!.status).toBe('imported');
    expect(all()).toHaveLength(48);
  });
  it('activarea se anulează dintr-o dată', async () => {
    await activate();
    await store.undo(store.history(1)[0].id);
    expect(all()).toHaveLength(0);
    expect(store.all('tasks').filter((t) => t.movementSessionId)).toHaveLength(0);
  });
  it('înlocuiește zilele de sală din planul vechi doar cât e activ; plimbările rămân', async () => {
    await setupMovementPlan(store, TODAY);
    const gym = () => plannedOn(d(), '2027-01-04').map((p) => p.routine.name);
    expect(gym()).toContain('Sală');
    await syncPlanner(store, d(), TODAY, TZ);
    await activate();
    await syncPlanner(store, d(), TODAY, TZ);
    expect(gym()).toEqual(['Plimbare']);
    expect(store.all('tasks').filter((t) => t.title === 'Sală')).toHaveLength(0);
    expect(store.all('tasks').some((t) => t.title === 'Plimbare')).toBe(true);
    await pauseProgram(store, store.get('trainingPrograms', 'test-12w-v1')!, TODAY);
    expect(gym()).toContain('Sală');
    expect(store.all('tasks').filter((t) => t.movementSessionId)).toHaveLength(0);
    expect(all()).toHaveLength(48);
  });
});

describe('agenda', () => {
  it('mutarea în Movement actualizează același eveniment', async () => {
    await activate();
    const id = task('w01-b')!.id;
    await moveSession(store, sess('w01-b'), '2027-01-05', '19:00', TODAY);
    expect(task('w01-b')!.id).toBe(id);
    expect(toLocalDate(task('w01-b')!.start!, TZ)).toBe('2027-01-05');
    expect(await syncSessions(store, TODAY, TZ)).toBe(0);
    expect(store.all('tasks').filter((t) => t.movementSessionId)).toHaveLength(48);
  });
  it('mutarea în agendă mută sesiunea, fără bucle', async () => {
    await activate();
    await moveTask(store, task('w01-c')!, '2027-01-07', '07:30', TZ);
    await syncSessions(store, TODAY, TZ);
    expect(sess('w01-c')).toMatchObject({ date: '2027-01-07', time: '07:30', moved: true });
    expect(await syncSessions(store, TODAY, TZ)).toBe(0);
  });
  it('ștearsă din agendă: sesiunea rămâne, evenimentul nu reapare', async () => {
    await activate();
    await deleteTask(store, task('w01-d')!);
    await syncSessions(store, TODAY, TZ); await syncSessions(store, TODAY, TZ);
    expect(task('w01-d')).toBeUndefined();
    expect(sess('w01-d').agenda?.hidden).toBe(true);
  });
  it('bifa din agendă notează sesiunea fără serii sau minute inventate și se poate scoate', async () => {
    await activate();
    await setDone(store, task('w01-a')!, true);
    await syncSessions(store, TODAY, TZ);
    const w = store.all('workouts')[0];
    expect(w).toMatchObject({ plannedSessionId: sess('w01-a').id, minutes: null, exercises: [], fromTask: true });
    expect(sessionState(d(), sess('w01-a'))).toBe('done');
    await setDone(store, task('w01-a')!, false);
    await syncSessions(store, TODAY, TZ);
    expect(store.all('workouts')).toHaveLength(0);
  });
  it('omisă: iese din agendă; readusă: revine cu același id', async () => {
    await activate();
    await setSessionSkipped(store, sess('w01-b'), true, TODAY);
    expect(task('w01-b')).toBeUndefined();
    await setSessionSkipped(store, sess('w01-b'), false, TODAY);
    expect(task('w01-b')!.id).toBe(taskIdFor(sess('w01-b').id));
  });
  it('mută tot ce urmează cu același decalaj', async () => {
    await activate();
    await moveSession(store, sess('w02-a'), '2027-01-11', '18:15', TODAY, true);
    expect([sess('w01-b').date, sess('w02-b').date, sess('w12-d').date]).toEqual(['2027-01-04', '2027-01-13', '2027-03-27']);
    expect(agendaOps(store, sess('w02-b'), store.get('trainingPrograms', 'test-12w-v1'), TODAY, TZ).ops).toHaveLength(0);
  });
});

describe('antrenamentul', () => {
  it('pornit, întrerupt, recuperat după închidere, terminat; nimic bifat automat', async () => {
    await activate();
    const w = await startSession(store, d(), ctx(), { session: sess('w01-a'), date: TODAY, locationId: 'area-gym-coresi' });
    expect(w.exercises.every((e) => e.sets.every((s) => !s.done && s.weight == null))).toBe(true);
    const lp = w.exercises.find((e) => e.exerciseId === 'leg-press')!;
    await editSet(store, w, lp.id, lp.sets[0].id, { weight: 30 });
    await editSet(store, store.get('workouts', w.id)!, lp.id, lp.sets[1].id, { weight: 32.5, reps: 9 });
    await toggleSet(store, store.get('workouts', w.id)!, lp.id, lp.sets[0].id, new Date(), null);
    store = new Store(adapter); await store.init(); // aplicația redeschisă
    const back = store.get('workouts', w.id)!;
    expect(back.exercises.find((e) => e.id === lp.id)!.sets.map((s) => [s.weight, s.reps, s.done])).toEqual([[30, 10, true], [32.5, 9, false]]);
    expect((await startSession(store, d(), ctx(), { session: sess('w01-a'), date: TODAY, locationId: null })).id).toBe(w.id); // fără dublură
    await finishWorkout(store, back, new Date(), null, { minutes: 20, partial: true });
    expect(sessionState(d(), sess('w01-a'))).toBe('partial');
    expect(task('w01-a')!.status).toBe('planned');
    await reopenWorkout(store, d(), store.get('workouts', w.id)!);
    await finishWorkout(store, store.get('workouts', w.id)!, new Date(), 'bine', { minutes: 45, difficulty: 3 });
    expect(task('w01-a')!.status).toBe('done');
    expect(store.all('workouts')).toHaveLength(1);
    await deleteWorkout(store, store.get('workouts', w.id)!);
    expect(task('w01-a')!.status).toBe('planned');
  });
  it('valorile negative sau nefinite nu intră; 0 și gol sunt permise', async () => {
    await activate();
    const w = await startSession(store, d(), ctx(), { session: sess('w01-a'), date: TODAY, locationId: null });
    const e = w.exercises[1];
    const set = async (weight: number | null) => { await editSet(store, store.get('workouts', w.id)!, e.id, e.sets[0].id, { weight }); return store.get('workouts', w.id)!.exercises[1].sets[0].weight; };
    expect([await set(-5), await set(NaN), await set(0), await set(null), await set(12.5)]).toEqual([0, null, 0, null, 12.5]);
  });
  it('greutatea se propune doar pe același exercițiu + locație + aparat', async () => {
    await activate();
    const a = await saveProfile(store, { exerciseId: 'leg-press', locationId: 'area-gym-coresi', name: 'Leg Press A', settings: { seat: '4', backrest: ' ' } });
    expect(store.get('machineProfiles', a)!.settings).toEqual({ seat: '4' });
    const b = await saveProfile(store, { exerciseId: 'leg-press', locationId: 'area-gym-unirea', name: 'Leg Press B', settings: {} });
    const first = await train(sess('w01-a'), 40);
    expect(first.exercises.find((e) => e.exerciseId === 'leg-press')!.machineProfileId).toBe(a);
    const same = await startSession(store, d(), ctx(), { session: sess('w02-a'), date: '2027-01-09', locationId: 'area-gym-coresi' });
    const i = same.exercises.findIndex((e) => e.exerciseId === 'leg-press');
    expect(same.exercises[i].sets[0].weight).toBe(40);
    await setMachine(store, d(), ctx(), same, same.exercises[i].id, null);
    expect(store.get('workouts', same.id)!.exercises[i].sets[0].weight).toBeNull();
    await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'delete', collection: 'workouts', id: same.id }] });
    const other = await startSession(store, d(), ctx(), { session: sess('w02-a'), date: '2027-01-09', locationId: 'area-gym-unirea' });
    const o = other.exercises[i];
    expect([o.machineProfileId, o.sets[0].weight]).toEqual([b, null]);
    expect(lastElsewhere(d(), o, 'area-gym-unirea', other.id)!.sets[0].weight).toBe(40);
  });
  it('editarea programului și reimportul nu rescriu istoricul', async () => {
    await activate();
    const w = await train(sess('w01-a'), 40);
    const before = JSON.stringify(w);
    const f = sample(); f.weeks[0].sessions[0].title = 'Alt titlu'; f.weeks[1].sessions[0].title = 'Alt titlu';
    await importProgram(store, parse(f), TODAY);
    await editSession(store, sess('w02-a'), { entries: sess('w02-a').entries.slice(0, 2) }, 'future', TODAY);
    expect(JSON.stringify(store.get('workouts', w.id))).toBe(before);
    expect([sess('w01-a').title, sess('w02-a').title]).toEqual(['Sesiunea A', 'Alt titlu']);
    expect(all()).toHaveLength(48);
  });
  it('o sesiune uitată deschisă propune durata până la ultima serie', async () => {
    await activate();
    const t0 = new Date('2027-01-02T16:00:00Z');
    const w = await startSession(store, d(), ctx(), { session: sess('w01-a'), date: TODAY, locationId: null, now: t0 });
    await toggleSet(store, w, w.exercises[1].id, w.exercises[1].sets[0].id, new Date('2027-01-02T16:30:00Z'), null);
    expect(suggestedMinutes(store.get('workouts', w.id)!, new Date('2027-01-03T08:00:00Z'))).toBe(30);
  });
  it('varianta scurtă înlocuiește sesiunea A, nu adaugă una', async () => {
    await activate();
    await setShortVersion(store, sess('w01-a'), true, TODAY);
    expect(all()).toHaveLength(48);
    expect(sess('w01-a')).toMatchObject({ title: 'A fresh start', estimatedMinutes: [25, 40] });
    expect(sessionsOn(d(), TODAY)).toHaveLength(1);
    await setShortVersion(store, sess('w01-a'), false, TODAY);
    expect(sess('w01-a').title).toBe('Sesiunea A');
  });
});

describe('editare', () => {
  it('doar sesiunea sau și cele viitoare, fără să strice progresia', async () => {
    await activate();
    const s = sess('w01-a');
    const swap = s.entries.map((e) => (e.exerciseId === 'hip-abductor' ? { ...e, exerciseId: 'hip-adductor', name: 'Hip Adductor' } : e));
    await editSession(store, s, { entries: swap }, 'this', TODAY);
    expect(sess('w02-a').entries.some((e) => e.exerciseId === 'hip-abductor')).toBe(true);
    await editSession(store, sess('w02-a'), { entries: sess('w02-a').entries.map((e) => (e.exerciseId === 'hip-abductor' ? { ...e, exerciseId: 'hip-adductor', name: 'Hip Adductor' } : e)) }, 'future', TODAY);
    expect(sess('w05-a').entries.some((e) => e.exerciseId === 'hip-adductor')).toBe(true);
    expect(sess('w05-a').entries.find((e) => e.exerciseId === 'leg-press')!.sets).toBe(3); // progresia rămâne
    expect(sess('w05-b').customized).toBeUndefined();
    await expect(editSession(store, sess('w03-a'), { entries: [] }, 'this', TODAY)).rejects.toThrow();
  });
  it('reordonarea și adăugarea se duc mai departe', () => {
    const e = (id: string, exerciseId = id) => ({ id, exerciseId, name: id, sets: 2, section: 'main' as const });
    const out = applyEdit([e('1', 'a'), e('2', 'b')], [e('2', 'b'), e('9', 'c'), e('1', 'a')], [e('x', 'a'), e('y', 'b')]);
    expect(out.map((x) => x.exerciseId)).toEqual(['b', 'c', 'a']);
  });
});

describe('provocări și progres', () => {
  const start = async (i: number, x = {}) => store.get('movementChallenges', await saveChallenge(store, { ...CHALLENGE_TEMPLATES[i].draft, startDate: TODAY, ...x }))!;
  it('minutele de mers se numără o singură dată, din antrenament și din activități separate', async () => {
    await activate();
    const w = await startSession(store, d(), ctx(), { session: sess('w01-a'), date: TODAY, locationId: null });
    await toggleSet(store, w, w.exercises[0].id, w.exercises[0].sets[0].id, new Date(), null);
    await finishWorkout(store, store.get('workouts', w.id)!, new Date(), null, { minutes: 50 });
    expect(minutesOn(d().workouts, TODAY, 'walking_minutes')).toBe(7);
    await logActivity(store, { type: 'walking', date: TODAY, minutes: 15 });
    expect(minutesOn(d().workouts, TODAY, 'walking_minutes')).toBe(22);
    const c = await start(1);
    expect(challengeProgress(c, d().workouts, null, TODAY)).toMatchObject({ value: 1, target: 30, state: 'active', end: '2027-01-31' });
  });
  it('antrenamentele: din sesiuni unice; ștergerea scade progresul; pauza prelungește perioada', async () => {
    await activate();
    let c = await start(0);
    const w = await train(sess('w01-a'), 20);
    const p = () => challengeProgress(c, d().workouts, null, TODAY);
    expect(p().value).toBe(1); expect(p().value).toBe(1);
    await deleteWorkout(store, w);
    expect(p().value).toBe(0);
    await setPaused(store, c, true, '2027-01-03'); await setPaused(store, store.get('movementChallenges', c.id)!, false, '2027-01-06');
    c = store.get('movementChallenges', c.id)!;
    expect(challengeProgress(c, [], null, '2027-01-06').end).toBe('2027-02-01');
  });
  it('aparatele învățate vin din Gym Confidence', async () => {
    const c = await start(2);
    await setConfidence(store, 'seated-row', 'confident', new Date('2027-01-02T10:00:00Z'));
    expect(challengeProgress(c, [], movementSettings(store)!, TODAY).value).toBe(1);
  });
  it('consecvența separă opționalele, iar aparatele diferite au serii separate', async () => {
    await activate();
    await train(sess('w01-a'), 40);
    await train(sess('w02-a'), 60, 'area-gym-unirea', '2027-01-09');
    expect(exerciseSeries(d()).filter((s) => s.exerciseId === 'leg-press').map((s) => s.points.map((p) => p.weight))).toEqual([[60], [40]]);
    const st = periodStats(d(), TODAY, '2027-01-15', '2027-01-08');
    expect(st.required).toEqual({ done: 2, planned: 4 });
    expect([st.optionalDone, st.workouts, st.minutes]).toEqual([0, 2, 80]);
  });
  it('istoricul vechi (fără id de exercițiu) rămâne și nu se amestecă', () => {
    expect(seriesKey({ key: 'leg press' }, null)).toBe('leg press');
  });
  it('reperele personale nu intră în backup și se șterg de tot', async () => {
    await saveBodyEntry(store, { date: TODAY, photos: [], measurements: { waist: 70.5, hips: null } });
    await expect(saveBodyEntry(store, { date: TODAY, photos: [], measurements: { waist: -1 } })).rejects.toThrow();
    await deleteBodyEntry(store, store.all('bodyEntries')[0]);
    expect(JSON.stringify([...adapter.records]) + JSON.stringify([...adapter.actions])).not.toContain('70.5');
  });
});

describe.runIf(REAL)('programul real', () => {
  it('se citește complet, fără pierderi, și creează 36 + 12 sesiuni', async () => {
    const raw = JSON.parse(readFileSync(REAL!, 'utf8'));
    const p = parseProgram(raw, store.all('exercises'));
    expect(p).toMatchObject({ unknownExercises: [], warnings: [], counts: { weeks: 12, sessions: 48, required: 36, optional: 12 } });
    await importProgram(store, p, TODAY);
    await activateProgram(store, raw.id, OPT, TODAY);
    expect(all()).toHaveLength(48);
    expect({ ...exportProgram(store.get('trainingPrograms', raw.id)!, all()), startDate: null }).toEqual(raw);
  });
});
