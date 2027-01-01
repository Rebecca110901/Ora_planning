/**
 * Operații pe activități (task/event). Logică deterministă, validată înainte de commit.
 * Aceleași funcții vor fi folosite de UI și de instrumentele lui Milo (etapa 2).
 */
import type { Op, Store, Actor } from '@/data/store';
import { completeRoutineOps, reopenRoutineOps } from './habits';
import { materializeOps, skipOccurrence } from './recurrence';
import { addDays, localToInstant, toLocalDate, toLocalTime } from './time';
import type { ID, LocalDate, LocalTime, PlanOverride, Task } from './types';

export interface TaskDraft {
  kind: Task['kind'];
  title: string;
  description?: string;
  categoryId?: ID;
  isPriority: boolean;
  fixed: boolean;
  /** Data executării; fără `startTime` → activitate neprogramată în acea zi. */
  date: LocalDate;
  startTime?: LocalTime | null;
  durationMinutes?: number | null;
  deadline?: LocalDate | null;
  /** Legături opționale (doar dacă sunt prezente în draft se scriu). */
  projectId?: ID | null;
  goalIds?: ID[];
}

export type DraftErrors = Partial<Record<keyof TaskDraft, string>>;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function normalizeTime(input: string): string | null {
  const s = input.trim().replace('.', ':');
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? '0');
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function validateDraft(d: TaskDraft): DraftErrors {
  const e: DraftErrors = {};
  if (!d.title.trim()) e.title = 'Scrie un titlu.';
  if (d.title.length > 200) e.title = 'Titlul e prea lung (max. 200 caractere).';
  if (!DATE_RE.test(d.date)) e.date = 'Data nu e validă.';
  if (d.startTime && !TIME_RE.test(d.startTime)) e.startTime = 'Ora trebuie să fie HH:MM.';
  if (d.startTime && !d.durationMinutes) e.durationMinutes = 'Alege o durată.';
  if (d.durationMinutes != null && (d.durationMinutes < 5 || d.durationMinutes > 24 * 60)) {
    e.durationMinutes = 'Durata trebuie să fie între 5 minute și 24 de ore.';
  }
  if (d.kind === 'event' && !d.startTime) e.startTime = 'Un eveniment are nevoie de oră.';
  if (d.deadline && !DATE_RE.test(d.deadline)) e.deadline = 'Termenul nu e valid.';
  return e;
}

/** Transformă draftul în câmpuri de Task (intervale în UTC, în fusul utilizatorului). */
export function draftToFields(d: TaskDraft, tz: string): Partial<Task> {
  const scheduled = !!d.startTime;
  const start = scheduled ? localToInstant(d.date, d.startTime!, tz) : null;
  const end = start && d.durationMinutes ? new Date(start.getTime() + d.durationMinutes * 60000) : null;
  return {
    kind: d.kind,
    title: d.title.trim(),
    description: d.description?.trim() || undefined,
    categoryId: d.categoryId,
    isPriority: d.isPriority,
    priority: d.isPriority ? 'high' : 'none',
    fixed: d.kind === 'event' ? true : d.fixed,
    start: start ? start.toISOString() : null,
    end: end ? end.toISOString() : null,
    allDay: !scheduled,
    allDayDate: scheduled ? null : d.date,
    estimatedMinutes: d.durationMinutes ?? null,
    deadline: d.deadline ? localToInstant(d.deadline, '23:59', tz).toISOString() : null,
    ...('projectId' in d ? { projectId: d.projectId ?? null } : {}),
    ...('goalIds' in d ? { goalIds: d.goalIds ?? [] } : {}),
  };
}

export function taskToDraft(t: Task, tz: string): TaskDraft {
  return {
    kind: t.kind,
    title: t.title,
    description: t.description,
    categoryId: t.categoryId,
    isPriority: t.isPriority,
    fixed: t.fixed,
    date: t.start ? toLocalDate(t.start, tz) : (t.allDayDate ?? toLocalDate(new Date(), tz)),
    startTime: t.start ? toLocalTime(t.start, tz) : null,
    durationMinutes: t.start && t.end ? Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000) : (t.estimatedMinutes ?? null),
    deadline: t.deadline ? toLocalDate(t.deadline, tz) : null,
    projectId: t.projectId ?? null,
    goalIds: t.goalIds ?? [],
  };
}

export class ValidationError extends Error {
  constructor(public errors: DraftErrors) {
    super(Object.values(errors).join(' '));
  }
}

/** `extraOps`: operații scrise în același commit (ex. relația „în paralel” cu altă activitate). */
export async function createTask(store: Store, d: TaskDraft, tz: string, actor: Actor = 'user', extraOps?: (task: Task) => Op[]) {
  const errors = validateDraft(d);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const fields = draftToFields(d, tz);
  const task: Task = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    status: d.startTime ? 'planned' : 'unscheduled',
    postponeCount: 0,
    ...fields,
  } as Task;
  const entry = await store.commit({ actor, kind: 'task.create', description: `Adăugat: ${task.title}`, ops: [{ type: 'put', collection: 'tasks', record: task }, ...(extraOps?.(task) ?? [])] });
  return Object.assign(task, { actionId: entry.id });
}

/**
 * Aplică o modificare unei activități. Pentru o apariție recurentă virtuală, o transformă întâi
 * în activitate reală + excepție („doar aceasta”), totul într-un singur commit atomic.
 */
export function patchTask(store: Store, t: Task, changes: Partial<Task>, kind: string, description: string, actor: Actor = 'user', extraOps?: (updated: Task) => Op[]) {
  const { ops, real } = materializeOps(store, t);
  ops.push({ type: 'patch', collection: 'tasks', id: real.id, changes, expectedVersion: t.virtual ? real.version : t.version });
  if (extraOps) ops.push(...extraOps({ ...real, ...changes } as Task));
  return store.commit({ actor, kind, description, ops });
}

export async function updateTask(store: Store, t: Task, d: TaskDraft, tz: string, actor: Actor = 'user') {
  const errors = validateDraft(d);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const fields = draftToFields(d, tz);
  // Mutată în alt proiect → nu mai aparține etapei vechi.
  if (fields.projectId !== undefined && fields.projectId !== (t.projectId ?? null)) Object.assign(fields, { milestoneId: null, projectOrder: null });
  // Statusul „planificat/neprogramat” urmează existența orei; restul statusurilor se păstrează.
  const status: Task['status'] =
    t.status === 'planned' || t.status === 'unscheduled' || t.status === 'postponed'
      ? (fields.start ? 'planned' : 'unscheduled')
      : t.status;
  // Foaia din Today știe doar „prioritate” da/nu; nu pierde o prioritate medie sau mică aleasă în proiect.
  if (!d.isPriority && (t.priority === 'low' || t.priority === 'medium')) fields.priority = t.priority;
  return patchTask(store, t, { ...fields, status }, 'task.update', `Modificat: ${fields.title}`, actor);
}

export async function setDone(store: Store, t: Task, done: boolean, actor: Actor = 'user') {
  if (t.kind === 'event') throw new Error('O întâlnire nu se bifează ca realizată.');
  const status: Task['status'] = done ? 'done' : t.start ? 'planned' : 'unscheduled';
  if (t.routineId && t.occurrenceKey) {
    // Blocul unei rutine: finalizarea bifează pașii și obiceiurile legate, în același commit.
    const { ops, real } = materializeOps(store, t);
    ops.push({ type: 'patch', collection: 'tasks', id: real.id, changes: { status }, expectedVersion: t.virtual ? real.version : t.version });
    ops.push(...(done ? completeRoutineOps(store, t.routineId, t.occurrenceKey, actor) : reopenRoutineOps(store, t.routineId, t.occurrenceKey)));
    return store.commit({ actor, kind: done ? 'task.complete' : 'task.reopen', description: `${done ? 'Finalizat' : 'Redeschis'}: ${t.title}`, ops });
  }
  return patchTask(store, t, { status }, done ? 'task.complete' : 'task.reopen', `${done ? 'Finalizat' : 'Redeschis'}: ${t.title}`, actor);
}

/**
 * Amână o zi (aceeași oră). Activitățile fixe nu se mută automat.
 * Termenul-limită NU se schimbă la replanificare.
 */
export async function postponeOneDay(store: Store, t: Task, tz: string, actor: Actor = 'user') {
  if (t.fixed || t.kind === 'event') throw new Error('Activitatea e fixă — o muți doar editând-o.');
  const changes: Partial<Task> = { postponeCount: (t.postponeCount ?? 0) + 1 };
  if (t.start && t.end) {
    const date = addDays(toLocalDate(t.start, tz), 1);
    const start = localToInstant(date, toLocalTime(t.start, tz), tz);
    const dur = Date.parse(t.end) - Date.parse(t.start);
    changes.start = start.toISOString();
    changes.end = new Date(start.getTime() + dur).toISOString();
    changes.status = 'planned';
  } else if (t.allDayDate) {
    changes.allDayDate = addDays(t.allDayDate, 1);
  }
  return patchTask(store, t, changes, 'task.postpone', `Amânat pe mâine: ${t.title}`, actor);
}

/** Mută pe altă zi, la aceeași oră (sau tot fără oră). Nu se numără ca amânare. */
export async function moveToDate(store: Store, t: Task, date: LocalDate, tz: string, actor: Actor = 'user') {
  if (t.start && t.end) return moveTask(store, t, date, toLocalTime(t.start, tz), tz, actor);
  return patchTask(store, t, { allDay: true, allDayDate: date }, 'task.move', `Mutat pe ${date}: ${t.title}`, actor);
}

/**
 * Mută o activitate la o nouă oră de început (păstrează durata și termenul).
 * Mutarea manuală e permisă și pentru activitățile fixe — utilizatorul decide.
 */
export async function moveTask(store: Store, t: Task, date: LocalDate, time: LocalTime, tz: string, actor: Actor = 'user', extraOps?: (moved: Task) => Op[]) {
  const dur = t.start && t.end ? Date.parse(t.end) - Date.parse(t.start) : (t.estimatedMinutes ?? 60) * 60000;
  const start = localToInstant(date, time, tz);
  return patchTask(store, t, {
    start: start.toISOString(), end: new Date(start.getTime() + dur).toISOString(), allDay: false, allDayDate: null,
    status: t.status === 'done' ? 'done' : 'planned',
  }, 'task.move', `Mutat la ${time}: ${t.title}`, actor, extraOps);
}

/** Durata efectivă introdusă manual (minute) — sursă pentru Insights. */
export async function setActualMinutes(store: Store, t: Task, minutes: number | null, actor: Actor = 'user') {
  if (minutes != null && (minutes < 0 || minutes > 24 * 60)) throw new Error('Durata efectivă trebuie să fie între 0 și 24 de ore.');
  return patchTask(store, t, { actualMinutes: minutes }, 'task.actual', `Durată efectivă: ${t.title}`, actor);
}

export async function deleteTask(store: Store, t: Task, actor: Actor = 'user') {
  if (t.recurrenceId) return skipOccurrence(store, t, actor);
  const ops: Op[] = [{ type: 'delete', collection: 'tasks', id: t.id, expectedVersion: t.version }];
  ops.push(...workoutSkipOps(store, t));
  return store.commit({ actor, kind: 'task.delete', description: `Șters: ${t.title}`, ops });
}

/**
 * O activitate din planul de mișcare (ex. „Plimbare”) se regenerează din plan;
 * ștergerea ei înseamnă „sar peste ea doar în ziua asta”, altfel ar reapărea la următoarea sincronizare.
 */
export function workoutSkipOps(store: Store, t: Task): Op[] {
  const key = t.workoutKey;
  if (!key || key.length < 12) return [];
  const date = key.slice(0, 10);
  const rest = key.slice(11);
  if (rest.startsWith('o-')) {
    const id = rest.slice(2);
    return store.get('planOverrides', id) ? [{ type: 'delete', collection: 'planOverrides', id }] : [];
  }
  const rec = { ...store.base('manual'), date, type: 'skip', entryId: rest } as PlanOverride;
  return [{ type: 'put', collection: 'planOverrides', record: rec }];
}

/* ---------- Conflicte ---------- */

export interface Conflict {
  a: ID;
  b: ID;
  minutes: number;
}

/** Suprapuneri între activități programate (activitățile anulate/sărite nu contează). */
export function findConflicts(tasks: Task[]): Conflict[] {
  const active = tasks
    .filter((t) => t.start && t.end && !t.deletedAt && !['cancelled', 'skipped', 'done'].includes(t.status))
    .map((t) => ({ id: t.id, s: Date.parse(t.start!), e: Date.parse(t.end!) }))
    .sort((x, y) => x.s - y.s);
  const out: Conflict[] = [];
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length && active[j].s < active[i].e; j++) {
      const overlap = Math.min(active[i].e, active[j].e) - active[j].s;
      if (overlap > 0) out.push({ a: active[i].id, b: active[j].id, minutes: Math.round(overlap / 60000) });
    }
  }
  return out;
}

export function isOverdue(t: Task, now: Date): boolean {
  if (['done', 'cancelled', 'skipped'].includes(t.status) || t.kind === 'event') return false;
  if (t.deadline && Date.parse(t.deadline) < now.getTime()) return true;
  return !!t.end && Date.parse(t.end) < now.getTime() && t.status !== 'in_progress';
}

/* ---------- Primul interval liber ---------- */

/**
 * Primul interval liber din fereastra zilei în care încape durata cerută.
 * Pentru ziua curentă pornește de la ora actuală (rotunjită la 5 minute). Nu suprapune nimic.
 */
export function firstFreeSlot(
  tasks: Task[],
  date: LocalDate,
  tz: string,
  minutes: number,
  window: { dayStart: LocalTime; dayEnd: LocalTime },
  now: Date,
  excludeId?: ID,
): LocalTime | null {
  const STEP = 5 * 60000;
  let ws = localToInstant(date, window.dayStart, tz).getTime();
  const we = localToInstant(date, window.dayEnd, tz).getTime();
  if (toLocalDate(now, tz) === date) ws = Math.max(ws, Math.ceil(now.getTime() / STEP) * STEP);
  const busy = tasks
    .filter((t) => t.id !== excludeId && t.start && t.end && !t.deletedAt && !['cancelled', 'skipped'].includes(t.status))
    .map((t) => ({ s: Date.parse(t.start!), e: Date.parse(t.end!) }))
    .filter((b) => b.e > ws && b.s < we)
    .sort((a, b) => a.s - b.s);
  let cursor = ws;
  for (const b of busy) {
    if (b.s - cursor >= minutes * 60000) break;
    cursor = Math.max(cursor, Math.ceil(b.e / STEP) * STEP);
  }
  if (we - cursor < minutes * 60000) return null;
  return toLocalTime(new Date(cursor), tz);
}

/** Până la `limit` intervale libere în care încape durata (pentru propuneri). */
export function freeSlots(
  tasks: Task[],
  date: LocalDate,
  tz: string,
  minutes: number,
  window: { dayStart: LocalTime; dayEnd: LocalTime },
  now: Date,
  limit = 3,
  after?: LocalTime,
): { start: LocalTime; end: LocalTime }[] {
  const out: { start: LocalTime; end: LocalTime }[] = [];
  let from = after ?? window.dayStart;
  for (let i = 0; i < limit; i++) {
    const s = firstFreeSlot(tasks, date, tz, minutes, { dayStart: from, dayEnd: window.dayEnd }, now);
    if (!s) break;
    const endD = new Date(localToInstant(date, s, tz).getTime() + minutes * 60000);
    out.push({ start: s, end: toLocalTime(endD, tz) });
    from = toLocalTime(endD, tz);
    if (from <= s) break;
  }
  return out;
}
