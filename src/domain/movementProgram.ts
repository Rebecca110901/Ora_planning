/**
 * Movement · programul: validarea fișierului, importul (fără dubluri), activarea pe date calendaristice,
 * editarea sesiunilor și legătura în ambele sensuri cu agenda Ora.
 *
 * - Fișierul devine un șablon (`trainingPrograms`); sesiunile datate (`plannedSessions`) apar doar la activare,
 *   cu id-uri stabile `<program>/<sesiune>`.
 * - Fiecare sesiune are o singură activitate în agendă, cu id stabil `mv-<program>/<sesiune>`; mutarea
 *   într-o parte o mută și în cealaltă (comparăm cu ultima stare comună, `agenda.synced`).
 * - Istoricul (`workouts`) e un instantaneu: nimic de aici nu-l rescrie.
 */
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { arr, fail, httpsUrls, idStr, int, isCardio, isHold, isObj, optStr, planText, str, type Obj } from './movementLibrary';
import { draftToFields } from './tasks';
import { addDays, toLocalDate, toLocalTime } from './time';
import type { Intensity, MovementType, ExerciseDefinition, ExerciseTemplate, ID, LocalDate, LocalTime, PlannedSession, ProgramSession, ProgramShortVersion, ProgramWeek, Task, TrainingProgram, Workout } from './types';

export const PROGRAM_KIND = 'ora.movement.program';
export const PROGRAM_VERSION = 1;

export type ProgramFile = Omit<TrainingProgram, 'createdAt' | 'updatedAt' | 'version' | 'deletedAt' | 'source' | 'isDemo' | 'status' | 'agendaOptional' | 'replacesWeekly' | 'startDate'>;

/* ---------- Citirea fișierului ---------- */

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const validDate = (x: unknown): x is LocalDate => typeof x === 'string' && DATE_RE.test(x) && addDays(x, 0) === x;

function range(a: unknown, b: unknown, where: string, min: number, max: number): [number, number] {
  const lo = int(a, where, min, max), hi = int(b ?? a, where, min, max);
  return hi < lo ? fail(`${where}: maximul e mai mic decât minimul.`) : [lo, hi];
}

type Lib = ReadonlyMap<string, Pick<ExerciseDefinition, 'id' | 'name' | 'loadMode'>>;

function parseEntry(x: unknown, section: 'warmup' | 'main' | 'cooldown', id: string, where: string, lib: Lib, unknown: Set<string>): ExerciseTemplate {
  if (!isObj(x)) return fail(`${where}: element nevalid.`);
  const exerciseId = idStr(x.exerciseId, where);
  const def = lib.get(exerciseId);
  if (!def) unknown.add(exerciseId);
  const alternativeIds = x.alternativeIds === undefined ? undefined : arr(x.alternativeIds, where, 20).map((a) => { const v = idStr(a, where); if (!lib.has(v)) unknown.add(v); return v; });
  const base = { id, name: def?.name ?? exerciseId, exerciseId, section, optional: x.optional === true, ...(alternativeIds ? { alternativeIds } : {}), ...(x.intensity != null ? { effort: str(x.intensity, where, 40) } : {}) };
  const w = `${where}, ${base.name}`;
  if (x.minutes !== undefined || x.minutesMin !== undefined) {
    const [a, b] = x.minutes !== undefined ? range(x.minutes, x.minutes, `${w}, minute`, 1, 600) : range(x.minutesMin, x.minutesMax, `${w}, minute`, 1, 600);
    return { ...base, sets: 1, reps: null, weight: null, minutesMin: a, minutesMax: b, loadMode: 'cardio_time' };
  }
  const sets = int(x.sets, `${w}, serii`, 1, 20);
  const rest = isObj(x.restSeconds) ? range(x.restSeconds.min, x.restSeconds.max, `${w}, pauză`, 0, 1800) : null;
  const weight = x.plannedWeightKg ?? null;
  if (weight !== null && (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1000)) fail(`${w}: greutatea nu e validă.`);
  const common = { ...base, sets, weight: weight as number | null, perSide: x.perSide === true, restSec: rest?.[0] ?? null, restMaxSec: rest?.[1] ?? null, loadMode: def?.loadMode ?? null };
  if (x.holdSecondsMin !== undefined) { const [a, b] = range(x.holdSecondsMin, x.holdSecondsMax, `${w}, secunde`, 1, 3600); return { ...common, reps: null, secondsMin: a, secondsMax: b }; }
  const [a, b] = range(x.repsMin, x.repsMax, `${w}, repetări`, 1, 500);
  return { ...common, reps: a, repsMax: b };
}

export interface ParsedProgram { file: ProgramFile; unknownExercises: string[]; warnings: string[]; counts: { weeks: number; sessions: number; required: number; optional: number } }

export function parseProgram(raw: Obj, exercises: Pick<ExerciseDefinition, 'id' | 'name' | 'loadMode'>[]): ParsedProgram {
  if (raw.kind !== PROGRAM_KIND) fail('Fișierul nu este un program Movement.');
  if (raw.schemaVersion !== PROGRAM_VERSION) fail(`Versiunea ${String(raw.schemaVersion)} a programului nu e cunoscută încă.`);
  const lib: Lib = new Map(exercises.map((e) => [e.id, e]));
  const unknown = new Set<string>();
  const warnings: string[] = [];
  const id = idStr(raw.id, 'Program');
  const name = str(raw.name, 'Numele programului', 160);
  const durationWeeks = int(raw.durationWeeks, 'Durata programului', 1, 104);
  const timezone = optStr(raw.timezone, 'Fus orar', 60) ?? 'Europe/Bucharest';
  const ids = new Set<string>();
  const list = (x: unknown, section: 'warmup' | 'main' | 'cooldown', sid: string, where: string) => arr(x ?? [], where, 60).map((e, i) => parseEntry(e, section, `${sid}:${section}:${i}`, where, lib, unknown));
  const weeksRaw = arr(raw.weeks, 'Săptămâni', 104);
  if (weeksRaw.length !== durationWeeks) fail(`Programul anunță ${durationWeeks} săptămâni, dar conține ${weeksRaw.length}.`);
  const weeks = weeksRaw.map((w, wi): ProgramWeek => {
    if (!isObj(w)) return fail(`Săptămâna ${wi + 1}: nevalidă.`);
    const week = int(w.week, `Săptămâna ${wi + 1}`, 1, 104);
    if (week !== wi + 1) fail(`Săptămânile nu sunt în ordine (${week} în loc de ${wi + 1}).`);
    const sessions = arr(w.sessions, `Săptămâna ${week}, sesiuni`, 14).map((s, si): ProgramSession => {
      if (!isObj(s)) return fail(`Săptămâna ${week}, sesiunea ${si + 1}: nevalidă.`);
      const sid = idStr(s.id, `Săptămâna ${week}, sesiunea ${si + 1}`);
      if (ids.has(sid)) fail(`Sesiunea „${sid}” apare de două ori.`);
      ids.add(sid);
      const where = `Sesiunea ${sid}`;
      if (s.kind !== 'strength' && s.kind !== 'recovery') fail(`${where}: tip necunoscut.`);
      if (typeof s.required !== 'boolean') fail(`${where}: nu e clar dacă e obligatorie.`);
      const est = arr(s.estimatedMinutes, `${where}, durată`, 2);
      const entries = [...list(s.warmup, 'warmup', sid, where), ...list(s.items, 'main', sid, where), ...list(s.cooldown, 'cooldown', sid, where)];
      if (!entries.some((e) => e.section === 'main')) fail(`${where}: nu are exerciții.`);
      const nm = s.newMachineId == null ? null : idStr(s.newMachineId, where);
      if (nm && !lib.has(nm)) unknown.add(nm);
      const rir = isObj(s.targetRir) ? range(s.targetRir.min, s.targetRir.max, `${where}, RIR`, 0, 10) : null;
      return {
        id: sid, code: str(s.code, where, 8), dayOffset: int(s.dayOffset, `${where}, ziua`, 0, 6), title: str(s.title, where, 160), kind: s.kind as ProgramSession['kind'], required: s.required as boolean,
        estimatedMinutes: range(est[0], est[1], `${where}, durată`, 1, 600), entries, warmupSets: optStr(s.warmupSets, where), notes: optStr(s.notes, where), newMachineId: nm, targetRir: rir ? { min: rir[0], max: rir[1] } : null,
      };
    });
    return { week, phase: optStr(w.phase, `Săptămâna ${week}`, 80) ?? '', goal: optStr(w.goal, `Săptămâna ${week}`) ?? '', sessions };
  });
  let short: ProgramShortVersion | null = null;
  if (isObj(raw.firstVisitShortVersion)) {
    const v = raw.firstVisitShortVersion;
    const countsAs = idStr(v.countsAs, 'Varianta scurtă');
    if (!ids.has(countsAs)) fail('Varianta scurtă înlocuiește o sesiune care nu există.');
    const m = arr(v.minutes, 'Varianta scurtă, durată', 2);
    const sid = `${countsAs}:short`;
    short = { title: str(v.title, 'Varianta scurtă', 160), minutes: range(m[0], m[1], 'Varianta scurtă, durată', 1, 600), countsAs, note: optStr(v.note, 'Varianta scurtă'), entries: [...list(v.warmup ? [v.warmup] : [], 'warmup', sid, 'Varianta scurtă'), ...list(v.items, 'main', sid, 'Varianta scurtă'), ...list(v.cooldown ? [v.cooldown] : [], 'cooldown', sid, 'Varianta scurtă')] };
  }
  const requiredPerWeek = int(raw.requiredSessionsPerWeek ?? 0, 'Sesiuni pe săptămână', 0, 14), optionalPerWeek = int(raw.optionalSessionsPerWeek ?? 0, 'Sesiuni opționale', 0, 14);
  for (const w of weeks) if (w.sessions.filter((s) => s.required).length !== requiredPerWeek) warnings.push(`Săptămâna ${w.week} are ${w.sessions.filter((s) => s.required).length} sesiuni principale, nu ${requiredPerWeek}.`);
  const all = weeks.flatMap((w) => w.sessions);
  const progression = isObj(raw.progression) ? Object.fromEntries(Object.entries(raw.progression).slice(0, 12).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k.slice(0, 40), str(v, 'Progresie')])) : {};
  const sources = (Array.isArray(raw.sources) ? raw.sources : []).filter(isObj).filter((s) => httpsUrls([s.url]).length).map((s) => ({ title: str(s.title, 'Sursă', 200), url: s.url as string }));
  const challengeTemplates = (Array.isArray(raw.challengeTemplates) ? raw.challengeTemplates : []).filter(isObj).slice(0, 20).map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))));
  return {
    file: {
      id, name, schemaVersion: PROGRAM_VERSION, suggestedStartDate: validDate(raw.suggestedStartDate) ? raw.suggestedStartDate : null, timezone, durationWeeks, requiredPerWeek, optionalPerWeek,
      activationNote: optStr(raw.activationNote, 'Notă'), scheduleNote: optStr(raw.scheduleNote, 'Notă'), progression, short, weeks,
      extras: { challengeTemplates, sources, weekStartsOnProgramStart: raw.weekStartsOnProgramStart !== false, units: optStr(raw.units, 'Unități', 10) ?? 'kg', locale: optStr(raw.locale, 'Limba', 10) ?? 'ro-RO' },
    },
    unknownExercises: [...unknown], warnings, counts: { weeks: weeks.length, sessions: all.length, required: all.filter((s) => s.required).length, optional: all.filter((s) => !s.required).length },
  };
}

/* ---------- Export în același format (reimportabil) ---------- */

function entryOut(e: ExerciseTemplate): Obj {
  const alt = e.alternativeIds ? { alternativeIds: e.alternativeIds } : {};
  if (isCardio(e.loadMode) || e.minutesMin != null) {
    const mins = e.section === 'main' ? { minutesMin: e.minutesMin, minutesMax: e.minutesMax ?? e.minutesMin } : { minutes: e.minutesMin };
    return { exerciseId: e.exerciseId, ...mins, ...(e.effort ? { intensity: e.effort } : {}), ...alt, ...(e.section === 'main' || e.optional ? { optional: !!e.optional } : {}) };
  }
  const dose = isHold(e.loadMode) || e.secondsMin != null ? { holdSecondsMin: e.secondsMin, holdSecondsMax: e.secondsMax ?? e.secondsMin } : { repsMin: e.reps ?? 1, repsMax: e.repsMax ?? e.reps ?? 1 };
  return { exerciseId: e.exerciseId, sets: e.sets, plannedWeightKg: e.weight ?? null, perSide: !!e.perSide, optional: !!e.optional, ...dose, ...(e.restSec != null ? { restSeconds: { min: e.restSec, max: e.restMaxSec ?? e.restSec } } : {}), ...alt };
}
const part = (xs: ExerciseTemplate[], s: 'warmup' | 'main' | 'cooldown') => xs.filter((e) => (e.section ?? 'main') === s && e.exerciseId).map(entryOut);

/** Programul cu modificările tale; sesiunile editate înlocuiesc șablonul. */
export function exportProgram(p: TrainingProgram, sessions: PlannedSession[]): Obj {
  const edited = new Map(sessions.filter((s) => s.programId === p.id && s.customized && s.sourceId).map((s) => [s.sourceId!, s]));
  return {
    schemaVersion: PROGRAM_VERSION, kind: PROGRAM_KIND, id: p.id, name: p.name, locale: p.extras.locale, startDate: p.startDate, suggestedStartDate: p.suggestedStartDate ?? null, timezone: p.timezone,
    weekStartsOnProgramStart: p.extras.weekStartsOnProgramStart, durationWeeks: p.durationWeeks, requiredSessionsPerWeek: p.requiredPerWeek, optionalSessionsPerWeek: p.optionalPerWeek, units: p.extras.units,
    activationNote: p.activationNote, scheduleNote: p.scheduleNote, progression: p.progression,
    ...(p.short ? { firstVisitShortVersion: { title: p.short.title, minutes: p.short.minutes, warmup: part(p.short.entries, 'warmup')[0], items: part(p.short.entries, 'main'), cooldown: part(p.short.entries, 'cooldown')[0], countsAs: p.short.countsAs, note: p.short.note } } : {}),
    challengeTemplates: p.extras.challengeTemplates, sources: p.extras.sources,
    weeks: p.weeks.map((w) => ({
      week: w.week, phase: w.phase, goal: w.goal,
      sessions: w.sessions.map((s) => {
        const x = edited.get(s.id);
        const entries = x?.fullVersion?.entries ?? x?.entries ?? s.entries;
        return {
          id: s.id, code: s.code, dayOffset: s.dayOffset, title: x?.title ?? s.title, kind: s.kind, required: s.required, estimatedMinutes: x?.fullVersion?.estimatedMinutes ?? x?.estimatedMinutes ?? s.estimatedMinutes,
          warmup: part(entries, 'warmup'), ...(s.warmupSets ? { warmupSets: s.warmupSets } : {}), items: part(entries, 'main'), cooldown: part(entries, 'cooldown'),
          ...(s.kind === 'strength' ? { newMachineId: s.newMachineId ?? null } : {}), ...(s.targetRir ? { targetRir: s.targetRir } : {}), ...(s.notes ? { notes: s.notes } : {}),
        };
      }),
    })),
  };
}

/* ---------- Import ---------- */

const TEMPLATE_KEYS: (keyof ProgramFile)[] = ['name', 'schemaVersion', 'suggestedStartDate', 'timezone', 'durationWeeks', 'requiredPerWeek', 'optionalPerWeek', 'activationNote', 'scheduleNote', 'progression', 'short', 'weeks', 'extras'];
/** Comparație stabilă: ordinea cheilor și `undefined` nu contează. */
const canon = (x: unknown): string => JSON.stringify(x ?? null, (_k, v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, y]) => y != null).sort(([a], [b]) => a.localeCompare(b))) : v));

export type ImportState = 'new' | 'same' | 'changed';
export function importState(store: Store, file: ProgramFile): ImportState {
  const cur = store.get('trainingPrograms', file.id);
  if (!cur) return 'new';
  return TEMPLATE_KEYS.every((k) => canon(cur[k]) === canon(file[k])) ? 'same' : 'changed';
}

/** Importă sau actualizează șablonul. Sesiunile făcute, mutate sau editate de tine rămân cum sunt. */
export async function importProgram(store: Store, p: ParsedProgram, today: LocalDate, opts: { asCopy?: boolean } = {}): Promise<{ id: ID; state: ImportState }> {
  if (p.unknownExercises.length) fail(`Exerciții necunoscute: ${p.unknownExercises.join(', ')}. Importă întâi biblioteca.`);
  const state = importState(store, p.file);
  if (opts.asCopy && state !== 'new') {
    let n = 2;
    while (store.get('trainingPrograms', `${p.file.id}-${n}`)) n++;
    const id = `${p.file.id}-${n}`;
    const rec: TrainingProgram = { ...store.base('import', { id }), ...p.file, id, name: `${p.file.name} (${n})`, startDate: null, status: 'imported' };
    await store.commit({ actor: 'user', kind: 'movement.program', description: `Program clonat: ${rec.name}`, ops: [{ type: 'put', collection: 'trainingPrograms', record: rec }] });
    return { id, state: 'new' };
  }
  if (state === 'same') return { id: p.file.id, state };
  if (state === 'new') {
    const rec: TrainingProgram = { ...store.base('import', { id: p.file.id }), ...p.file, startDate: null, status: 'imported' };
    await store.commit({ actor: 'user', kind: 'movement.program', description: `Program importat: ${rec.name}`, ops: [{ type: 'put', collection: 'trainingPrograms', record: rec }] });
    return { id: rec.id, state };
  }
  const cur = store.get('trainingPrograms', p.file.id)!;
  const changes = Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, p.file[k] ?? null]));
  const ops: Op[] = [{ type: 'patch', collection: 'trainingPrograms', id: cur.id, changes }];
  if (cur.startDate) {
    const next = { ...cur, ...p.file } as TrainingProgram;
    ops.push(...sessionOps(store, next, cur.startDate, today, null, null));
  }
  await store.commit({ actor: 'user', kind: 'movement.program', description: `Program actualizat: ${p.file.name}`, ops });
  return { id: cur.id, state };
}

export async function cloneProgram(store: Store, p: TrainingProgram) {
  const root = p.id.replace(/-\d+$/, '');
  let n = 2;
  while (store.get('trainingPrograms', `${root}-${n}`)) n++;
  const id = `${root}-${n}`;
  const { createdAt: _c, updatedAt: _u, version: _v, ...rest } = p;
  const rec: TrainingProgram = { ...rest, ...store.base('manual', { id }), id, name: `${p.name.replace(/ \(\d+\)$/, '')} (${n})`, startDate: null, status: 'imported' };
  await store.commit({ actor: 'user', kind: 'movement.program', description: `Program clonat: ${rec.name}`, ops: [{ type: 'put', collection: 'trainingPrograms', record: rec }] });
  return id;
}

/* ---------- Agenda ---------- */

export const taskIdFor = (sessionId: ID) => `mv-${sessionId}`;
const midMinutes = (s: PlannedSession) => Math.max(5, Math.round((s.estimatedMinutes[0] + s.estimatedMinutes[1]) / 2));

function taskFields(s: PlannedSession, tz: string): Partial<Task> {
  const mins = midMinutes(s);
  return {
    ...draftToFields({ kind: 'task', title: s.title, isPriority: false, fixed: false, date: s.date, startTime: s.time, durationMinutes: s.time ? mins : null, description: [s.week ? `Săptămâna ${s.week}` : '', s.required ? '' : 'opțional', 'Movement'].filter(Boolean).join(' · ') }, tz),
    estimatedMinutes: mins,
  };
}
const stateOf = (s: PlannedSession) => ({ date: s.date, time: s.time ?? null, title: s.title });
const eq = (a: ReturnType<typeof stateOf>, b?: ReturnType<typeof stateOf> | null) => !!b && a.date === b.date && (a.time ?? null) === (b.time ?? null) && a.title === b.title;
function taskState(t: Task, tz: string) {
  return { date: t.start ? toLocalDate(t.start, tz) : (t.allDayDate ?? ''), time: t.start ? toLocalTime(t.start, tz) : null, title: t.title };
}

function wanted(s: PlannedSession, p: TrainingProgram | null | undefined) {
  if (s.status !== 'planned' || s.agenda?.hidden) return false;
  if (!s.programId) return true;
  return !!p && p.status === 'active' && (s.required || p.agendaOptional !== false);
}

/** Aduce activitatea din agendă la starea sesiunii, în același commit cu schimbarea (o singură anulare pentru amândouă). */
export function agendaOps(store: Store, s: PlannedSession, p: TrainingProgram | null | undefined, today: LocalDate, tz: string): { ops: Op[]; agenda: PlannedSession['agenda'] } {
  const id = taskIdFor(s.id);
  const t = store.get('tasks', id);
  if (!wanted(s, p)) {
    if (t && t.status !== 'done' && (s.status !== 'planned' || s.date >= today)) return { ops: [{ type: 'delete', collection: 'tasks', id }], agenda: { ...s.agenda, synced: null } };
    return { ops: [], agenda: s.agenda ?? null };
  }
  const synced = stateOf(s);
  if (!t) {
    if (s.date < today) return { ops: [], agenda: s.agenda ?? null };
    const task = { ...store.base('system', { id }), status: s.time ? 'planned' : 'unscheduled', postponeCount: 0, ...taskFields(s, tz), movementSessionId: s.id } as Task;
    return { ops: [{ type: 'put', collection: 'tasks', record: task }], agenda: { synced } };
  }
  const f = taskFields(s, tz);
  if (eq(taskState(t, tz), synced) && (t.estimatedMinutes ?? null) === (f.estimatedMinutes ?? null)) return { ops: [], agenda: { synced } };
  const { categoryId: _c, isPriority: _p, priority: _r, deadline: _d, ...move } = f;
  return { ops: [{ type: 'patch', collection: 'tasks', id, changes: { ...move, ...(t.status === 'done' ? {} : { status: s.time ? 'planned' : 'unscheduled' }) } }], agenda: { synced } };
}

/** Scrie o sesiune împreună cu activitatea ei din agendă. */
function writeSession(store: Store, s: PlannedSession, isNew: boolean, p: TrainingProgram | null | undefined, today: LocalDate, tz: string): Op[] {
  const a = agendaOps(store, s, p, today, tz);
  const rec = { ...s, agenda: a.agenda };
  if (isNew) return [{ type: 'put', collection: 'plannedSessions', record: rec }, ...a.ops];
  const { id, createdAt: _c, updatedAt: _u, version: _v, ...changes } = rec;
  return [{ type: 'patch', collection: 'plannedSessions', id, changes }, ...a.ops];
}
const tzOf = (store: Store) => store.all('profile')[0]?.timezone ?? 'Europe/Bucharest';
const programOf = (store: Store, s: Pick<PlannedSession, 'programId'>) => (s.programId ? store.get('trainingPrograms', s.programId) : null);

/**
 * Sincronizarea cu agenda (rulează după schimbări): mutat în agendă → se mută sesiunea; șters din agendă →
 * sesiunea rămâne în Movement, fără eveniment; bifat în agendă → se notează ca făcut, fără serii sau minute inventate.
 */
export async function syncSessions(store: Store, today: LocalDate, tz: string) {
  const ops: Op[] = [];
  const sessions = store.all('plannedSessions');
  const byId = new Map(sessions.map((s) => [s.id, s]));
  for (const t of store.all('tasks')) if (t.movementSessionId && !byId.has(t.movementSessionId) && t.status !== 'done') ops.push({ type: 'delete', collection: 'tasks', id: t.id });
  const logs = new Map<ID, Workout[]>();
  for (const w of store.all('workouts')) if (w.plannedSessionId) logs.set(w.plannedSessionId, [...(logs.get(w.plannedSessionId) ?? []), w]);
  for (const s of sessions) {
    const p = programOf(store, s);
    const t = store.get('tasks', taskIdFor(s.id));
    const mine = logs.get(s.id) ?? [];
    if (wanted(s, p)) {
      if (!t && s.agenda?.synced) { ops.push({ type: 'patch', collection: 'plannedSessions', id: s.id, changes: { agenda: { hidden: true, synced: null } } }); continue; }
      if (t && eq(stateOf(s), s.agenda?.synced)) {
        const ts = taskState(t, tz);
        if (ts.date && !eq(ts, s.agenda?.synced)) { ops.push({ type: 'patch', collection: 'plannedSessions', id: s.id, changes: { ...ts, moved: s.moved || ts.date !== s.date, agenda: { synced: ts } } }); }
      } else if (!mine.some((w) => w.status === 'done')) {
        const a = agendaOps(store, s, p, today, tz);
        if (a.ops.length || !eq(stateOf(s), s.agenda?.synced) && a.agenda?.synced) ops.push(...a.ops, { type: 'patch', collection: 'plannedSessions', id: s.id, changes: { agenda: a.agenda } });
      }
    } else if (t && t.status !== 'done') { const a = agendaOps(store, s, p, today, tz); if (a.ops.length) ops.push(...a.ops, { type: 'patch', collection: 'plannedSessions', id: s.id, changes: { agenda: a.agenda } }); }
    if (!t) continue;
    const done = mine.filter((w) => w.status === 'done');
    const complete = done.filter((w) => !w.partial);
    if (t.status === 'done' && !complete.length) {
      if (done.length) ops.push({ type: 'patch', collection: 'workouts', id: done[0].id, changes: { partial: false } });
      else if (!mine.length) ops.push({ type: 'put', collection: 'workouts', record: { ...store.base('manual'), kind: 'workout', type: s.kind === 'recovery' ? 'walking' : 'strength', name: s.title, date: s.date > today ? today : s.date, status: 'done', plannedSessionId: s.id, locationId: s.locationId, fromTask: true, minutes: null, exercises: [], notes: null } as Workout });
    } else if (t.status !== 'done' && complete.length) {
      if (complete.every((w) => w.fromTask)) for (const w of complete) ops.push({ type: 'delete', collection: 'workouts', id: w.id });
      else ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { status: 'done' } });
    }
  }
  if (ops.length) await store.commit({ actor: 'system', kind: 'movement.agenda', description: 'Movement sincronizat cu agenda', ops });
  return ops.length;
}

/* ---------- Activare ---------- */

export const sessionIdFor = (programId: ID, sourceId: string) => `${programId}/${sourceId}`;
const touched = (store: Store, id: ID) => store.all('workouts').some((w) => w.plannedSessionId === id);

/** Sesiunile unui program pe date. Cele începute/făcute nu se ating; cele mutate sau editate își păstrează modificările. */
function sessionOps(store: Store, p: TrainingProgram, start: LocalDate, today: LocalDate, time: LocalTime | null, locationId: ID | null, redate = false, restore = false): Op[] {
  const tz = tzOf(store);
  const ops: Op[] = [];
  const keep = new Set<ID>();
  for (const w of p.weeks) for (const s of w.sessions) {
    const id = sessionIdFor(p.id, s.id);
    keep.add(id);
    const cur = store.get('plannedSessions', id);
    if (cur && touched(store, id)) continue;
    const date = addDays(start, (w.week - 1) * 7 + s.dayOffset);
    const content = { week: w.week, code: s.code, title: s.title, kind: s.kind, required: s.required, estimatedMinutes: s.estimatedMinutes, entries: s.entries, warmupSets: s.warmupSets ?? null, notes: s.notes ?? null, newMachineId: s.newMachineId ?? null, targetRir: s.targetRir ?? null };
    if (!cur) {
      const rec: PlannedSession = { ...store.base('import', { id }), programId: p.id, sourceId: s.id, ...content, date, time, locationId, status: 'planned', agenda: null };
      ops.push(...writeSession(store, rec, true, p, today, tz));
    } else if (restore) {
      ops.push(...writeSession(store, { ...cur, ...content, date, status: 'planned', moved: false, customized: false, fullVersion: null, agenda: cur.agenda?.hidden ? null : cur.agenda }, false, p, today, tz));
    } else {
      const next: PlannedSession = { ...cur, ...(cur.customized || cur.fullVersion ? {} : content), ...(redate ? { date, time, locationId: locationId ?? cur.locationId, moved: false, agenda: cur.agenda?.hidden ? null : cur.agenda } : {}) };
      ops.push(...writeSession(store, next, false, p, today, tz));
    }
  }
  // sesiuni scoase din fișier: dispar doar dacă nu au fost folosite sau editate
  for (const s of store.all('plannedSessions')) if (s.programId === p.id && !keep.has(s.id) && !touched(store, s.id) && !s.customized) {
    ops.push({ type: 'delete', collection: 'plannedSessions', id: s.id });
    if (store.get('tasks', taskIdFor(s.id))) ops.push({ type: 'delete', collection: 'tasks', id: taskIdFor(s.id) });
  }
  return ops;
}

export interface ActivateOptions { startDate: LocalDate; time: LocalTime | null; locationId: ID | null; agendaOptional: boolean; replacesWeekly: boolean }
/** Pornește programul la data confirmată (sau îl mută la altă dată). Un singur program activ. */
export async function activateProgram(store: Store, id: ID, o: ActivateOptions, today: LocalDate) {
  const p = store.get('trainingPrograms', id);
  if (!p) throw new Error('Programul nu mai există.');
  if (!validDate(o.startDate)) throw new Error('Alege data de început.');
  const changes = { status: 'active' as const, startDate: o.startDate, agendaOptional: o.agendaOptional, replacesWeekly: o.replacesWeekly };
  const ops: Op[] = [{ type: 'patch', collection: 'trainingPrograms', id, changes }];
  for (const other of store.all('trainingPrograms')) if (other.id !== id && other.status === 'active') ops.push(...pauseOps(store, other, today));
  ops.push(...sessionOps(store, { ...p, ...changes }, o.startDate, today, o.time, o.locationId, true));
  await store.commit({ actor: 'user', kind: 'movement.program', description: `Program activat: ${p.name}`, ops });
}

function pauseOps(store: Store, p: TrainingProgram, today: LocalDate): Op[] {
  const next = { ...p, status: 'paused' as const };
  const ops: Op[] = [{ type: 'patch', collection: 'trainingPrograms', id: p.id, changes: { status: 'paused' } }];
  for (const s of store.all('plannedSessions')) if (s.programId === p.id) { const a = agendaOps(store, s, next, today, tzOf(store)); if (a.ops.length) ops.push(...a.ops, { type: 'patch', collection: 'plannedSessions', id: s.id, changes: { agenda: a.agenda } }); }
  return ops;
}
/** Oprește programul: sesiunile și istoricul rămân, evenimentele viitoare ies din agendă. */
export const pauseProgram = (store: Store, p: TrainingProgram, today: LocalDate) => store.commit({ actor: 'user', kind: 'movement.program', description: `Program oprit: ${p.name}`, ops: pauseOps(store, p, today) });

/* ---------- Sesiuni ---------- */

const saved = (store: Store, s: PlannedSession) => store.get('plannedSessions', s.id) ?? s;

export async function moveSession(store: Store, s0: PlannedSession, to: LocalDate, time: LocalTime | null, today: LocalDate, following = false) {
  const s = saved(store, s0);
  if (!validDate(to)) throw new Error('Data nu e validă.');
  const tz = tzOf(store), p = programOf(store, s);
  const shift = Math.round((Date.parse(to) - Date.parse(s.date)) / 86400000);
  const list = following && s.programId ? store.all('plannedSessions').filter((x) => x.id !== s.id && x.programId === s.programId && x.date >= s.date && x.date >= today && x.status === 'planned' && !touched(store, x.id)) : [];
  const home = plannedDate(store, s);
  const ops = writeSession(store, { ...s, date: to, time, moved: to !== home, ...(s.programId ? {} : { originDate: home }), agenda: s.agenda }, false, p, today, tz);
  if (shift) for (const x of list) ops.push(...writeSession(store, { ...x, date: addDays(x.date, shift), moved: true }, false, p, today, tz));
  await store.commit({ actor: 'user', kind: 'movement.session', description: `${s.title}: mutat pe ${to}${list.length ? ', cu tot ce urmează' : ''}`, ops });
}

export async function setSessionSkipped(store: Store, s0: PlannedSession, skipped: boolean, today: LocalDate) {
  const s = saved(store, s0);
  await store.commit({ actor: 'user', kind: 'movement.session', description: `${s.title}: ${skipped ? 'omis' : 'readus în plan'}`, ops: writeSession(store, { ...s, status: skipped ? 'skipped' : 'planned' }, false, programOf(store, s), today, tzOf(store)) });
}

/** Evenimentul șters din agendă revine doar dacă îl ceri. */
export async function showInAgenda(store: Store, s0: PlannedSession, today: LocalDate) {
  const s = saved(store, s0);
  await store.commit({ actor: 'user', kind: 'movement.session', description: `${s.title}: din nou în agendă`, ops: writeSession(store, { ...s, agenda: null }, false, programOf(store, s), today, tzOf(store)) });
}

export function validateEntries(entries: ExerciseTemplate[]): string | null {
  if (!entries.length) return 'Adaugă cel puțin un exercițiu.';
  const bad = (x: number | null | undefined, min: number, max: number) => x != null && (!Number.isInteger(x) || x < min || x > max);
  for (const e of entries) {
    if (!e.name.trim()) return 'Fiecare exercițiu are nevoie de un nume.';
    if (bad(e.sets, 1, 20)) return `${e.name}: seriile sunt între 1 și 20.`;
    if (bad(e.reps, 1, 500) || bad(e.repsMax, 1, 500) || (e.reps != null && e.repsMax != null && e.repsMax < e.reps)) return `${e.name}: verifică repetările.`;
    if (bad(e.secondsMin, 1, 3600) || bad(e.secondsMax, 1, 3600) || (e.secondsMin != null && e.secondsMax != null && e.secondsMax < e.secondsMin)) return `${e.name}: verifică secundele.`;
    if (bad(e.minutesMin, 1, 600) || bad(e.minutesMax, 1, 600) || (e.minutesMin != null && e.minutesMax != null && e.minutesMax < e.minutesMin)) return `${e.name}: verifică minutele.`;
    if (bad(e.restSec, 0, 1800)) return `${e.name}: pauza e între 0 și 1800 de secunde.`;
    if (e.weight != null && (!Number.isFinite(e.weight) || e.weight < 0 || e.weight > 1000)) return `${e.name}: greutatea nu e validă.`;
  }
  return null;
}

/** Data de la care a pornit: din program sau, la cele adăugate de tine, prima dată aleasă. */
export function originalDate(s: PlannedSession, p: TrainingProgram | null | undefined): LocalDate {
  if (!s.programId) return s.originDate ?? s.date;
  const src = p?.weeks.flatMap((w) => w.sessions.map((x) => ({ w: w.week, x }))).find(({ x }) => x.id === s.sourceId);
  return src && p?.startDate ? addDays(p.startDate, (src.w - 1) * 7 + src.x.dayOffset) : s.date;
}
const plannedDate = (store: Store, s: PlannedSession) => originalDate(s, programOf(store, s));

/** Schimbă între ele zilele (și orele) a două sesiuni: soluția când ziua aleasă e ocupată. */
export async function swapSessions(store: Store, a0: PlannedSession, b0: PlannedSession, today: LocalDate) {
  const a = saved(store, a0), b = saved(store, b0), tz = tzOf(store);
  if (touched(store, a.id) || touched(store, b.id)) throw new Error('O sesiune începută sau făcută nu își mai schimbă ziua.');
  const to = (s: PlannedSession, x: PlannedSession) => { const home = plannedDate(store, s); return writeSession(store, { ...s, date: x.date, time: x.time, moved: x.date !== home, ...(s.programId ? {} : { originDate: home }) }, false, programOf(store, s), today, tz); };
  await store.commit({ actor: 'user', kind: 'movement.session', description: `${a.title} și ${b.title}: zile schimbate între ele`, ops: [...to(a, b), ...to(b, a)] });
}

const templateOf = (store: Store, s: PlannedSession) => {
  const p = programOf(store, s);
  const src = p?.weeks.flatMap((w) => w.sessions).find((x) => x.id === s.sourceId);
  return src ? { title: src.title, estimatedMinutes: src.estimatedMinutes, entries: src.entries } : (s.original ?? null);
};
/** Conținutul de la început al sesiunii (din program sau de dinainte de prima ta modificare). Data nu se schimbă. */
export async function restoreSession(store: Store, s0: PlannedSession, today: LocalDate) {
  const s = saved(store, s0), t = templateOf(store, s);
  if (!t) throw new Error('Nu există o variantă originală.');
  await store.commit({ actor: 'user', kind: 'movement.session', description: `${t.title}: varianta originală`, ops: writeSession(store, { ...s, ...t, customized: false, fullVersion: null, original: null }, false, programOf(store, s), today, tzOf(store)) });
}

/** O copie independentă, în altă zi; nu schimbă programul. */
export async function duplicateSession(store: Store, s0: PlannedSession, date: LocalDate, time: LocalTime | null, today: LocalDate) {
  const s = saved(store, s0);
  if (!validDate(date)) throw new Error('Data nu e validă.');
  const rec: PlannedSession = { ...store.base('manual'), programId: null, sourceId: null, week: null, code: null, date, time, title: s.title, kind: s.kind, required: false, estimatedMinutes: s.estimatedMinutes, entries: s.entries.map((e) => ({ ...e, id: newId() })), warmupSets: s.warmupSets ?? null, notes: s.notes ?? null, targetRir: s.targetRir ?? null, locationId: s.locationId, routineId: s.routineId ?? null, status: 'planned', agenda: null };
  await store.commit({ actor: 'user', kind: 'movement.session', description: `${s.title}: copie pe ${date}`, ops: writeSession(store, rec, true, null, today, tzOf(store)) });
  return rec.id;
}

/** Ce s-ar schimba la restaurare: sesiunile neîncepute care nu mai sunt ca în program. */
export function programChanges(store: Store, p: TrainingProgram) {
  return store.all('plannedSessions').filter((s) => s.programId === p.id && !touched(store, s.id) && (s.customized || s.fullVersion || s.status !== 'planned' || s.agenda?.hidden || s.date !== originalDate(s, p))).length;
}
/** Programul ca la început: conținut, zile, sesiuni anulate sau șterse. Ce ai făcut și sesiunile adăugate de tine rămân. */
export async function restoreProgram(store: Store, p0: TrainingProgram, today: LocalDate) {
  const p = store.get('trainingPrograms', p0.id);
  if (!p?.startDate) throw new Error('Programul nu e pornit.');
  const any = store.all('plannedSessions').find((s) => s.programId === p.id);
  await store.commit({ actor: 'user', kind: 'movement.program', description: `Program restaurat: ${p.name}`, ops: sessionOps(store, p, p.startDate, today, any?.time ?? null, any?.locationId ?? null, false, true) });
}

const DOSE: (keyof ExerciseTemplate)[] = ['sets', 'reps', 'repsMax', 'secondsMin', 'secondsMax', 'minutesMin', 'minutesMax', 'perSide', 'optional', 'effort', 'restSec', 'restMaxSec', 'weight', 'notes'];

/**
 * Duce o editare și în sesiunile viitoare de același fel: doar ce s-a schimbat (exercițiu înlocuit, adăugat, scos,
 * serii modificate), ca progresia pe săptămâni să nu fie suprascrisă.
 */
export function applyEdit(before: ExerciseTemplate[], after: ExerciseTemplate[], target: ExerciseTemplate[]): ExerciseTemplate[] {
  const sec = (e: ExerciseTemplate) => e.section ?? 'main';
  const idn = (e: ExerciseTemplate) => `${sec(e)}|${e.exerciseId ?? e.name}`;
  let out = target.map((e) => ({ ...e }));
  const prev = new Map(before.map((e) => [e.id, e]));
  for (const b of before) if (!after.some((a) => a.id === b.id)) out = out.filter((e) => idn(e) !== idn(b));
  for (const a of after) {
    const b = prev.get(a.id);
    if (!b) { if (!out.some((e) => idn(e) === idn(a))) out.push({ ...a, id: newId() }); continue; }
    const changed = DOSE.filter((k) => (a[k] ?? null) !== (b[k] ?? null));
    const swap = idn(a) !== idn(b);
    if (!changed.length && !swap) continue;
    out = out.map((e) => {
      if (idn(e) !== idn(b)) return e;
      if (changed.length || swap) e = { ...e, setPlan: null };
      const kind = swap && planKind(a) !== planKind(b) ? { ...a, id: e.id } : swap ? { ...e, name: a.name, exerciseId: a.exerciseId, loadMode: a.loadMode, perSide: a.perSide, section: a.section, alternativeIds: a.alternativeIds } : { ...e };
      for (const k of changed) (kind as Record<string, unknown>)[k] = a[k] ?? null;
      return kind;
    });
  }
  const common = (xs: ExerciseTemplate[], ys: ExerciseTemplate[]) => xs.map(idn).filter((k) => ys.some((y) => idn(y) === k)).join(',');
  if (common(before, after) !== common(after, before) || after.some((a) => !prev.has(a.id))) {
    const pos = new Map(after.map((e, i) => [idn(e), i]));
    out = out.map((e, i) => ({ e, p: pos.get(idn(e)) ?? i + 0.5 })).sort((x, y) => x.p - y.p).map((x) => x.e);
  }
  const rank = { warmup: 0, main: 1, cooldown: 2 };
  return out.map((e, i) => ({ e, i })).sort((x, y) => rank[sec(x.e)] - rank[sec(y.e)] || x.i - y.i).map((x) => x.e);
}
const planKind = (e: ExerciseTemplate) => (e.minutesMin != null ? 'min' : e.secondsMin != null ? 'sec' : 'rep');

/** Are sesiuni „de același tip” (aceeași literă din program sau același șablon)? */
export const hasSeries = (s: Pick<PlannedSession, 'programId' | 'routineId'>) => !!s.programId || !!s.routineId;

export interface SessionEdit { title?: string; entries?: ExerciseTemplate[]; locationId?: ID | null }
/** Editează doar sesiunea sau și pe cele viitoare cu același cod. Antrenamentele terminate nu se schimbă niciodată. */
export async function editSession(store: Store, s0: PlannedSession, ch: SessionEdit, scope: 'this' | 'future', today: LocalDate) {
  const s = saved(store, s0);
  if (ch.entries) { const e = validateEntries(ch.entries); if (e) throw new Error(e); }
  if (ch.title !== undefined && !ch.title.trim()) throw new Error('Dă un nume sesiunii.');
  const tz = tzOf(store), p = programOf(store, s);
  const apply = (x: PlannedSession, entries?: ExerciseTemplate[]): PlannedSession => ({ ...x, ...(ch.title !== undefined ? { title: ch.title.trim() } : {}), ...(entries ? { entries } : {}), ...(ch.locationId !== undefined ? { locationId: ch.locationId } : {}), ...(ch.title !== undefined || entries ? { customized: true, ...(x.programId ? {} : { original: x.original ?? { title: x.title, estimatedMinutes: x.estimatedMinutes, entries: x.entries } }) } : {}) });
  const ops = writeSession(store, apply(s, ch.entries), false, p, today, tz);
  let n = 1;
  if (scope === 'future' && hasSeries(s)) for (const x of store.all('plannedSessions')) {
    if (x.id === s.id || !(s.programId ? x.programId === s.programId && x.code === s.code : !x.programId && x.routineId === s.routineId) || x.date <= s.date || x.status === 'removed' || touched(store, x.id)) continue;
    ops.push(...writeSession(store, apply(x, ch.entries ? applyEdit(s.entries, ch.entries, x.entries) : undefined), false, p, today, tz));
    n++;
  }
  await store.commit({ actor: 'user', kind: 'movement.session', description: `${s.title}: modificat${n > 1 ? ` în ${n} sesiuni` : ''}`, ops });
  return n;
}

export async function addSession(store: Store, d: { title: string; date: LocalDate; time: LocalTime | null; entries: ExerciseTemplate[]; locationId: ID | null; estimatedMinutes?: number | null; routineId?: ID | null; notes?: string | null; type?: MovementType | null; intensity?: Intensity | null }, today: LocalDate) {
  const err = !d.title.trim() ? 'Dă un nume sesiunii.' : validateEntries(d.entries);
  if (err) throw new Error(err);
  const m = d.estimatedMinutes ?? 45;
  const rec: PlannedSession = { ...store.base('manual'), programId: null, sourceId: null, week: null, code: null, date: d.date, time: d.time, title: d.title.trim(), kind: d.entries.every((e) => isCardio(e.loadMode)) ? 'recovery' : 'strength', required: false, estimatedMinutes: [m, m], entries: d.entries.map((e) => ({ ...e, id: newId() })), locationId: d.locationId, routineId: d.routineId ?? null, type: d.type ?? null, intensity: d.intensity ?? null, notes: d.notes?.trim() || null, status: 'planned', agenda: null };
  await store.commit({ actor: 'user', kind: 'movement.session', description: `Sesiune adăugată: ${rec.title}`, ops: writeSession(store, rec, true, null, today, tzOf(store)) });
  return rec.id;
}
/** Din program: dispare din plan, dar revine la „Restaurează programul”. Adăugată de tine: se șterge. Istoricul rămâne. */
export async function removeSession(store: Store, s0: PlannedSession) {
  const s = saved(store, s0);
  const ops: Op[] = [s.programId ? { type: 'patch', collection: 'plannedSessions', id: s.id, changes: { status: 'removed', agenda: null } } : { type: 'delete', collection: 'plannedSessions', id: s.id }];
  const t = store.get('tasks', taskIdFor(s.id));
  if (t && t.status !== 'done') ops.push({ type: 'delete', collection: 'tasks', id: t.id });
  await store.commit({ actor: 'user', kind: 'movement.session', description: `Sesiune ștearsă: ${s.title}`, ops });
}

/** Varianta scurtă înlocuiește sesiunea pe care o reprezintă (nu se adaugă una în plus) și se poate schimba la loc. */
export async function setShortVersion(store: Store, s0: PlannedSession, on: boolean, today: LocalDate) {
  const s = saved(store, s0), p = programOf(store, s);
  if (touched(store, s.id)) throw new Error('Sesiunea e deja începută.');
  let next: PlannedSession;
  if (on) {
    if (!p?.short || p.short.countsAs !== s.sourceId || s.fullVersion) return;
    next = { ...s, fullVersion: { title: s.title, estimatedMinutes: s.estimatedMinutes, entries: s.entries }, title: p.short.title, estimatedMinutes: p.short.minutes, entries: p.short.entries };
  } else {
    if (!s.fullVersion) return;
    next = { ...s, ...s.fullVersion, fullVersion: null };
  }
  await store.commit({ actor: 'user', kind: 'movement.session', description: on ? `${s.title}: varianta scurtă` : `${next.title}: varianta întreagă`, ops: writeSession(store, next, false, p, today, tzOf(store)) });
}

export const entriesSummary = (s: Pick<PlannedSession, 'entries'>) => s.entries.filter((e) => (e.section ?? 'main') === 'main').map((e) => `${e.name} ${planText(e)}`).join(', ');
export const addedDays = (a: LocalDate, b: LocalDate) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
/** Săptămâna din program pentru o zi (1…N) sau null în afara lui. */
export function programWeekOn(p: TrainingProgram | null | undefined, date: LocalDate): number | null {
  if (!p?.startDate) return null;
  const w = Math.floor(addedDays(p.startDate, date) / 7) + 1;
  return w >= 1 && w <= p.durationWeeks ? w : null;
}
