/**
 * Movement · evoluție, măsurători și export. Doar din date reale; kilogramele de pe aparate diferite
 * (sau citite altfel) rămân în serii separate.
 */
import type { Store } from '@/data/store';
import { sessionState, summarize, type MovementData } from './movement';
import { challengeProgress } from './movementChallenges';
import { effectiveMinutes, totalEnergy } from './movementMinutes';
import { addDays } from './time';
import { MOVE_GOALS, moveWeek, splitDay } from './wellnessDaily';
import { LIBRARY_KIND, LIBRARY_VERSION, seriesKey } from './movementLibrary';
import type { Attachment, BodyEntry, ExerciseDefinition, ID, LoadMode, LocalDate, MachineProfile, MovementChallenge, MovementSettings, SetLog, Workout } from './types';

const between = (d: LocalDate, a: LocalDate, b: LocalDate) => d >= a && d <= b;

export interface PeriodStats { workouts: number; /** antrenamente de forță */ strength: number; activities: number; minutes: number; strengthMinutes: number; activeDays: number; energy: ReturnType<typeof totalEnergy>; sets: number; required: { done: number; planned: number }; optionalDone: number }
/** Consecvența = sesiuni obligatorii finalizate / planificate până azi. Opționalele se numără separat. */
export function periodStats(d: MovementData, from: LocalDate, to: LocalDate, today: LocalDate, bodyKg?: number | null): PeriodStats {
  const done = d.workouts.filter((w) => w.status === 'done' && between(w.date, from, to));
  const due = d.sessions.filter((s) => s.required && between(s.date, from, to));
  const states = due.map((s) => ({ s, st: sessionState(d, s) })).filter((x) => x.st === 'done' || (x.s.date < today && inForce(d, x.s.programId)));
  const eff = effectiveMinutes(done);
  const sum = (xs: Workout[]) => xs.reduce((n, w) => n + (eff.get(w.id) ?? 0), 0);
  return {
    workouts: done.filter((w) => w.kind === 'workout').length, strength: done.filter((w) => w.type === 'strength').length, activities: done.filter((w) => w.kind === 'activity').length,
    minutes: sum(done), strengthMinutes: sum(done.filter((w) => w.type === 'strength')), activeDays: new Set(done.map((w) => w.date)).size, energy: totalEnergy(done, bodyKg),
    sets: done.reduce((n, w) => n + w.exercises.reduce((m, e) => m + e.sets.filter((x) => x.done).length, 0), 0),
    required: { done: states.filter((x) => x.st === 'done').length, planned: states.length },
    optionalDone: d.sessions.filter((s) => !s.required && between(s.date, from, to) && sessionState(d, s) === 'done').length,
  };
}
const inForce = (d: MovementData, programId: ID | null) => !programId || d.programs.some((p) => p.id === programId && p.status === 'active');

/* ---------- Evoluția pe exercițiu ---------- */

export interface Series { key: string; exerciseId: ID | null; name: string; locationId: ID | null; machineProfileId: ID | null; loadMode: LoadMode | null; points: { date: LocalDate; workoutId: ID; weight: number | null; reps: number | null; seconds: number | null; minutes: number | null; sets: number; /** seriile făcute, în ordinea lor */ log: SetLog[]; note: string | null }[] }

export function exerciseSeries(d: Pick<MovementData, 'workouts'>): Series[] {
  const m = new Map<string, Series>();
  for (const w of d.workouts.filter((x) => x.status === 'done').sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))) for (const e of w.exercises) {
    const done = e.skipped ? [] : e.sets.filter((s) => s.done);
    if (!done.length) continue;
    const key = seriesKey(e, w.locationId);
    const cur = m.get(key) ?? { key, exerciseId: e.exerciseId ?? null, name: e.name, locationId: e.exerciseId ? (w.locationId ?? null) : null, machineProfileId: e.machineProfileId ?? null, loadMode: e.loadMode ?? null, points: [] };
    const weights = done.map((s) => s.weight).filter((x): x is number => x != null);
    const top = weights.length ? Math.max(...weights) : null;
    const best = (k: 'reps' | 'seconds', xs = done) => { const v = xs.map((s) => s[k]).filter((x): x is number => x != null); return v.length ? Math.max(...v) : null; };
    const mins = done.map((s) => s.minutes).filter((x): x is number => x != null);
    cur.points.push({ date: w.date, workoutId: w.id, weight: top, reps: best('reps', top == null ? done : done.filter((s) => s.weight === top)), seconds: best('seconds'), minutes: mins.length ? mins.reduce((a, b) => a + b, 0) : null, sets: done.length, log: done, note: e.note?.trim() || w.notes?.trim() || null });
    cur.name = e.name;
    m.set(key, cur);
  }
  return [...m.values()].sort((a, b) => b.points.at(-1)!.date.localeCompare(a.points.at(-1)!.date));
}

/* ---------- Little victories ---------- */

/**
 * Cel mult două, doar lucruri întâmplate datorită sesiunii ăsteia: se compară starea cu și fără ea.
 * Dacă nu e nimic, lista e goală și secțiunea nu apare.
 */
export function victories(d: MovementData, w: Workout, x: { challenges: MovementChallenge[]; mset: MovementSettings | null; weekStart: LocalDate }): string[] {
  const out: string[] = [];
  const rest = { ...d, workouts: d.workouts.filter((y) => y.id !== w.id) };
  const earlier = rest.workouts.filter((y) => y.status === 'done' && y.date <= w.date);
  for (const c of x.challenges) {
    if (challengeProgress(c, d.workouts, x.mset, w.date).state === 'complete' && challengeProgress(c, rest.workouts, x.mset, w.date).state !== 'complete') out.push(`${c.title}: promisiune împlinită.`);
  }
  if (w.kind === 'workout' && !w.partial && !earlier.some((y) => y.kind === 'workout')) out.push('Primul tău antrenament în Ora.');
  const pr = summarize(d, w).prs[0];
  if (pr) out.push(`Record personal la ${pr.name}: ${pr.weight ? `${String(pr.weight).replace('.', ',')} kg` : `${pr.reps} repetări`}.`);
  const goal = d.settings?.moveGoals ?? MOVE_GOALS;
  const week = d.settings?.weeklyGoal;
  const inWeek = (ws: Workout[]) => ws.filter((y) => y.status === 'done' && y.date >= x.weekStart && y.date <= addDays(x.weekStart, 6)).length;
  if ((week && inWeek(d.workouts) >= week && inWeek(rest.workouts) < week) || (moveWeek(d.workouts, x.weekStart, goal).intense >= goal.weeklyIntenseMin && moveWeek(rest.workouts, x.weekStart, goal).intense < goal.weeklyIntenseMin)) out.push('Obiectivul săptămânii e atins.');
  const hit = (ws: Workout[]) => splitDay(ws, w.date, goal.dailyMin).daily >= goal.dailyMin;
  if (hit(d.workouts) && !hit(rest.workouts)) out.push(`Cele ${goal.dailyMin} de minute de mișcare ale zilei sunt făcute.`);
  return out.slice(0, 2);
}

/* ---------- Fotografii și măsurători (doar pe telefon) ---------- */

export const MEASURES: { id: string; label: string }[] = [{ id: 'waist', label: 'Talie' }, { id: 'hips', label: 'Șolduri' }, { id: 'thigh', label: 'Coapsă' }, { id: 'arm', label: 'Braț' }, { id: 'chest', label: 'Piept' }];
export async function saveBodyEntry(store: Store, d: { date: LocalDate; photos: Attachment[]; measurements: Record<string, number | null>; notes?: string | null }, id?: ID) {
  const measurements: Record<string, number> = {};
  for (const [k, v] of Object.entries(d.measurements)) {
    if (v == null) continue;
    if (!Number.isFinite(v) || v <= 0 || v > 300) throw new Error('Măsurătorile sunt în centimetri, între 1 și 300.');
    measurements[k] = v;
  }
  if (!d.photos.length && !Object.keys(measurements).length && !d.notes?.trim()) throw new Error('Adaugă o fotografie, o măsurătoare sau o notă.');
  const clean = { date: d.date, photos: d.photos, measurements, notes: d.notes?.trim() || null };
  if (id) await store.commit({ actor: 'user', kind: 'movement.body', description: 'Reper personal actualizat', ops: [{ type: 'patch', collection: 'bodyEntries', id, changes: clean }] });
  else await store.commit({ actor: 'user', kind: 'movement.body', description: 'Reper personal', ops: [{ type: 'put', collection: 'bodyEntries', record: { ...store.base('manual'), ...clean } as BodyEntry }] });
}
/** Ștergere definitivă, inclusiv copiile din istoricul acțiunilor. */
export async function deleteBodyEntry(store: Store, e: BodyEntry) {
  await store.commit({ actor: 'user', kind: 'movement.body', description: 'Reper personal șters', ops: [{ type: 'delete', collection: 'bodyEntries', id: e.id, hard: true }] });
  await store.purgeHistory(['bodyEntries']);
}

/* ---------- Export (schema: docs/movement-schema.md) ---------- */

const strip = <T extends object>(x: T) => { const { createdAt: _a, updatedAt: _b, version: _c, deletedAt: _d, source: _e, isDemo: _f, ...rest } = x as Record<string, unknown>; return rest; };

export function exportLibrary(exercises: ExerciseDefinition[], mset: MovementSettings | null) {
  return { schemaVersion: LIBRARY_VERSION, kind: LIBRARY_KIND, locale: 'ro-RO', collection: 'Ora Movement', assetBasePath: 'assets/movement/', locationPresets: mset?.locations.filter((l) => /^[a-z0-9-]+$/.test(l.id)) ?? [], exercises: exercises.map(strip) };
}

/** Istoricul, cu instantaneele lui. Fotografiile nu se exportă. */
export function exportHistory(d: MovementData, x: { profiles: MachineProfile[]; mset: MovementSettings | null; challenges: MovementChallenge[] }, now = new Date()) {
  return {
    schemaVersion: 1, kind: 'ora.movement.history', exportedAt: now.toISOString(), units: 'kg', locations: x.mset?.locations ?? [],
    machineProfiles: x.profiles.map((p) => { const { photo, ...r } = strip(p) as Record<string, unknown>; return { ...r, hasPhoto: !!photo }; }),
    confidence: x.mset?.confidence ?? {}, templates: d.routines.map(strip), plannedSessions: d.sessions.map(strip), workouts: [...d.workouts].filter((w) => w.status === 'done').sort((a, b) => a.date.localeCompare(b.date)).map(strip), challenges: x.challenges.map(strip),
  };
}

export type HistoryFilter = 'all' | 'strength' | 'cardio' | 'other';
export const matchesFilter = (w: Workout, f: HistoryFilter) => f === 'all' || (f === 'strength' ? w.type === 'strength' : f === 'cardio' ? ['walking', 'running', 'cycling', 'cardio'].includes(w.type) : !['strength', 'walking', 'running', 'cycling', 'cardio'].includes(w.type));
