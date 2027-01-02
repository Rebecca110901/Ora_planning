/**
 * Wellness · Movement — rutine reutilizabile, plan săptămânal, antrenament activ, activități rapide,
 * istoric și recorduri personale. „Configure once. Use effortlessly.”
 *
 * - Planul (zi a săptămânii → rutină) se repetă; o dată anume se poate sări sau muta fără a schimba
 *   săptămânile următoare (PlanOverride).
 * - Sesiunea salvează exercițiile efectiv făcute (copie) → modificarea rutinei nu schimbă istoricul,
 *   iar „Finish workout” nu modifică șablonul.
 * - Antrenamentele apar în planner doar dacă intrarea are showInPlanner (activități reale cu workoutKey,
 *   create/șterse idempotent, fără duplicate).
 */
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { effectiveMinutes, workoutMinutes } from './movementMinutes';
import { defaultProfileId, hasWeight, isCardio, isHold, seriesKey } from './movementLibrary';
import { taskIdFor } from './movementProgram';
import { draftToFields } from './tasks';
import { addDays, toLocalDate, weekday } from './time';
import { phaseFor, planFor } from './wellnessDaily';
import type { Intensity, ExerciseLog, ExerciseTemplate, ID, Instant, LocalDate, LocalTime, MachineProfile, MovementSettings, MovementType, PlanEntry, PlannedSession, PlanOverride, SetLog, Task, TrainingProgram, WellnessSettings, Workout, WorkoutRoutine } from './types';

export const TYPE_LABEL: Record<MovementType, string> = {
  strength: 'Strength training', pilates: 'Pilates', cardio: 'Cardio', stretching: 'Stretching', mobility: 'Mobility', yoga: 'Yoga',
  walking: 'Walking', running: 'Running', cycling: 'Cycling', other: 'Other',
};
export const QUICK_TYPES: MovementType[] = ['walking', 'cardio', 'stretching', 'mobility', 'cycling', 'pilates', 'yoga', 'running', 'other'];

export interface MovementData {
  routines: WorkoutRoutine[];
  overrides: PlanOverride[];
  workouts: Workout[];
  settings: WellnessSettings | null;
  /** programul pe săptămâni și sesiunile lui datate */
  programs: TrainingProgram[];
  sessions: PlannedSession[];
}

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);
type Get = (k: 'workoutRoutines' | 'planOverrides' | 'workouts' | 'wellnessSettings' | 'trainingPrograms' | 'plannedSessions') => unknown[];

export function movementData(get: Get): MovementData {
  return {
    routines: live(get('workoutRoutines') as WorkoutRoutine[]),
    overrides: live(get('planOverrides') as PlanOverride[]),
    workouts: live(get('workouts') as Workout[]),
    settings: live(get('wellnessSettings') as WellnessSettings[])[0] ?? null,
    programs: live((get('trainingPrograms') ?? []) as TrainingProgram[]),
    sessions: live((get('plannedSessions') ?? []) as PlannedSession[]).filter((s) => s.status !== 'removed'),
  };
}

/* ---------- Sesiunile din program ---------- */

export const activeProgram = (d: Pick<MovementData, 'programs'>) => d.programs.find((p) => p.status === 'active') ?? null;
/** Sesiunile dintr-o zi: cele din programul activ și cele adăugate de tine. */
export function sessionsOn(d: MovementData, date: LocalDate) {
  const p = activeProgram(d);
  return d.sessions.filter((s) => s.date === date && (!s.programId || s.programId === p?.id)).sort((a, b) => Number(b.required) - Number(a.required) || (a.time ?? '99').localeCompare(b.time ?? '99') || (a.code ?? '').localeCompare(b.code ?? ''));
}
export type SessionState = 'done' | 'partial' | 'active' | 'skipped' | 'planned';
export function sessionState(d: Pick<MovementData, 'workouts'>, s: PlannedSession): SessionState {
  const ws = d.workouts.filter((w) => w.plannedSessionId === s.id);
  if (ws.some((w) => w.status !== 'done')) return 'active';
  if (ws.some((w) => !w.partial)) return 'done';
  if (ws.length) return 'partial';
  return s.status === 'skipped' ? 'skipped' : 'planned';
}
export const sessionLog = (d: Pick<MovementData, 'workouts'>, s: PlannedSession) => d.workouts.filter((w) => w.plannedSessionId === s.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
export function nextSession(d: MovementData, after: LocalDate) {
  const p = activeProgram(d);
  return d.sessions.filter((s) => s.date > after && (!s.programId || s.programId === p?.id) && sessionState(d, s) === 'planned').sort((a, b) => a.date.localeCompare(b.date) || Number(b.required) - Number(a.required))[0] ?? null;
}
/** Cât ține programul, zilele de forță din planul săptămânal vechi sunt înlocuite (planul rămâne salvat și revine la final). */
function replacedByProgram(d: MovementData, date: LocalDate) {
  const p = activeProgram(d);
  return !!p?.replacesWeekly && !!p.startDate && date >= p.startDate && date < addDays(p.startDate, p.durationWeeks * 7);
}

export const exerciseKey = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/* ---------- Setări ---------- */

export const DEFAULT_SETTINGS = { plan: [] as PlanEntry[], weeklyGoal: null, autoRest: false, defaultRestSec: 90, workoutReminder: null, doseSnoozes: [] };

export async function ensureWellnessSettings(store: Store) {
  const cur = live(store.all('wellnessSettings'))[0];
  if (cur) return cur;
  const rec: WellnessSettings = { ...store.base('system'), ...DEFAULT_SETTINGS };
  await store.commit({ actor: 'system', kind: 'wellness.setup', description: 'Wellness: setări', ops: [{ type: 'put', collection: 'wellnessSettings', record: rec }], idempotencyKey: 'wellness.settings' });
  return live(store.all('wellnessSettings'))[0];
}

export async function saveWellnessSettings(store: Store, changes: Partial<Omit<WellnessSettings, keyof import('./types').BaseEntity>>, description = 'Setări Wellness') {
  const st = await ensureWellnessSettings(store);
  if (changes.weeklyGoal != null && (!Number.isInteger(changes.weeklyGoal) || changes.weeklyGoal < 1 || changes.weeklyGoal > 21)) throw new Error('Obiectivul săptămânal e între 1 și 21.');
  await store.commit({ actor: 'user', kind: 'wellness.settings', description, ops: [{ type: 'patch', collection: 'wellnessSettings', id: st.id, changes }] });
}

/* ---------- Rutine ---------- */

export type RoutineDraft = Pick<WorkoutRoutine, 'name' | 'type' | 'estMinutes' | 'exercises' | 'notes'> & Partial<Pick<WorkoutRoutine, 'category' | 'favorite' | 'coverExerciseId' | 'beginner'>> & { intensity?: WorkoutRoutine['intensity']; muscles?: string[] | null };

export function validateRoutine(r: RoutineDraft) {
  if (!r.name.trim()) return 'Dă un nume rutinei.';
  if (r.estMinutes != null && (!Number.isInteger(r.estMinutes) || r.estMinutes < 1 || r.estMinutes > 600)) return 'Durata estimată e între 1 și 600 de minute.';
  for (const e of r.exercises) {
    if (!e.name.trim()) return 'Fiecare exercițiu are nevoie de un nume.';
    if (!Number.isInteger(e.sets) || e.sets < 1 || e.sets > 20) return `${e.name}: seriile sunt între 1 și 20.`;
    if (e.reps != null && (!Number.isInteger(e.reps) || e.reps < 1 || e.reps > 500)) return `${e.name}: repetările nu sunt valide.`;
    if (e.weight != null && (!Number.isFinite(e.weight) || e.weight < 0 || e.weight > 1000)) return `${e.name}: greutatea nu e validă.`;
    if (e.restSec != null && (!Number.isInteger(e.restSec) || e.restSec < 0 || e.restSec > 1800)) return `${e.name}: pauza e între 0 și 1800 de secunde.`;
  }
  return null;
}

export async function saveRoutine(store: Store, r: RoutineDraft, id?: ID) {
  const err = validateRoutine(r);
  if (err) throw new Error(err);
  const clean = { ...r, name: r.name.trim(), exercises: r.exercises.map((e) => ({ ...e, name: e.name.trim() })) };
  if (id) {
    await store.commit({ actor: 'user', kind: 'movement.routine', description: `Rutină modificată: ${clean.name}`, ops: [{ type: 'patch', collection: 'workoutRoutines', id, changes: clean }] });
    return id;
  }
  const rec: WorkoutRoutine = { ...store.base('manual'), ...clean, archived: false };
  await store.commit({ actor: 'user', kind: 'movement.routine', description: `Rutină nouă: ${clean.name}`, ops: [{ type: 'put', collection: 'workoutRoutines', record: rec }] });
  return rec.id;
}

export function duplicateRoutine(store: Store, r: WorkoutRoutine) {
  return saveRoutine(store, { name: `${r.name} (copie)`, type: r.type, estMinutes: r.estMinutes, notes: r.notes, intensity: r.intensity, muscles: r.muscles, category: r.category ?? null, coverExerciseId: r.coverExerciseId ?? null, beginner: !!r.beginner, exercises: r.exercises.map((e) => ({ ...e, id: newId() })) });
}

export function setRoutineArchived(store: Store, r: WorkoutRoutine, archived: boolean) {
  return store.commit({ actor: 'user', kind: 'movement.routine', description: `${r.name}: ${archived ? 'arhivată' : 'readusă'}`, ops: [{ type: 'patch', collection: 'workoutRoutines', id: r.id, changes: { archived } }] });
}

/* ---------- Plan ---------- */

export interface PlannedItem { key: string; date: LocalDate; routine: WorkoutRoutine; entryId: ID | null; time: LocalTime | null; showInPlanner: boolean; movedFrom?: LocalDate | null; overrideId?: ID }

/** Ce e planificat într-o zi: planul săptămânal minus ce s-a sărit/mutat, plus ce s-a adăugat. */
export function plannedOn(d: MovementData, date: LocalDate): PlannedItem[] {
  const out: PlannedItem[] = [];
  const ovs = d.overrides.filter((o) => o.date === date);
  const plan = planFor(d.settings, date);
  for (const e of plan) {
    if (e.weekday !== weekday(date)) continue;
    if (ovs.some((o) => o.type === 'skip' && o.entryId === e.id)) continue;
    const r = d.routines.find((x) => x.id === e.routineId && !x.archived);
    if (r?.type === 'strength' && replacedByProgram(d, date)) continue;
    if (r) out.push({ key: `${date}:${e.id}`, date, routine: r, entryId: e.id, time: e.time ?? null, showInPlanner: e.showInPlanner });
  }
  for (const o of ovs.filter((x) => x.type === 'add')) {
    const r = d.routines.find((x) => x.id === o.routineId);
    if (!r) continue;
    const entry = plan.find((e) => e.id === o.entryId);
    out.push({ key: `${date}:o-${o.id}`, date, routine: r, entryId: o.entryId ?? null, time: o.time ?? null, showInPlanner: entry?.showInPlanner ?? false, movedFrom: o.movedFrom, overrideId: o.id });
  }
  return out.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
}

export function doneWorkouts(d: MovementData, date: LocalDate) {
  return d.workouts.filter((w) => w.date === date && w.status === 'done');
}

export function isPlanDone(d: MovementData, p: PlannedItem) {
  return d.workouts.some((w) => w.status === 'done' && (w.planKey === p.key || (w.date === p.date && w.routineId === p.routine.id)));
}

export type DayKind = 'done' | 'planned' | 'missed' | 'rest' | 'future-rest';
export function dayKind(d: MovementData, date: LocalDate, today: LocalDate): DayKind {
  if (doneWorkouts(d, date).length) return 'done';
  const p = plannedOn(d, date);
  if (p.length) return date < today ? 'missed' : 'planned';
  return date > today ? 'future-rest' : 'rest';
}

/** Salvează planul săptămânal; dacă există etape (decembrie / ianuarie), modifică etapa indicată sau pe cea de azi. */
export async function setPlan(store: Store, plan: PlanEntry[], phaseId?: ID | null) {
  const st = await ensureWellnessSettings(store);
  if (st.planPhases?.length) {
    const tz = store.all('profile')[0]?.timezone ?? 'Europe/Bucharest';
    const cur = phaseId ? st.planPhases.find((p) => p.id === phaseId) : phaseFor(st, toLocalDate(new Date(), tz));
    if (cur) {
      const phases = st.planPhases.map((p) => (p.id === cur.id ? { ...p, plan } : p));
      await saveWellnessSettings(store, { planPhases: phases, ...(phaseFor(st, toLocalDate(new Date(), tz))?.id === cur.id ? { plan } : {}) }, `Plan „${cur.label}” actualizat`);
      return;
    }
  }
  await saveWellnessSettings(store, { plan }, 'Training Plan actualizat');
}

/** Sare peste un antrenament doar la data respectivă. */
export async function skipPlanned(store: Store, p: PlannedItem) {
  if (p.overrideId) {
    await store.commit({ actor: 'user', kind: 'movement.plan', description: `${p.routine.name}: omis`, ops: [{ type: 'delete', collection: 'planOverrides', id: p.overrideId }] });
    return;
  }
  const rec: PlanOverride = { ...store.base('manual'), date: p.date, type: 'skip', entryId: p.entryId };
  await store.commit({ actor: 'user', kind: 'movement.plan', description: `${p.routine.name}: omis pe ${p.date}`, ops: [{ type: 'put', collection: 'planOverrides', record: rec }] });
}

/** Mută un antrenament pe altă dată (doar această dată; săptămânile următoare rămân la fel). */
export async function movePlanned(store: Store, p: PlannedItem, to: LocalDate, time?: LocalTime | null) {
  if (to === p.date && (time ?? p.time) === p.time) return;
  const ops: Op[] = [];
  if (p.overrideId) ops.push({ type: 'delete', collection: 'planOverrides', id: p.overrideId });
  else ops.push({ type: 'put', collection: 'planOverrides', record: { ...store.base('manual'), date: p.date, type: 'skip', entryId: p.entryId } as PlanOverride });
  ops.push({ type: 'put', collection: 'planOverrides', record: { ...store.base('manual'), date: to, type: 'add', entryId: p.entryId, routineId: p.routine.id, time: time === undefined ? p.time : time, movedFrom: p.movedFrom ?? p.date } as PlanOverride });
  await store.commit({ actor: 'user', kind: 'movement.plan', description: `${p.routine.name}: mutat pe ${to}`, ops });
}

/** Adaugă o rutină într-o anumită zi (în afara planului săptămânal). */
export async function addPlannedOn(store: Store, date: LocalDate, routineId: ID, time: LocalTime | null) {
  const rec: PlanOverride = { ...store.base('manual'), date, type: 'add', routineId, time, entryId: null };
  await store.commit({ actor: 'user', kind: 'movement.plan', description: `Antrenament adăugat pe ${date}`, ops: [{ type: 'put', collection: 'planOverrides', record: rec }] });
}

/** Ce a rămas neefectuat recent (ieri sau azi după ora planificată) — doar o propunere, nu se mută singur. */
export function missedRecently(d: MovementData, today: LocalDate) {
  const y = addDays(today, -1);
  return plannedOn(d, y).filter((p) => !isPlanDone(d, p) && !d.workouts.some((w) => w.date === y && w.status === 'done'));
}

/* ---------- Planner (sincronizare idempotentă) ---------- */

export function plannerOps(store: Store, d: MovementData, today: LocalDate, tz: string, days = 28): Op[] {
  const want = new Map<string, PlannedItem>();
  for (let i = 0; i < days; i++) for (const p of plannedOn(d, addDays(today, i))) if (p.showInPlanner) want.set(p.key, p);
  const existing = store.all('tasks').filter((t) => t.workoutKey && !t.deletedAt);
  const ops: Op[] = [];
  const have = new Set<string>();
  for (const t of existing) {
    const date = t.workoutKey!.slice(0, 10);
    if (date < today) continue;
    if (want.has(t.workoutKey!)) { have.add(t.workoutKey!); continue; }
    if (t.status !== 'done') ops.push({ type: 'delete', collection: 'tasks', id: t.id });
  }
  for (const [key, p] of want) {
    if (have.has(key)) continue;
    const mins = p.routine.estMinutes ?? 45;
    const fields = draftToFields({ kind: 'task', title: p.routine.name, isPriority: false, fixed: false, date: p.date, startTime: p.time, durationMinutes: p.time ? mins : null, description: `${TYPE_LABEL[p.routine.type]} · Wellness › Movement` }, tz);
    const task = { ...store.base('system'), status: p.time ? 'planned' : 'unscheduled', postponeCount: 0, estimatedMinutes: mins, ...fields, workoutKey: key } as Task;
    ops.push({ type: 'put', collection: 'tasks', record: task });
  }
  return ops;
}

export async function syncPlanner(store: Store, d: MovementData, today: LocalDate, tz: string) {
  const ops = plannerOps(store, d, today, tz);
  if (ops.length) await store.commit({ actor: 'system', kind: 'movement.planner', description: 'Antrenamente sincronizate în planner', ops });
}

/* ---------- Ultimele rezultate, recorduri ---------- */

export function lastResult(d: MovementData, key: string, exceptWorkoutId?: ID): { date: LocalDate; sets: SetLog[] } | null {
  const ws = d.workouts.filter((w) => w.status === 'done' && w.id !== exceptWorkoutId).sort((a, b) => (b.endedAt ?? b.date).localeCompare(a.endedAt ?? a.date));
  for (const w of ws) {
    const ex = w.exercises.find((e) => e.key === key && !e.skipped && e.sets.some((s) => s.done));
    if (ex) return { date: w.date, sets: ex.sets.filter((s) => s.done) };
  }
  return null;
}

export interface PR { key: string; name: string; weight: number | null; reps: number | null; date: LocalDate }

/** Recordul unui exercițiu (pe același aparat): greutatea maximă (la egalitate, mai multe repetări); fără greutate: repetări maxime. */
function better(a: { weight?: number | null; reps?: number | null }, b: { weight?: number | null; reps?: number | null } | null) {
  if (!b) return true;
  const aw = a.weight ?? 0, bw = b.weight ?? 0;
  if (aw !== bw) return aw > bw;
  return (a.reps ?? 0) > (b.reps ?? 0);
}

export function personalRecords(d: MovementData, until?: { exceptWorkoutId?: ID }): Map<string, PR> {
  const m = new Map<string, PR>();
  for (const w of d.workouts.filter((x) => x.status === 'done' && x.id !== until?.exceptWorkoutId).sort((a, b) => a.date.localeCompare(b.date))) {
    for (const e of w.exercises) for (const s of e.sets) if (s.done && (s.weight || s.reps) && better(s, m.get(seriesKey(e, w.locationId)) ?? null)) m.set(seriesKey(e, w.locationId), { key: seriesKey(e, w.locationId), name: e.name, weight: s.weight ?? null, reps: s.reps ?? null, date: w.date });
  }
  return m;
}

export function exerciseHistory(d: MovementData, key: string) {
  return d.workouts.filter((w) => w.status === 'done').sort((a, b) => a.date.localeCompare(b.date)).flatMap((w) => {
    const e = w.exercises.find((x) => x.key === key && !x.skipped);
    const done = e?.sets.filter((s) => s.done) ?? [];
    if (!done.length) return [];
    return [{ date: w.date, maxWeight: Math.max(0, ...done.map((s) => s.weight ?? 0)) || null, maxReps: Math.max(0, ...done.map((s) => s.reps ?? 0)) || null, sets: done.length, volume: done.reduce((n, s) => n + (s.weight ?? 0) * (s.reps ?? 0), 0) }];
  });
}

/* ---------- Sesiunea activă ---------- */

export function activeWorkout(d: MovementData) {
  return d.workouts.find((w) => w.kind === 'workout' && (w.status === 'active' || w.status === 'paused')) ?? null;
}

/** Seturile precompletate: ultimul rezultat al exercițiului, altfel valorile din rutină. */
export function prefill(d: MovementData, ex: ExerciseTemplate): ExerciseLog {
  const key = exerciseKey(ex.name);
  const last = lastResult(d, key);
  const n = Math.max(ex.sets, 1);
  const sets: SetLog[] = Array.from({ length: n }, (_, i) => {
    const l = last?.sets[Math.min(i, (last?.sets.length ?? 1) - 1)];
    return { id: newId(), reps: l?.reps ?? ex.reps ?? null, weight: l?.weight ?? ex.weight ?? null, done: false };
  });
  return { id: newId(), name: ex.name, key, sets, restSec: ex.restSec ?? null };
}

export async function startWorkout(store: Store, d: MovementData, opts: { date: LocalDate; routine?: WorkoutRoutine | null; planKey?: string | null; now?: Date }) {
  const cur = activeWorkout(d);
  if (cur) return cur;
  const now = (opts.now ?? new Date()).toISOString();
  const r = opts.routine ?? null;
  const rec: Workout = {
    ...store.base('manual'), kind: 'workout', type: r?.type ?? 'strength', name: r?.name ?? 'Antrenament liber', date: opts.date,
    routineId: r?.id ?? null, planKey: opts.planKey ?? null, intensity: r?.intensity ?? null, status: 'active', startedAt: now, endedAt: null, pausedAt: null, pausedMs: 0,
    exercises: (r?.exercises ?? []).map((e) => prefill(d, e)), restUntil: null, notes: null,
  };
  await store.commit({ actor: 'user', kind: 'movement.workout', description: `Antrenament început: ${rec.name}`, ops: [{ type: 'put', collection: 'workouts', record: rec }] });
  return rec;
}

/** Salvare automată: fiecare schimbare din antrenament se scrie imediat (rezistă la închiderea aplicației). */
export function patchWorkout(store: Store, w: Workout, changes: Partial<Workout>, description = 'Antrenament în desfășurare') {
  return store.commit({ actor: 'user', kind: 'movement.workout.live', description, ops: [{ type: 'patch', collection: 'workouts', id: w.id, changes }] });
}

export function updateExercises(store: Store, w: Workout, fn: (xs: ExerciseLog[]) => ExerciseLog[], extra: Partial<Workout> = {}) {
  return patchWorkout(store, w, { exercises: fn(w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s })) }))), ...extra });
}

export function toggleSet(store: Store, w: Workout, exId: ID, setId: ID, now: Date, restSec: number | null) {
  let nowDone = false;
  return updateExercises(store, w, (xs) => xs.map((e) => e.id !== exId ? e : ({
    ...e, skipped: false,
    sets: e.sets.map((s) => { if (s.id !== setId) return s; nowDone = !s.done; return { ...s, done: !s.done, doneAt: !s.done ? now.toISOString() : null }; }),
  })), {}).then(async () => {
    if (nowDone && restSec) {
      const cur = store.get('workouts', w.id)!;
      await patchWorkout(store, cur, { restUntil: new Date(now.getTime() + restSec * 1000).toISOString() });
    }
  });
}

export function pauseWorkout(store: Store, w: Workout, now = new Date()) {
  if (w.status !== 'active') return Promise.resolve();
  return patchWorkout(store, w, { status: 'paused', pausedAt: now.toISOString(), restUntil: null }, 'Antrenament pe pauză');
}
export function resumeWorkout(store: Store, w: Workout, now = new Date()) {
  if (w.status !== 'paused') return Promise.resolve();
  const extra = w.pausedAt ? now.getTime() - Date.parse(w.pausedAt) : 0;
  return patchWorkout(store, w, { status: 'active', pausedAt: null, pausedMs: (w.pausedMs ?? 0) + Math.max(0, extra) }, 'Antrenament reluat');
}

export function elapsedMs(w: Workout, now = new Date()) {
  if (!w.startedAt) return 0;
  const end = w.endedAt ? Date.parse(w.endedAt) : w.pausedAt ? Date.parse(w.pausedAt) : now.getTime();
  return Math.max(0, end - Date.parse(w.startedAt) - (w.pausedMs ?? 0));
}

export interface WorkoutSummary { minutes: number; exercises: number; sets: number; prs: PR[] }

export function summarize(d: MovementData, w: Workout): WorkoutSummary {
  const before = personalRecords(d, { exceptWorkoutId: w.id });
  const prs: PR[] = [];
  for (const e of w.exercises) {
    let best: SetLog | null = null;
    for (const s of e.sets) if (s.done && (s.weight || s.reps) && better(s, best)) best = s;
    const k = seriesKey(e, w.locationId);
    const prev = before.get(k);
    if (best && prev && better(best, prev)) prs.push({ key: k, name: e.name, weight: best.weight ?? null, reps: best.reps ?? null, date: w.date });
  }
  return {
    minutes: w.minutes ?? Math.round(elapsedMs(w) / 60000),
    exercises: w.exercises.filter((e) => !e.skipped && e.sets.some((s) => s.done)).length,
    sets: w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0),
    prs,
  };
}

/** Finish workout: salvează ce s-a făcut; șablonul rămâne neschimbat; activitatea din planner se bifează. */
export async function finishWorkout(store: Store, w: Workout, now = new Date(), notes?: string | null, extra: { minutes?: number | null; partial?: boolean; difficulty?: number | null } = {}) {
  const end = w.status === 'paused' && w.pausedAt ? w.pausedAt : now.toISOString();
  const minutes = extra.minutes != null ? cleanSet({ minutes: extra.minutes }).minutes! : Math.max(1, Math.round(elapsedMs({ ...w, endedAt: end }) / 60000));
  const ops: Op[] = [{ type: 'patch', collection: 'workouts', id: w.id, changes: { status: 'done', endedAt: end, pausedAt: null, restUntil: null, minutes, notes: notes ?? w.notes ?? null, partial: extra.partial ?? false, difficulty: extra.difficulty ?? w.difficulty ?? null, bodyKg: store.all('movementSettings')[0]?.bodyWeightKg ?? null } }];
  const task = w.plannedSessionId ? store.get('tasks', taskIdFor(w.plannedSessionId)) : w.planKey ? store.all('tasks').find((t) => t.workoutKey === w.planKey && !t.deletedAt) : undefined;
  if (task && task.status !== 'done' && !extra.partial) ops.push({ type: 'patch', collection: 'tasks', id: task.id, changes: { status: 'done' } });
  await store.commit({ actor: 'user', kind: 'movement.workout', description: `Antrenament terminat: ${w.name}`, ops });
}

export function discardWorkout(store: Store, w: Workout) {
  return store.commit({ actor: 'user', kind: 'movement.workout', description: `Antrenament renunțat: ${w.name}`, ops: [{ type: 'delete', collection: 'workouts', id: w.id }] });
}

export function setWorkoutNotes(store: Store, w: Workout, notes: string) {
  return patchWorkout(store, w, { notes: notes.trim() || null }, 'Observație antrenament');
}

export function deleteWorkout(store: Store, w: Workout) {
  const ops: Op[] = [{ type: 'delete', collection: 'workouts', id: w.id }];
  const mirror = w.plannedSessionId ? [store.get('tasks', taskIdFor(w.plannedSessionId))].find((t) => t?.status === 'done') : w.planKey ? store.all('tasks').find((t) => !t.deletedAt && t.workoutKey === w.planKey && t.status === 'done') : null;
  if (mirror) ops.push({ type: 'patch', collection: 'tasks', id: mirror.id, changes: { status: mirror.start ? 'planned' : 'unscheduled' } });
  return store.commit({ actor: 'user', kind: 'movement.workout', description: `Șters din istoric: ${w.name}`, ops });
}

/* ---------- Sesiunea din program: pornire, serii, greutăți ---------- */

export interface StartContext { profiles: MachineProfile[]; mset: MovementSettings | null }

export interface LastUse { date: LocalDate; locationId: ID | null; machineProfileId: ID | null; loadMode: ExerciseLog['loadMode']; sets: SetLog[] }
/** Ultima dată pe exact același exercițiu + locație + aparat. Pe alt aparat nu se copiază nimic. */
export function lastOnMachine(d: Pick<MovementData, 'workouts'>, key: string, exceptWorkoutId?: ID): LastUse | null {
  return uses(d, (e, w) => !!e.exerciseId && seriesKey(e, w.locationId) === key, exceptWorkoutId)[0] ?? null;
}
/** Ultima dată în altă parte (sau înainte să existe locațiile) — doar ca informație, niciodată precompletată. */
export function lastElsewhere(d: Pick<MovementData, 'workouts'>, e: Pick<ExerciseLog, 'key' | 'exerciseId' | 'machineProfileId' | 'loadMode'>, locationId?: ID | null, exceptWorkoutId?: ID): LastUse | null {
  const mine = seriesKey(e, locationId);
  return uses(d, (x, w) => (x.exerciseId ? x.exerciseId === e.exerciseId : x.key === e.key) && seriesKey(x, w.locationId) !== mine, exceptWorkoutId).find((u) => u.sets.some((s) => s.weight != null)) ?? null;
}
function uses(d: Pick<MovementData, 'workouts'>, match: (e: ExerciseLog, w: Workout) => boolean, except?: ID): LastUse[] {
  return d.workouts.filter((w) => w.status === 'done' && w.id !== except).sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? '').localeCompare(a.endedAt ?? '')).flatMap((w) => {
    const e = w.exercises.find((x) => match(x, w) && !x.skipped && x.sets.some((s) => s.done));
    return e ? [{ date: w.date, locationId: w.locationId ?? null, machineProfileId: e.machineProfileId ?? null, loadMode: e.loadMode, sets: e.sets.filter((s) => s.done) }] : [];
  });
}

/** Numere verificate: întregi pentru repetări/secunde/minute, greutate ≥ 0; gol rămâne gol, iar 0 e permis. */
export function cleanSet(s: Partial<SetLog>): Partial<SetLog> {
  const n = (x: number | null | undefined, max: number, whole = true) => (x == null || !Number.isFinite(x) ? null : Math.min(max, Math.max(0, whole ? Math.round(x) : Math.round(x * 100) / 100)));
  const out = { ...s };
  if ('weight' in s) out.weight = n(s.weight, 1000, false);
  if ('reps' in s) out.reps = n(s.reps, 500);
  if ('seconds' in s) out.seconds = n(s.seconds, 7200);
  if ('minutes' in s) out.minutes = n(s.minutes, 1440);
  return out;
}

/** Rândul de antrenament pentru un exercițiu planificat: valorile sunt sugestii până bifezi seria. */
export function logFor(d: Pick<MovementData, 'workouts'>, c: StartContext, e: ExerciseTemplate, locationId: ID | null, machineProfileId?: ID | null): ExerciseLog {
  const profile = machineProfileId !== undefined ? machineProfileId : defaultProfileId(c.profiles, c.mset, e.exerciseId, locationId);
  const base: ExerciseLog = { id: newId(), name: e.name, key: exerciseKey(e.name), sets: [], restSec: e.restSec ?? null, exerciseId: e.exerciseId ?? null, section: e.section ?? 'main', machineProfileId: profile, loadMode: e.loadMode ?? null, perSide: !!e.perSide, optional: !!e.optional, plan: e, ...(e.skip ? { skipped: true } : {}) };
  if (e.setPlan?.length) { base.sets = e.setPlan.map((x) => ({ id: newId(), done: false, ...x })); return base; }
  const last = e.exerciseId ? lastOnMachine(d, seriesKey(base, locationId)) : lastResult(d as MovementData, base.key);
  const n = isCardio(e.loadMode) ? 1 : Math.max(1, e.sets);
  base.sets = Array.from({ length: n }, (_, i): SetLog => {
    const l = last?.sets[Math.min(i, last.sets.length - 1)];
    if (isCardio(e.loadMode)) return { id: newId(), done: false, minutes: e.minutesMin ?? null };
    if (isHold(e.loadMode)) return { id: newId(), done: false, seconds: e.secondsMin ?? null };
    return { id: newId(), done: false, reps: e.reps ?? l?.reps ?? null, weight: hasWeight(e.loadMode) ? (l?.weight ?? e.weight ?? null) : null };
  });
  return base;
}

export async function startSession(store: Store, d: MovementData, c: StartContext, opts: { session?: PlannedSession | null; entries?: ExerciseTemplate[]; name?: string; date: LocalDate; locationId: ID | null; routineId?: ID | null; type?: MovementType | null; intensity?: Intensity | null; now?: Date }) {
  const cur = d.workouts.find((w) => w.kind === 'workout' && w.status !== 'done');
  if (cur) { if (opts.session && cur.plannedSessionId === opts.session.id) return cur; throw new Error(`Ai deja în desfășurare „${cur.name}”. Încheie-l întâi.`); }
  const s = opts.session ?? null;
  if (s && sessionState(d, s) === 'done') throw new Error('Sesiunea e deja finalizată.');
  const entries = opts.entries ?? s?.entries ?? [];
  const now = (opts.now ?? new Date()).toISOString();
  const cardio = entries.length > 0 && entries.every((e) => isCardio(e.loadMode));
  const light = s?.kind === 'recovery' || cardio;
  const type = opts.type ?? s?.type ?? (light ? 'walking' : 'strength');
  const rec: Workout = {
    ...store.base('manual'), kind: 'workout', type, name: opts.name ?? s?.title ?? 'Antrenament liber', date: opts.date, planKey: null,
    intensity: opts.type || s?.type ? (opts.intensity ?? s?.intensity ?? null) : light ? 'light' : null, status: 'active', startedAt: now, endedAt: null, pausedAt: null, pausedMs: 0, exercises: entries.map((e) => logFor(d, c, e, opts.locationId)), restUntil: null, notes: null,
    plannedSessionId: s?.id ?? null, locationId: opts.locationId, routineId: opts.routineId ?? s?.routineId ?? null,
  };
  await store.commit({ actor: 'user', kind: 'movement.workout', description: `Antrenament început: ${rec.name}`, ops: [{ type: 'put', collection: 'workouts', record: rec }] });
  return rec;
}

/** Adaugă un exercițiu în antrenamentul deschis, la finalul secțiunii lui. */
export function addToWorkout(store: Store, d: MovementData, c: StartContext, w: Workout, entry: ExerciseTemplate) {
  const fresh = logFor(d, c, entry, w.locationId ?? null);
  const rank = { warmup: 0, main: 1, cooldown: 2 }, r = (e: ExerciseLog) => rank[e.section ?? 'main'];
  return updateExercises(store, w, (xs) => { const at = xs.findIndex((x) => r(x) > r(fresh)); return at < 0 ? [...xs, fresh] : [...xs.slice(0, at), fresh, ...xs.slice(at)]; }).then(() => fresh.id);
}

/** Scoate exercițiul din antrenamentul deschis; seriile bifate se pierd doar dacă o ceri (se poate anula). */
export const removeFromWorkout = (store: Store, w: Workout, exId: ID) => updateExercises(store, w, (xs) => xs.filter((e) => e.id !== exId));

/** Antrenamentul de la început: exercițiile planificate revin, iar seriile deja bifate rămân. */
export function restoreWorkout(store: Store, d: MovementData, c: StartContext, w: Workout, entries: ExerciseTemplate[]) {
  return updateExercises(store, w, (xs) => {
    const worked = (e: ExerciseLog) => e.sets.some((s) => s.done);
    const used = new Set<ID>();
    const back = entries.map((t) => {
      const cur = xs.find((e) => !used.has(e.id) && e.exerciseId === (t.exerciseId ?? null) && e.key === exerciseKey(t.name) && (e.section ?? 'main') === (t.section ?? 'main'));
      if (cur) used.add(cur.id);
      if (!cur || !worked(cur)) return logFor(d, c, t, w.locationId ?? null);
      const fresh = logFor(d, c, t, w.locationId ?? null, cur.machineProfileId);
      const done = cur.sets.filter((s) => s.done);
      return { ...cur, skipped: false, plan: t, sets: [...done, ...fresh.sets.slice(done.length)] };
    });
    return [...back, ...xs.filter((e) => !used.has(e.id) && worked(e))];
  });
}

/** Notița din ultima sesiune cu exercițiul: a lui sau, dacă lipsește, a antrenamentului. */
export function lastNote(d: Pick<MovementData, 'workouts'>, e: Pick<ExerciseLog, 'key' | 'exerciseId'>, exceptWorkoutId?: ID): { date: LocalDate; text: string } | null {
  for (const w of d.workouts.filter((x) => x.status === 'done' && x.id !== exceptWorkoutId).sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))) {
    const x = w.exercises.find((y) => (e.exerciseId ? y.exerciseId === e.exerciseId : y.key === e.key) && y.sets.some((s) => s.done));
    if (!x) continue;
    const text = x.note?.trim() || w.notes?.trim();
    return text ? { date: w.date, text } : null;
  }
  return null;
}

/** Valoarea unei serii; pe prima serie nebifată o copiază și la următoarele nebifate, care aveau aceeași valoare. */
export function editSet(store: Store, w: Workout, exId: ID, setId: ID, ch: Partial<SetLog>) {
  const clean = cleanSet(ch);
  const keys = Object.keys(clean) as (keyof SetLog)[];
  return updateExercises(store, w, (xs) => xs.map((e) => {
    if (e.id !== exId) return e;
    const i = e.sets.findIndex((s) => s.id === setId);
    const old = e.sets[i];
    return { ...e, sets: e.sets.map((s, j) => (j === i ? { ...s, ...clean } : j > i && !s.done && keys.every((k) => (s[k] ?? null) === (old[k] ?? null)) ? { ...s, ...clean } : s)) };
  }));
}

/** Alt aparat pentru exercițiu: seriile nebifate iau greutățile acelui aparat (sau rămân goale). */
export async function setMachine(store: Store, d: MovementData, c: StartContext, w: Workout, exId: ID, machineProfileId: ID | null) {
  const e = w.exercises.find((x) => x.id === exId);
  if (!e?.plan && !e?.exerciseId) return;
  const fresh = logFor(d, c, e.plan ?? { id: e.id, name: e.name, sets: e.sets.length, exerciseId: e.exerciseId, loadMode: e.loadMode }, w.locationId ?? null, machineProfileId);
  const ops: Op[] = [{ type: 'patch', collection: 'workouts', id: w.id, changes: { exercises: w.exercises.map((x) => (x.id !== exId ? x : { ...x, machineProfileId, sets: x.sets.map((s, i) => (s.done ? s : { ...s, weight: fresh.sets[Math.min(i, fresh.sets.length - 1)]?.weight ?? null })) })) } }];
  if (c.mset && e.exerciseId && w.locationId) ops.push({ type: 'patch', collection: 'movementSettings', id: c.mset.id, changes: { lastProfile: { ...c.mset.lastProfile, [`${e.exerciseId}|${w.locationId}`]: machineProfileId } } });
  await store.commit({ actor: 'user', kind: 'movement.workout.live', description: 'Aparat ales', ops });
}

export async function setWorkoutLocation(store: Store, d: MovementData, c: StartContext, w: Workout, locationId: ID | null) {
  if (w.locationId === locationId) return;
  await patchWorkout(store, w, { locationId, exercises: w.exercises.map((e) => { if (!e.exerciseId || e.sets.some((s) => s.done)) return e; const f = logFor(d, c, e.plan ?? { id: e.id, name: e.name, sets: e.sets.length, exerciseId: e.exerciseId, loadMode: e.loadMode }, locationId); return { ...e, machineProfileId: f.machineProfileId, sets: e.sets.map((s, i) => ({ ...s, weight: f.sets[Math.min(i, f.sets.length - 1)]?.weight ?? null })) }; }) }, 'Locație schimbată');
}

export function replaceInWorkout(store: Store, d: MovementData, c: StartContext, w: Workout, exId: ID, entry: ExerciseTemplate) {
  return updateExercises(store, w, (xs) => xs.flatMap((e) => {
    if (e.id !== exId) return [e];
    const fresh = logFor(d, c, entry, w.locationId ?? null);
    // ce ai lucrat deja rămâne; noul exercițiu vine după
    return e.sets.some((s) => s.done) ? [{ ...e, sets: e.sets.filter((s) => s.done) }, fresh] : [fresh];
  }));
}

/** O sesiune parțială se poate relua; timpul dintre ele nu se numără. */
export async function reopenWorkout(store: Store, d: MovementData, w: Workout, now = new Date()) {
  if (d.workouts.some((x) => x.kind === 'workout' && x.status !== 'done')) throw new Error('Ai deja un antrenament în desfășurare.');
  const gap = w.startedAt ? Math.max(0, now.getTime() - Date.parse(w.startedAt) - (w.minutes ?? 0) * 60000) : 0;
  await patchWorkout(store, w, { status: 'active', startedAt: w.startedAt ?? now.toISOString(), endedAt: null, pausedAt: null, pausedMs: gap, partial: false, minutes: null }, 'Antrenament reluat');
}

/** Durata propusă la final: dacă ai uitat sesiunea deschisă, se oprește la ultima serie bifată. */
export function suggestedMinutes(w: Workout, now = new Date()) {
  const last = Math.max(0, ...w.exercises.flatMap((e) => e.sets.map((s) => (s.done && s.doneAt ? Date.parse(s.doneAt) : 0))));
  const end = last && now.getTime() - last > 30 * 60000 ? new Date(last) : now;
  return Math.max(1, Math.round(elapsedMs(w, end) / 60000));
}

export const isComplete = (w: Workout) => w.exercises.length > 0 && w.exercises.filter((e) => !e.optional).every((e) => !e.skipped && e.sets.every((s) => s.done));
export function setCounts(w: Workout) {
  const xs = w.exercises.filter((e) => !e.skipped);
  return { done: xs.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0), total: xs.reduce((n, e) => n + e.sets.length, 0) };
}

/* ---------- Activitate rapidă ---------- */

export async function logActivity(store: Store, input: { type: MovementType; date: LocalDate; minutes?: number | null; notes?: string | null; intensity?: Intensity | null; planKey?: string | null; name?: string | null; fromTask?: boolean; distanceKm?: number | null; calories?: number | null; startedAt?: Instant | null }) {
  const bad = validateLog(input);
  if (bad) throw new Error(bad);
  if (input.planKey && store.all('workouts').some((w) => !w.deletedAt && w.status === 'done' && w.planKey === input.planKey)) return null; // fără dubluri
  const rec: Workout = { ...store.base('manual'), kind: 'activity', type: input.type, name: input.name?.trim() || TYPE_LABEL[input.type], date: input.date, status: 'done', minutes: input.minutes ?? null, intensity: input.intensity ?? null, planKey: input.planKey ?? null, fromTask: input.fromTask ?? false, exercises: [], notes: input.notes?.trim() || null, startedAt: input.startedAt ?? null, endedAt: null, distanceKm: input.distanceKm ?? null, calories: input.calories ?? null, bodyKg: store.all('movementSettings')[0]?.bodyWeightKg ?? null };
  await store.commit({ actor: 'user', kind: 'movement.activity', description: `${TYPE_LABEL[input.type]}${input.minutes ? ` · ${input.minutes} min` : ''}`, ops: [{ type: 'put', collection: 'workouts', record: rec }] });
  return rec;
}

const between = (x: number | null | undefined, a: number, b: number) => x == null || (Number.isFinite(x) && x >= a && x <= b);
export interface LogFields { minutes?: number | null; distanceKm?: number | null; calories?: number | null }
export function validateLog(x: LogFields): string | null {
  if (!between(x.minutes, 1, 1440) || (x.minutes != null && !Number.isInteger(x.minutes))) return 'Durata e între 1 și 1440 de minute.';
  if (!between(x.distanceKm, 0, 500)) return 'Distanța e între 0 și 500 km.';
  if (!between(x.calories, 0, 5000)) return 'Caloriile sunt între 0 și 5000.';
  return null;
}

export type LogEdit = Partial<Pick<Workout, 'name' | 'type' | 'date' | 'minutes' | 'intensity' | 'distanceKm' | 'calories' | 'notes' | 'feel' | 'startedAt' | 'locationId' | 'partial'>>;
/** Corectează o sesiune sau o activitate încheiată. Totalurile și provocările se recalculează singure, din ea. */
export async function editLog(store: Store, w0: Workout, ch: LogEdit) {
  const w = store.get('workouts', w0.id);
  if (!w || w.deletedAt) throw new Error('Înregistrarea nu mai există.');
  const bad = validateLog(ch) ?? (ch.name !== undefined && !ch.name.trim() ? 'Dă un nume activității.' : null);
  if (bad) throw new Error(bad);
  const changes: Partial<Workout> = { ...ch, ...(ch.name !== undefined ? { name: ch.name.trim() } : {}), ...(ch.notes !== undefined ? { notes: ch.notes?.trim() || null } : {}) };
  // alt timp: ora de început rămâne, se mută doar ziua
  const days = ch.date && ch.date !== w.date ? Math.round((Date.parse(ch.date) - Date.parse(w.date)) / 86400000) : 0;
  const move = (x?: Instant | null) => (x && days ? new Date(Date.parse(x) + days * 86400000).toISOString() : (x ?? null));
  if (days && ch.startedAt === undefined) { changes.startedAt = move(w.startedAt); changes.endedAt = move(w.endedAt); }
  // o durată confirmată de tine nu mai e estimarea din agendă
  if (ch.minutes !== undefined && ch.minutes !== w.minutes && w.fromTask) changes.fromTask = false;
  return store.commit({ actor: 'user', kind: 'movement.edit', description: `Corectat: ${changes.name ?? w.name}`, ops: [{ type: 'patch', collection: 'workouts', id: w.id, changes }] });
}

/** Șablonul dispare și din planul săptămânal; sesiunile programate și istoricul au copia lor și rămân. */
export async function deleteRoutine(store: Store, r: WorkoutRoutine) {
  const ops: Op[] = [{ type: 'delete', collection: 'workoutRoutines', id: r.id }];
  const st = store.all('wellnessSettings')[0];
  if (st) {
    const out = (xs: PlanEntry[]) => xs.filter((p) => p.routineId !== r.id);
    if (out(st.plan).length !== st.plan.length || st.planPhases?.some((p) => out(p.plan).length !== p.plan.length)) ops.push({ type: 'patch', collection: 'wellnessSettings', id: st.id, changes: { plan: out(st.plan), ...(st.planPhases ? { planPhases: st.planPhases.map((p) => ({ ...p, plan: out(p.plan) })) } : {}) } });
  }
  for (const o of store.all('planOverrides')) if (o.type === 'add' && o.routineId === r.id && !o.deletedAt) ops.push({ type: 'delete', collection: 'planOverrides', id: o.id });
  return store.commit({ actor: 'user', kind: 'movement.routine', description: `Șablon șters: ${r.name}`, ops });
}

/* ---------- Statistici ---------- */

export function weekProgress(d: MovementData, weekStart: LocalDate) {
  const end = addDays(weekStart, 6);
  const done = d.workouts.filter((w) => w.status === 'done' && w.date >= weekStart && w.date <= end);
  return { done: done.length, goal: d.settings?.weeklyGoal ?? null };
}

export function countsBy(d: MovementData, period: 'week' | 'month', weekStartsOn: 0 | 1 = 1) {
  const m = new Map<string, { count: number; minutes: number }>();
  const eff = effectiveMinutes(d.workouts);
  for (const w of d.workouts.filter((x) => x.status === 'done')) {
    const k = period === 'month' ? w.date.slice(0, 7) : addDays(w.date, -((weekday(w.date) - weekStartsOn + 7) % 7));
    const v = m.get(k) ?? { count: 0, minutes: 0 };
    m.set(k, { count: v.count + 1, minutes: v.minutes + (eff.get(w.id) ?? workoutMinutes(w)) });
  }
  return m;
}

export function exerciseKeys(d: MovementData) {
  const m = new Map<string, { key: string; name: string; sessions: number; last: LocalDate }>();
  for (const w of d.workouts.filter((x) => x.status === 'done')) for (const e of w.exercises) {
    if (!e.sets.some((s) => s.done)) continue;
    const v = m.get(e.key);
    m.set(e.key, { key: e.key, name: e.name, sessions: (v?.sessions ?? 0) + 1, last: v && v.last > w.date ? v.last : w.date });
  }
  return [...m.values()].sort((a, b) => b.last.localeCompare(a.last));
}

/* ---------- Memento-uri, Today, Milo ---------- */

export function movementReminderItems(d: MovementData, dates: LocalDate[]) {
  const t = d.settings?.workoutReminder;
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string }[] = [];
  if (!t) return out;
  for (const date of dates) {
    const ps = [...sessionsOn(d, date).filter((x) => sessionState(d, x) === 'planned').map((x) => ({ routine: { name: x.title } })), ...plannedOn(d, date).filter((p) => !isPlanDone(d, p))];
    if (!ps.length) continue;
    out.push({ key: `move:${date}:${t}`, date, time: t, title: 'Ready to move?', body: `${ps.map((p) => p.routine.name).join(' și ')} ${ps.length > 1 ? 'sunt planificate' : 'e planificat'} azi.`, url: '/movement' });
  }
  return out;
}

export function movementSummaryLine(d: MovementData, today: LocalDate) {
  const ps = plannedOn(d, today);
  const todays = sessionsOn(d, today).filter((s) => sessionState(d, s) === 'planned');
  const done = doneWorkouts(d, today);
  const missed = missedRecently(d, today);
  const parts: string[] = [];
  if (done.length) parts.push(`azi făcut: ${done.map((w) => w.name).join(', ')}`);
  else if (ps.length || todays.length) parts.push(`planificat azi: ${[...todays.map((s) => `${s.title}${s.required ? '' : ' (opțional)'}`), ...ps.map((p) => p.routine.name)].join(', ')}`);
  if (missed.length) parts.push(`ieri planificat dar neînregistrat: ${missed.map((p) => p.routine.name).join(', ')} (poți propune mutare sau omitere, doar cu confirmarea ei; nu muta nimic singur)`);
  return parts.length ? `MOVEMENT: ${parts.join('; ')}.` : '';
}

export const nowIso = (): Instant => new Date().toISOString();
