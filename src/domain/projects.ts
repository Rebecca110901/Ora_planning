/**
 * Proiecte (spec cap. 6): progres ponderat pe etape, dependențe, sănătate și următorul pas.
 * Tot ce e calculat (progres, risc, următor pas) se derivă la citire — nu se stochează,
 * deci finalizarea unei sarcini din Today actualizează imediat proiectul și obiectivele legate.
 */
import { newId } from '@/data/ids';
import type { Actor, Op, Store } from '@/data/store';
import { addDays, toLocalDate, toLocalTime } from './time';
import type { ID, LocalDate, Milestone, Project, Task } from './types';

export const DEFAULT_TASK_MINUTES = 30;
const DAY = 86_400_000;

/* ---------- Selecție ---------- */

export function projectMilestones(milestones: Milestone[], projectId: ID) {
  return milestones.filter((m) => m.projectId === projectId && !m.deletedAt).sort((a, b) => a.order - b.order);
}

/** Sarcinile proiectului (fără cele anulate/sărite și fără apariții virtuale). */
export function projectTasks(tasks: Task[], projectId: ID) {
  return tasks.filter((t) => t.projectId === projectId && !t.deletedAt && !t.virtual && t.status !== 'cancelled' && t.status !== 'skipped');
}

export function taskEffort(t: Task): number {
  if (t.estimatedMinutes && t.estimatedMinutes > 0) return t.estimatedMinutes;
  if (t.start && t.end) return Math.max(5, Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000));
  return DEFAULT_TASK_MINUTES;
}

const isDone = (t: Task) => t.status === 'done';

/* ---------- Progres ---------- */

export interface StageProgress {
  milestoneId: ID | null;
  title: string;
  weight: number;
  /** null = etapa nu are încă nimic de măsurat */
  fraction: number | null;
  tasksDone: number;
  tasksTotal: number;
  effortDone: number;
  effortTotal: number;
  done: boolean;
}

export interface ProjectProgress {
  fraction: number | null;
  stages: StageProgress[];
  effortDone: number;
  effortTotal: number;
  tasksDone: number;
  tasksTotal: number;
  formula: string;
}

function sumEffort(list: Task[]) {
  return list.reduce((s, t) => s + taskEffort(t), 0);
}

export function milestoneComplete(m: Milestone, tasks: Task[]) {
  if (m.done) return true;
  const own = tasks.filter((t) => t.milestoneId === m.id && !t.deletedAt && t.status !== 'cancelled' && t.status !== 'skipped');
  return own.length > 0 && own.every(isDone);
}

/**
 * Progresul reflectă efortul, nu numărul de bife:
 *  - fără etape: efort realizat / efort total (durata estimată a fiecărei sarcini);
 *  - cu etape: media ponderată a etapelor (ponderi explicite, editabile);
 *    progresul unei etape = efortul realizat al sarcinilor ei, sau 100% dacă e marcată finalizată.
 */
export function computeProgress(project: Project, milestones: Milestone[], tasks: Task[]): ProjectProgress {
  const ms = projectMilestones(milestones, project.id);
  const tks = projectTasks(tasks, project.id);
  const done = tks.filter(isDone);
  const base = { effortDone: sumEffort(done), effortTotal: sumEffort(tks), tasksDone: done.length, tasksTotal: tks.length };

  if (project.status === 'done') {
    return { ...base, fraction: 1, stages: [], formula: 'Proiectul e marcat ca finalizat.' };
  }

  if (!ms.length) {
    if (!tks.length) return { ...base, fraction: null, stages: [], formula: 'Adaugă etape sau sarcini ca să se poată calcula progresul.' };
    return {
      ...base,
      fraction: base.effortDone / base.effortTotal,
      stages: [],
      formula: `Efort realizat ÷ efort total. Fiecare sarcină cântărește după durata estimată (fără estimare: ${DEFAULT_TASK_MINUTES} min).`,
    };
  }

  const ids = new Set(ms.map((m) => m.id));
  const stages: StageProgress[] = ms.map((m) => {
    const own = tks.filter((t) => t.milestoneId === m.id);
    const ownDone = own.filter(isDone);
    const eT = sumEffort(own);
    const eD = sumEffort(ownDone);
    const complete = milestoneComplete(m, tasks);
    return {
      milestoneId: m.id, title: m.title, weight: Math.max(0, m.weight),
      fraction: complete ? 1 : own.length ? eD / eT : 0,
      tasksDone: ownDone.length, tasksTotal: own.length, effortDone: eD, effortTotal: eT, done: complete,
    };
  });
  const loose = tks.filter((t) => !t.milestoneId || !ids.has(t.milestoneId));
  if (loose.length) {
    const ld = loose.filter(isDone);
    stages.push({
      milestoneId: null, title: 'Alte sarcini', weight: 1,
      fraction: sumEffort(ld) / sumEffort(loose),
      tasksDone: ld.length, tasksTotal: loose.length, effortDone: sumEffort(ld), effortTotal: sumEffort(loose), done: ld.length === loose.length,
    });
  }
  const totalW = stages.reduce((s, x) => s + x.weight, 0);
  const fraction = totalW > 0 ? stages.reduce((s, x) => s + x.weight * (x.fraction ?? 0), 0) / totalW : null;
  return {
    ...base, fraction, stages,
    formula: 'Media ponderată a etapelor: Σ (pondere × progresul etapei) ÷ Σ ponderi. Progresul unei etape = efortul realizat al sarcinilor ei (100% dacă e marcată finalizată).' +
      (loose.length ? ' Sarcinile fără etapă formează „Alte sarcini”, cu pondere 1.' : ''),
  };
}

/* ---------- Dependențe ---------- */

export interface Blocker {
  kind: 'task' | 'milestone';
  id: ID;
  title: string;
}

/** Ce împiedică începerea unei sarcini: sarcini nefinalizate de care depinde sau etape anterioare nefinalizate. */
export function blockersFor(task: Task, tasks: Task[], milestones: Milestone[]): Blocker[] {
  const out: Blocker[] = [];
  for (const id of task.dependsOn ?? []) {
    const dep = tasks.find((t) => t.id === id && !t.deletedAt);
    if (dep && !isDone(dep) && dep.status !== 'cancelled' && dep.status !== 'skipped') out.push({ kind: 'task', id: dep.id, title: dep.title });
  }
  const m = task.milestoneId ? milestones.find((x) => x.id === task.milestoneId && !x.deletedAt) : null;
  for (const id of m?.dependsOn ?? []) {
    const dm = milestones.find((x) => x.id === id && !x.deletedAt);
    if (dm && !milestoneComplete(dm, tasks)) out.push({ kind: 'milestone', id: dm.id, title: dm.title });
  }
  return out;
}

/**
 * Verifică dacă programarea unei sarcini la `start` încalcă o dependență.
 * Întoarce o explicație sau null. O dependență nefinalizată trebuie să se termine înainte de început.
 */
export function dependencyViolation(task: Task, start: Date, tasks: Task[], milestones: Milestone[], tz: string): string | null {
  const blockers = blockersFor(task, tasks, milestones);
  for (const b of blockers) {
    const deps = b.kind === 'task'
      ? tasks.filter((t) => t.id === b.id)
      : tasks.filter((t) => t.milestoneId === b.id && !t.deletedAt && !isDone(t) && t.status !== 'cancelled' && t.status !== 'skipped');
    if (b.kind === 'milestone' && !deps.length) return `Etapa „${b.title}” nu e încă finalizată.`;
    for (const d of deps) {
      if (!d.end) return `„${task.title}” depinde de „${d.title}”, care nu e încă programată sau făcută.`;
      if (Date.parse(d.end) > start.getTime()) {
        return `„${task.title}” depinde de „${d.title}”, care se termină abia pe ${toLocalDate(d.end, tz)} la ${toLocalTime(d.end, tz)}.`;
      }
    }
  }
  return null;
}

/** Ar crea un ciclu adăugarea dependenței from → dependsOn? */
export function wouldCycle(edges: Map<ID, ID[]>, from: ID, dependsOn: ID): boolean {
  const seen = new Set<ID>();
  const stack = [dependsOn];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(edges.get(cur) ?? []));
  }
  return false;
}

/* ---------- Următorul pas ---------- */

export function nextStep(project: Project, milestones: Milestone[], tasks: Task[]): Task | null {
  const ms = projectMilestones(milestones, project.id);
  const order = new Map(ms.map((m, i) => [m.id, i]));
  const open = projectTasks(tasks, project.id).filter((t) => !isDone(t) && !blockersFor(t, tasks, milestones).length);
  open.sort((a, b) => {
    const oa = a.milestoneId && order.has(a.milestoneId) ? order.get(a.milestoneId)! : 1e6;
    const ob = b.milestoneId && order.has(b.milestoneId) ? order.get(b.milestoneId)! : 1e6;
    if (oa !== ob) return oa - ob;
    const sa = a.start ? Date.parse(a.start) : Infinity;
    const sb = b.start ? Date.parse(b.start) : Infinity;
    if (sa !== sb) return sa - sb;
    return a.createdAt.localeCompare(b.createdAt);
  });
  return open[0] ?? null;
}

/* ---------- Sănătate ---------- */

export type HealthStatus = 'done' | 'no_data' | 'no_deadline' | 'on_track' | 'behind' | 'impossible' | 'overdue';

export interface ProjectHealth {
  status: HealthStatus;
  label: string;
  actual: number | null;
  planned: number | null;
  remainingMinutes: number;
  daysLeft: number | null;
  /** minute libere estimate până la termen (din programul real) */
  capacityMinutes: number | null;
  minutesPerDay: number | null;
  risks: string[];
  assumptions: string[];
}

export function daysBetween(a: LocalDate, b: LocalDate) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY);
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Sănătatea proiectului: progres planificat vs efectiv + traseu de recuperare.
 * `freeMinutesOn(date)` dă timpul liber real al zilei (din Today); capacitatea se însumează până la termen (max. 120 de zile).
 */
export function projectHealth(
  project: Project, milestones: Milestone[], tasks: Task[], now: Date, tz: string,
  freeMinutesOn?: (date: LocalDate) => number,
): ProjectHealth {
  const prog = computeProgress(project, milestones, tasks);
  const today = toLocalDate(now, tz);
  const remaining = Math.max(0, prog.effortTotal - prog.effortDone);
  const risks: string[] = [];
  const assumptions: string[] = [];

  const tks = projectTasks(tasks, project.id);
  const overdueTasks = tks.filter((t) => !isDone(t) && ((t.deadline && Date.parse(t.deadline) < now.getTime()) || (t.end && Date.parse(t.end) < now.getTime() && t.status !== 'in_progress')));
  if (overdueTasks.length) risks.push(`${overdueTasks.length} ${overdueTasks.length === 1 ? 'sarcină a rămas' : 'sarcini au rămas'} în urmă.`);
  const blocked = tks.filter((t) => !isDone(t) && blockersFor(t, tasks, milestones).length);
  if (blocked.length) risks.push(`${blocked.length} ${blocked.length === 1 ? 'sarcină e blocată' : 'sarcini sunt blocate'} de dependențe.`);
  const lateMs = projectMilestones(milestones, project.id).filter((m) => m.dueDate && m.dueDate < today && !milestoneComplete(m, tasks));
  if (lateMs.length) risks.push(`Etapa „${lateMs[0].title}” a depășit data${lateMs.length > 1 ? ` (și încă ${lateMs.length - 1})` : ''}.`);
  if (project.status === 'active' && tks.length && !nextStep(project, milestones, tasks) && prog.fraction !== null && prog.fraction < 1) {
    risks.push('Nu există un următor pas posibil acum.');
  }

  const result = (status: HealthStatus, label: string, extra: Partial<ProjectHealth> = {}): ProjectHealth => ({
    status, label, actual: prog.fraction, planned: null, remainingMinutes: remaining, daysLeft: null,
    capacityMinutes: null, minutesPerDay: null, risks, assumptions, ...extra,
  });

  if (project.status === 'done') return result('done', 'Finalizat.');
  if (prog.fraction === null) return result('no_data', 'Nu sunt încă destule date: adaugă etape sau sarcini.');
  if (!project.deadline) return result('no_deadline', 'Fără termen — progresul nu se poate compara cu un plan.');

  const daysLeft = daysBetween(today, project.deadline);
  if (daysLeft < 0) {
    risks.unshift(`Termenul (${project.deadline}) a trecut.`);
    return result('overdue', 'Termenul a trecut.', { daysLeft });
  }

  // Progres planificat: din datele etapelor, dacă există; altfel liniar între început și termen.
  const ms = projectMilestones(milestones, project.id);
  const dated = ms.filter((m) => m.dueDate);
  let planned: number;
  if (dated.length) {
    const totalW = ms.reduce((s, m) => s + Math.max(0, m.weight), 0) || 1;
    planned = ms.filter((m) => m.dueDate && m.dueDate <= today).reduce((s, m) => s + Math.max(0, m.weight), 0) / totalW;
    assumptions.push('Planul vine din datele etapelor: o etapă cu data trecută ar trebui să fie gata.');
  } else {
    const start = project.startDate ?? toLocalDate(project.createdAt, tz);
    const span = Math.max(1, daysBetween(start, project.deadline));
    planned = Math.min(1, Math.max(0, daysBetween(start, today) / span));
    assumptions.push('Etapele nu au date, așa că planul presupune un ritm constant de la început până la termen.');
  }

  const daysForWork = daysLeft + 1; // inclusiv azi și ziua termenului
  const minutesPerDay = remaining > 0 ? Math.ceil(remaining / daysForWork) : 0;
  let capacity: number | null = null;
  if (freeMinutesOn) {
    capacity = 0;
    const n = Math.min(daysForWork, 120);
    for (let i = 0; i < n; i++) capacity += freeMinutesOn(addDays(today, i));
    assumptions.push(`Capacitatea = timpul liber din programul tău până la termen${daysForWork > 120 ? ' (primele 120 de zile)' : ''}, fără alte proiecte.`);
  }
  assumptions.push(`Efortul rămas se bazează pe duratele estimate (fără estimare: ${DEFAULT_TASK_MINUTES} min/sarcină).`);

  const extra = { planned, daysLeft, capacityMinutes: capacity, minutesPerDay };
  if (capacity !== null && remaining > capacity) {
    risks.unshift(`Efortul rămas (${Math.round(remaining / 60)}h) depășește timpul liber până la termen (${Math.round(capacity / 60)}h).`);
    return result('impossible', 'Planul nu încape până la termen.', extra);
  }
  if (prog.fraction + 0.15 < planned) {
    return result('behind', `În urmă: ${pct(prog.fraction)} realizat față de ${pct(planned)} planificat.`, extra);
  }
  if (daysLeft <= 7 && prog.fraction < 0.8) risks.push('Termenul e în mai puțin de o săptămână.');
  return result('on_track', `Pe drumul cel bun: ${pct(prog.fraction)} realizat, ${pct(planned)} planificat.`, extra);
}

/* ---------- Operații ---------- */

export interface ProjectDraft {
  title: string;
  purpose?: string;
  description?: string;
  startDate?: LocalDate | null;
  deadline?: LocalDate | null;
  categoryId?: ID;
  budgetEnabled?: boolean;
  budgetMinor?: number;
  currency?: string;
}

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function validateProject(d: ProjectDraft): string | null {
  if (!d.title.trim()) return 'Scrie un nume pentru proiect.';
  if (d.title.length > 120) return 'Numele e prea lung (max. 120 caractere).';
  if (d.deadline && !DATE_RE.test(d.deadline)) return 'Termenul nu e valid.';
  if (d.startDate && !DATE_RE.test(d.startDate)) return 'Data de început nu e validă.';
  if (d.startDate && d.deadline && d.startDate > d.deadline) return 'Începutul e după termen.';
  return null;
}

function projectRecord(store: Store, d: ProjectDraft, actor: Actor): Project {
  return {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    title: d.title.trim(), purpose: d.purpose?.trim() || undefined, description: d.description?.trim() || undefined,
    status: 'active', startDate: d.startDate ?? null, deadline: d.deadline ?? null, categoryId: d.categoryId,
    budgetEnabled: !!d.budgetEnabled, budgetMinor: d.budgetMinor, currency: d.currency ?? 'RON', expenses: [], resources: [],
  };
}

export async function createProject(store: Store, d: ProjectDraft, actor: Actor = 'user') {
  const err = validateProject(d);
  if (err) throw new Error(err);
  const p = projectRecord(store, d, actor);
  await store.commit({ actor, kind: 'project.create', description: `Proiect nou: ${p.title}`, ops: [{ type: 'put', collection: 'projects', record: p }] });
  return p;
}

export async function updateProject(store: Store, p: Project, changes: Partial<Project>, actor: Actor = 'user', description = `Proiect modificat: ${p.title}`) {
  if (changes.title !== undefined || changes.deadline !== undefined || changes.startDate !== undefined) {
    const err = validateProject({ title: changes.title ?? p.title, deadline: changes.deadline !== undefined ? changes.deadline : p.deadline, startDate: changes.startDate !== undefined ? changes.startDate : p.startDate });
    if (err) throw new Error(err);
  }
  return store.commit({ actor, kind: 'project.update', description, ops: [{ type: 'patch', collection: 'projects', id: p.id, changes, expectedVersion: p.version }] });
}

const STATUS_LABEL: Record<Project['status'], string> = { active: 'Activ', paused: 'În pauză', done: 'Finalizat', archived: 'Arhivat', abandoned: 'Abandonat' };
export const projectStatusLabel = (s: Project['status']) => STATUS_LABEL[s];

export async function setProjectStatus(store: Store, p: Project, status: Project['status'], actor: Actor = 'user') {
  const changes: Partial<Project> = { status, archivedAt: status === 'archived' ? store.tick() : null };
  return updateProject(store, p, changes, actor, `${STATUS_LABEL[status]}: ${p.title}`);
}

/** Șterge proiectul și etapele lui. Sarcinile rămân (fără legătură), legăturile cu obiective dispar. */
export function deleteProject(store: Store, p: Project, actor: Actor = 'user') {
  const ops: Op[] = [{ type: 'delete', collection: 'projects', id: p.id, expectedVersion: p.version }];
  for (const m of store.all('milestones').filter((x) => x.projectId === p.id)) ops.push({ type: 'delete', collection: 'milestones', id: m.id });
  for (const t of store.all('tasks').filter((x) => x.projectId === p.id)) ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { projectId: null, milestoneId: null } });
  for (const l of store.all('goalLinks').filter((x) => x.targetType === 'project' && x.targetId === p.id)) ops.push({ type: 'delete', collection: 'goalLinks', id: l.id });
  return store.commit({ actor, kind: 'project.delete', description: `Proiect șters: ${p.title}`, ops });
}

/* Etape */

export interface MilestoneDraft {
  title: string;
  dueDate?: LocalDate | null;
  weight?: number;
  dependsOn?: ID[];
}

export function validateMilestone(d: MilestoneDraft): string | null {
  if (!d.title.trim()) return 'Scrie un nume pentru etapă.';
  if (d.dueDate && !DATE_RE.test(d.dueDate)) return 'Data etapei nu e validă.';
  if (d.weight !== undefined && (!Number.isFinite(d.weight) || d.weight < 0 || d.weight > 100)) return 'Ponderea trebuie să fie între 0 și 100.';
  return null;
}

export async function addMilestone(store: Store, p: Project, d: MilestoneDraft, actor: Actor = 'user') {
  const err = validateMilestone(d);
  if (err) throw new Error(err);
  const order = projectMilestones(store.all('milestones'), p.id).length;
  const m: Milestone = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'), projectId: p.id, title: d.title.trim(),
    dueDate: d.dueDate ?? null, weight: d.weight ?? 1, dependsOn: d.dependsOn ?? [], done: false, order,
  };
  await store.commit({ actor, kind: 'milestone.create', description: `Etapă nouă: ${m.title}`, ops: [{ type: 'put', collection: 'milestones', record: m }] });
  return m;
}

export async function updateMilestone(store: Store, m: Milestone, changes: Partial<Milestone>, actor: Actor = 'user') {
  if (changes.title !== undefined || changes.dueDate !== undefined || changes.weight !== undefined) {
    const err = validateMilestone({ title: changes.title ?? m.title, dueDate: changes.dueDate !== undefined ? changes.dueDate : m.dueDate, weight: changes.weight ?? m.weight });
    if (err) throw new Error(err);
  }
  if (changes.dependsOn) {
    const edges = new Map(store.all('milestones').filter((x) => x.projectId === m.projectId && !x.deletedAt).map((x) => [x.id, x.id === m.id ? [] : x.dependsOn]));
    for (const d of changes.dependsOn) if (d === m.id || wouldCycle(edges, m.id, d)) throw new Error('Dependența ar crea un cerc: o etapă nu poate depinde, indirect, de ea însăși.');
  }
  return store.commit({ actor, kind: 'milestone.update', description: `Etapă modificată: ${changes.title ?? m.title}`, ops: [{ type: 'patch', collection: 'milestones', id: m.id, changes, expectedVersion: m.version }] });
}

export function moveMilestone(store: Store, m: Milestone, dir: -1 | 1) {
  const ms = projectMilestones(store.all('milestones'), m.projectId);
  const i = ms.findIndex((x) => x.id === m.id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ms.length) return null;
  const reordered = [...ms];
  [reordered[i], reordered[j]] = [reordered[j], reordered[i]];
  const ops: Op[] = reordered.map((x, k) => ({ type: 'patch', collection: 'milestones', id: x.id, changes: { order: k } }) as Op);
  return store.commit({ actor: 'user', kind: 'milestone.reorder', description: `Etapă mutată: ${m.title}`, ops });
}

export function deleteMilestone(store: Store, m: Milestone, actor: Actor = 'user') {
  const ops: Op[] = [{ type: 'delete', collection: 'milestones', id: m.id, expectedVersion: m.version }];
  for (const t of store.all('tasks').filter((x) => x.milestoneId === m.id)) ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { milestoneId: null } });
  for (const o of store.all('milestones').filter((x) => x.dependsOn.includes(m.id))) ops.push({ type: 'patch', collection: 'milestones', id: o.id, changes: { dependsOn: o.dependsOn.filter((d) => d !== m.id) } });
  return store.commit({ actor, kind: 'milestone.delete', description: `Etapă ștearsă: ${m.title}`, ops });
}

/* Sarcini de proiect */

export interface ProjectTaskDraft {
  title: string;
  milestoneId?: ID | null;
  estimatedMinutes?: number | null;
  dependsOn?: ID[];
  isPriority?: boolean;
}

function projectTaskRecord(store: Store, p: Project, d: ProjectTaskDraft, actor: Actor): Task {
  return {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    kind: 'task', title: d.title.trim(), categoryId: p.categoryId, status: 'unscheduled',
    isPriority: !!d.isPriority, priority: d.isPriority ? 'high' : 'none', fixed: false,
    start: null, end: null, allDay: false, allDayDate: null,
    estimatedMinutes: d.estimatedMinutes ?? null, projectId: p.id, milestoneId: d.milestoneId ?? null,
    dependsOn: d.dependsOn ?? [], postponeCount: 0,
  } as Task;
}

/** Sarcină nedatată în proiect; o programezi apoi din detaliile ei (apare în Planner când are zi/oră). */
export async function addProjectTask(store: Store, p: Project, d: ProjectTaskDraft, actor: Actor = 'user') {
  if (!d.title.trim()) throw new Error('Scrie un titlu.');
  if (d.estimatedMinutes != null && (d.estimatedMinutes < 5 || d.estimatedMinutes > 24 * 60)) throw new Error('Estimarea trebuie să fie între 5 minute și 24 de ore.');
  const t = projectTaskRecord(store, p, d, actor);
  await store.commit({ actor, kind: 'task.create', description: `Sarcină în ${p.title}: ${t.title}`, ops: [{ type: 'put', collection: 'tasks', record: t }] });
  return t;
}

export async function setTaskDependencies(store: Store, t: Task, dependsOn: ID[], actor: Actor = 'user') {
  const edges = new Map(store.all('tasks').filter((x) => !x.deletedAt).map((x) => [x.id, x.id === t.id ? [] : (x.dependsOn ?? [])]));
  for (const d of dependsOn) if (d === t.id || wouldCycle(edges, t.id, d)) throw new Error('Dependența ar crea un cerc.');
  return store.commit({ actor, kind: 'task.depends', description: `Dependențe: ${t.title}`, ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { dependsOn }, expectedVersion: t.version }] });
}

/* Plan complet (folosit de Milo): proiect + etape + sarcini într-un singur commit atomic. */

export interface ProjectPlan extends ProjectDraft {
  milestones: { title: string; dueDate?: LocalDate | null; weight?: number; dependsOnPrevious?: boolean; tasks: { title: string; estimatedMinutes?: number | null; sequential?: boolean }[] }[];
}

export async function createProjectPlan(store: Store, plan: ProjectPlan, actor: Actor = 'milo') {
  const err = validateProject(plan);
  if (err) throw new Error(err);
  if (plan.milestones.length > 20) throw new Error('Prea multe etape (max. 20).');
  const p = projectRecord(store, plan, actor);
  const ops: Op[] = [{ type: 'put', collection: 'projects', record: p }];
  let prevMs: ID | null = null;
  let count = 0;
  plan.milestones.forEach((md, i) => {
    const e = validateMilestone(md);
    if (e) throw new Error(e);
    const m: Milestone = {
      ...store.base(actor === 'milo' ? 'milo' : 'manual'), id: newId(), projectId: p.id, title: md.title.trim(),
      dueDate: md.dueDate ?? null, weight: md.weight ?? 1, dependsOn: md.dependsOnPrevious && prevMs ? [prevMs] : [], done: false, order: i,
    };
    ops.push({ type: 'put', collection: 'milestones', record: m });
    let prevTask: ID | null = null;
    for (const td of md.tasks) {
      if (++count > 100) throw new Error('Prea multe sarcini (max. 100).');
      const t = { ...projectTaskRecord(store, p, { title: td.title, milestoneId: m.id, estimatedMinutes: td.estimatedMinutes ?? null }, actor), id: newId() };
      if (td.sequential && prevTask) t.dependsOn = [prevTask];
      if (!t.title) throw new Error('O sarcină nu are titlu.');
      ops.push({ type: 'put', collection: 'tasks', record: t });
      prevTask = t.id;
    }
    prevMs = m.id;
  });
  await store.commit({ actor, kind: 'project.plan', description: `Proiect planificat: ${p.title} (${plan.milestones.length} etape, ${count} sarcini)`, ops });
  return p;
}

/* Resurse și buget */

export async function addResource(store: Store, p: Project, r: { kind: 'link' | 'note'; title: string; url?: string; text?: string }) {
  if (!r.title.trim() && !r.url?.trim() && !r.text?.trim()) throw new Error('Resursa e goală.');
  if (r.kind === 'link' && r.url && !/^https?:\/\//i.test(r.url.trim())) throw new Error('Linkul trebuie să înceapă cu http:// sau https://');
  const item = { id: newId(), kind: r.kind, title: r.title.trim() || r.url?.trim() || 'Notiță', url: r.url?.trim() || null, text: r.text?.trim() || null, createdAt: store.tick() };
  return updateProject(store, p, { resources: [...(p.resources ?? []), item] }, 'user', `Resursă adăugată: ${item.title}`);
}

export async function removeResource(store: Store, p: Project, id: ID) {
  return updateProject(store, p, { resources: (p.resources ?? []).filter((r) => r.id !== id) }, 'user', 'Resursă ștearsă');
}

export async function addExpense(store: Store, p: Project, e: { title: string; amountMinor: number; date: LocalDate; kind: 'spent' | 'reserved' }) {
  if (!e.title.trim()) throw new Error('Scrie pe ce s-a cheltuit.');
  if (!Number.isFinite(e.amountMinor) || e.amountMinor <= 0) throw new Error('Suma trebuie să fie pozitivă.');
  const item = { id: newId(), ...e, title: e.title.trim() };
  return updateProject(store, p, { expenses: [...(p.expenses ?? []), item] }, 'user', `Cheltuială în ${p.title}: ${item.title}`);
}

export async function removeExpense(store: Store, p: Project, id: ID) {
  return updateProject(store, p, { expenses: (p.expenses ?? []).filter((x) => x.id !== id) }, 'user', 'Cheltuială ștearsă');
}

export function budgetSummary(p: Project) {
  const spent = (p.expenses ?? []).filter((e) => e.kind === 'spent').reduce((s, e) => s + e.amountMinor, 0);
  const reserved = (p.expenses ?? []).filter((e) => e.kind === 'reserved').reduce((s, e) => s + e.amountMinor, 0);
  const budget = p.budgetMinor ?? null;
  return { spent, reserved, budget, left: budget !== null ? budget - spent - reserved : null };
}
