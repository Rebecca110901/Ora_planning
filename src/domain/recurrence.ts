/**
 * Activități recurente (spec cap. 5): reguli simple, apariții calculate pe dată locală
 * (corecte la schimbarea orei), excepții per apariție („doar aceasta”) și editare „toate”.
 */
import type { Actor, Op, Store } from '@/data/store';
import { addDays, daysInMonth, localToInstant, weekday } from './time';
import type { ID, LocalDate, Recurrence, RecurrenceTemplate, RepeatRule, Task } from './types';

const WEEKDAY_NAMES = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];

function dayIndex(d: LocalDate) {
  const [y, m, dd] = d.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, dd) / 86400000);
}

export function occursOn(rule: RepeatRule, startDate: LocalDate, until: LocalDate | null | undefined, date: LocalDate): boolean {
  if (date < startDate || (until && date > until)) return false;
  const interval = Math.max(1, rule.interval || 1);
  if (rule.freq === 'daily') return (dayIndex(date) - dayIndex(startDate)) % interval === 0;
  if (rule.freq === 'weekly') {
    if (!rule.weekdays.includes(weekday(date))) return false;
    // săptămâni numărate de luni
    const monday = (d: LocalDate) => dayIndex(d) - ((weekday(d) + 6) % 7);
    return Math.round((monday(date) - monday(startDate)) / 7) % interval === 0;
  }
  const [sy, sm] = startDate.split('-').map(Number);
  const [y, m, d] = date.split('-').map(Number);
  const months = (y - sy) * 12 + (m - sm);
  if (months % interval !== 0) return false;
  return d === Math.min(rule.monthDay, daysInMonth(y, m));
}

export function describeRule(rule: RepeatRule, until?: LocalDate | null): string {
  let s: string;
  if (rule.freq === 'daily') s = rule.interval > 1 ? `la fiecare ${rule.interval} zile` : 'zilnic';
  else if (rule.freq === 'weekly') {
    const days = [...rule.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    if (days.join() === '1,2,3,4,5') s = 'în zilele lucrătoare';
    else s = `${rule.interval > 1 ? `la fiecare ${rule.interval} săptămâni, ` : 'în fiecare '}${days.map((d) => WEEKDAY_NAMES[d]).join(', ')}`;
  } else s = `${rule.interval > 1 ? `la fiecare ${rule.interval} luni` : 'lunar'}, pe ${rule.monthDay}`;
  return until ? `${s}, până pe ${until}` : s;
}

export function occurrenceId(recId: ID, date: LocalDate) {
  return `rec_${recId}_${date}`;
}

/** Aparițiile virtuale dintr-un interval, fără cele sărite sau înlocuite de activități reale. */
export function expandRecurrences(recs: Recurrence[], from: LocalDate, to: LocalDate): Task[] {
  const out: Task[] = [];
  for (const r of recs) {
    if (r.deletedAt) continue;
    const ex = new Set(r.exceptions.map((e) => e.occurrenceKey));
    for (let d = from < r.startDate ? r.startDate : from; d <= to; d = addDays(d, 1)) {
      if (r.until && d > r.until) break;
      if (ex.has(d) || !occursOn(r.rule, r.startDate, r.until, d)) continue;
      out.push(occurrenceTask(r, d));
    }
  }
  return out;
}

export function occurrenceTask(r: Recurrence, date: LocalDate): Task {
  const t = r.template;
  const start = t.startTime ? localToInstant(date, t.startTime, r.timezone) : null;
  const end = start && t.durationMinutes ? new Date(start.getTime() + t.durationMinutes * 60000) : null;
  return {
    id: occurrenceId(r.id, date),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    version: r.version,
    source: r.source,
    isDemo: r.isDemo,
    kind: t.kind,
    title: t.title,
    description: t.description,
    categoryId: t.categoryId,
    status: start ? 'planned' : 'unscheduled',
    isPriority: t.isPriority,
    priority: t.isPriority ? 'high' : 'none',
    fixed: t.kind === 'event' ? true : t.fixed,
    start: start?.toISOString() ?? null,
    end: end?.toISOString() ?? null,
    allDay: !start,
    allDayDate: start ? null : date,
    estimatedMinutes: t.durationMinutes,
    recurrenceId: r.id,
    occurrenceKey: date,
    postponeCount: 0,
    virtual: true,
    ...(t.routineId ? { routineId: t.routineId } : {}),
  };
}

/**
 * Pentru a modifica o singură apariție: creează activitatea reală și marchează excepția.
 * Returnează operațiile și activitatea reală (pe care se aplică apoi modificarea, în același commit).
 */
export function materializeOps(store: Store, t: Task): { ops: Op[]; real: Task } {
  if (!t.virtual || !t.recurrenceId || !t.occurrenceKey) return { ops: [], real: t };
  const r = store.get('recurrences', t.recurrenceId);
  if (!r) throw new Error('Recurența nu mai există.');
  const { virtual: _v, id: _id, version: _ver, createdAt: _c, updatedAt: _u, ...fields } = t;
  const real: Task = { ...store.base('manual', { isDemo: r.isDemo }), ...fields } as Task;
  const exceptions = [...r.exceptions.filter((e) => e.occurrenceKey !== t.occurrenceKey), { occurrenceKey: t.occurrenceKey, type: 'override' as const, taskId: real.id }];
  return {
    real,
    ops: [
      { type: 'put', collection: 'tasks', record: real },
      { type: 'patch', collection: 'recurrences', id: r.id, changes: { exceptions }, expectedVersion: r.version },
    ],
  };
}

export async function createRecurrence(
  store: Store,
  input: { rule: RepeatRule; startDate: LocalDate; until?: LocalDate | null; timezone: string; template: RecurrenceTemplate },
  actor: Actor = 'user',
  extraOps?: (rec: Recurrence) => Op[],
) {
  if (!input.template.title.trim()) throw new Error('Scrie un titlu.');
  if (input.rule.freq === 'weekly' && input.rule.weekdays.length === 0) throw new Error('Alege cel puțin o zi a săptămânii.');
  if (input.until && input.until < input.startDate) throw new Error('Data de final e înaintea datei de început.');
  const rec: Recurrence = { ...store.base(actor === 'milo' ? 'milo' : 'manual'), ...input, exceptions: [] };
  return store.commit({ actor, kind: 'recurrence.create', description: `Recurent: ${input.template.title} (${describeRule(input.rule, input.until)})`, ops: [{ type: 'put', collection: 'recurrences', record: rec }, ...(extraOps?.(rec) ?? [])] });
}

export async function updateRecurrence(
  store: Store,
  r: Recurrence,
  changes: Partial<Pick<Recurrence, 'rule' | 'until' | 'template'>>,
  actor: Actor = 'user',
) {
  return store.commit({ actor, kind: 'recurrence.update', description: `Modificat (toate): ${changes.template?.title ?? r.template.title}`, ops: [{ type: 'patch', collection: 'recurrences', id: r.id, changes, expectedVersion: r.version }] });
}

/** Sare peste o singură apariție (fără a atinge celelalte). */
export async function skipOccurrence(store: Store, t: Task, actor: Actor = 'user') {
  const r = store.get('recurrences', t.recurrenceId!);
  if (!r || !t.occurrenceKey) throw new Error('Recurența nu mai există.');
  const ops: Op[] = [];
  const exceptions = r.exceptions.filter((e) => e.occurrenceKey !== t.occurrenceKey);
  exceptions.push({ occurrenceKey: t.occurrenceKey, type: 'skip' });
  ops.push({ type: 'patch', collection: 'recurrences', id: r.id, changes: { exceptions }, expectedVersion: r.version });
  if (!t.virtual) ops.push({ type: 'delete', collection: 'tasks', id: t.id, expectedVersion: t.version });
  return store.commit({ actor, kind: 'recurrence.skip', description: `Șters doar ${t.occurrenceKey}: ${t.title}`, ops });
}

/** Oprește toată seria. Aparițiile deja finalizate rămân în istoric. */
export async function deleteRecurrence(store: Store, recId: ID, actor: Actor = 'user') {
  const r = store.get('recurrences', recId);
  if (!r) throw new Error('Recurența nu mai există.');
  const ops: Op[] = [{ type: 'delete', collection: 'recurrences', id: r.id, expectedVersion: r.version }];
  for (const t of store.all('tasks')) {
    if (t.recurrenceId === r.id && t.status !== 'done') ops.push({ type: 'delete', collection: 'tasks', id: t.id });
  }
  return store.commit({ actor, kind: 'recurrence.delete', description: `Șters (toate): ${r.template.title}`, ops });
}

/** Toate activitățile (reale + apariții recurente) dintr-un interval de zile locale. */
export function tasksWithOccurrences(tasks: Task[], recs: Recurrence[], from: LocalDate, to: LocalDate): Task[] {
  return [...tasks, ...expandRecurrences(recs, from, to)];
}

/** Transformă o activitate obișnuită în serie recurentă (atomic: seria nouă + activitatea veche ștearsă). */
export async function convertToRecurrence(
  store: Store,
  t: Task,
  input: { rule: RepeatRule; startDate: LocalDate; until?: LocalDate | null; timezone: string; template: RecurrenceTemplate },
  actor: Actor = 'user',
) {
  if (input.rule.freq === 'weekly' && input.rule.weekdays.length === 0) throw new Error('Alege cel puțin o zi a săptămânii.');
  const rec: Recurrence = { ...store.base('manual'), ...input, exceptions: [] };
  return store.commit({
    actor, kind: 'recurrence.convert', description: `Devine recurent: ${input.template.title}`,
    ops: [{ type: 'put', collection: 'recurrences', record: rec }, { type: 'delete', collection: 'tasks', id: t.id, expectedVersion: t.version }],
  });
}
