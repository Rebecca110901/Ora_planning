/**
 * Proiecte: un planner personal pentru lucrurile mai mari.
 * Progres = sarcini finalizate ÷ total sarcini. Nimic calculat nu se stochează, deci finalizarea
 * unei sarcini din Today sau mutarea ei din Planner se vede imediat în proiect (e aceeași înregistrare).
 * Grupurile de sarcini sunt fostele „etape” (colecția `milestones`), cu aceleași id-uri și legături.
 */
import { newId } from '@/data/ids';
import type { Actor, Op, Store } from '@/data/store';
import { draftToFields, patchTask } from './tasks';
import { addDays, toLocalDate, toLocalTime } from './time';
import type { Attachment, ChecklistItem, ID, LocalDate, LocalTime, Milestone, Priority, Project, ProjectExpense, ProjectFile, Task } from './types';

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

/** Doar sarcinile se numără: evenimentele nu se bifează, iar subtaskurile țin de sarcina lor. */
export const countable = (t: Task) => t.kind === 'task';

/* ---------- Progres ---------- */

export interface GroupProgress {
  milestoneId: ID | null;
  title: string;
  /** null = grupul nu are încă sarcini */
  fraction: number | null;
  tasksDone: number;
  tasksTotal: number;
}

export interface ProjectProgress {
  /** pentru obiective și Insights: 1 când proiectul e marcat finalizat */
  fraction: number | null;
  stages: GroupProgress[];
  /** doar pentru estimarea timpului rămas; nu intră în progres */
  effortDone: number;
  effortTotal: number;
  tasksDone: number;
  tasksTotal: number;
}

function sumEffort(list: Task[]) {
  return list.reduce((s, t) => s + taskEffort(t), 0);
}

export function milestoneComplete(m: Milestone, tasks: Task[]) {
  if (m.done) return true;
  const own = tasks.filter((t) => t.milestoneId === m.id && countable(t) && !t.deletedAt && t.status !== 'cancelled' && t.status !== 'skipped');
  return own.length > 0 && own.every(isDone);
}

/** Fiecare sarcină contează la fel; subtaskurile nu se numără separat. */
export function computeProgress(project: Project, milestones: Milestone[], tasks: Task[]): ProjectProgress {
  const ms = projectMilestones(milestones, project.id);
  const tks = projectTasks(tasks, project.id).filter(countable);
  const group = (id: ID | null, title: string, own: Task[]): GroupProgress => {
    const d = own.filter(isDone).length;
    return { milestoneId: id, title, fraction: own.length ? d / own.length : null, tasksDone: d, tasksTotal: own.length };
  };
  const ids = new Set(ms.map((m) => m.id));
  const stages = ms.map((m) => group(m.id, m.title, tks.filter((t) => t.milestoneId === m.id)));
  const loose = tks.filter((t) => !t.milestoneId || !ids.has(t.milestoneId));
  if (ms.length && loose.length) stages.push(group(null, 'Fără grup', loose));
  const done = tks.filter(isDone);
  return {
    fraction: project.status === 'done' ? 1 : tks.length ? done.length / tks.length : null,
    stages, effortDone: sumEffort(done), effortTotal: sumEffort(tks), tasksDone: done.length, tasksTotal: tks.length,
  };
}

/* ---------- Ordine ---------- */

/** Ordinea aleasă de utilizatoare, apoi data adăugării. */
export function byProjectOrder(a: Task, b: Task) {
  const oa = a.projectOrder ?? Infinity;
  const ob = b.projectOrder ?? Infinity;
  return oa === ob ? a.createdAt.localeCompare(b.createdAt) : oa - ob;
}

export interface TaskSection { group: Milestone | null; tasks: Task[] }

/** Sarcinile proiectului pe secțiuni: întâi cele fără grup, apoi grupurile, în ordinea lor. */
export function projectSections(projectId: ID, milestones: Milestone[], tasks: Task[]): TaskSection[] {
  const ms = projectMilestones(milestones, projectId);
  const ids = new Set(ms.map((m) => m.id));
  const tks = projectTasks(tasks, projectId).sort(byProjectOrder);
  return [
    { group: null, tasks: tks.filter((t) => !t.milestoneId || !ids.has(t.milestoneId)) },
    ...ms.map((m) => ({ group: m, tasks: tks.filter((t) => t.milestoneId === m.id) })),
  ];
}

/** Ziua în care e planificată sarcina (null = rămâne doar în proiect). */
export function plannedDate(t: Task, tz: string): LocalDate | null {
  return t.start ? toLocalDate(t.start, tz) : (t.allDayDate ?? null);
}

/** Id-urile proiectelor care nu cer atenție (pauză, finalizate, arhivate): fără „restant” și fără notificări. */
export function quietProjectIds(projects: Project[]): Set<ID> {
  return new Set(projects.filter((p) => !p.deletedAt && p.status !== 'active').map((p) => p.id));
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
    if (b.kind === 'milestone' && !deps.length) return `Grupul „${b.title}” nu e încă finalizat.`;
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

/**
 * Sarcinile deschise, în ordinea relevanței:
 *  1. în lucru, planificate pentru azi sau mai devreme, ori cu termen în cel mult 2 zile;
 *  2. restul, cu prioritatea mare întâi, apoi în ordinea din proiect;
 *  3. cele deja planificate peste mai mult de o săptămână.
 * Cele care așteaptă alte sarcini apar doar dacă nu există altceva.
 */
export function nextSteps(project: Project, milestones: Milestone[], tasks: Task[], when?: { today: LocalDate; tz: string }): Task[] {
  const open = projectSections(project.id, milestones, tasks).flatMap((x) => x.tasks).filter((t) => countable(t) && !isDone(t));
  const free = open.filter((t) => !blockersFor(t, tasks, milestones).length);
  const list = free.length ? free : open;
  const key = (t: Task, i: number) => {
    const plan = when ? plannedDate(t, when.tz) : null;
    const due = when && t.deadline ? toLocalDate(t.deadline, when.tz) : null;
    const urgent = when && (t.status === 'in_progress' || (plan && plan <= when.today) || (due && due <= addDays(when.today, 2)));
    const later = when && plan && plan > addDays(when.today, 7);
    return { rank: urgent ? 0 : later ? 2 : 1, date: urgent ? [plan, due].filter(Boolean).sort()[0] ?? '' : later ? plan! : '', prio: t.priority === 'high' || t.isPriority ? 0 : 1, i };
  };
  return list.map((t, i) => ({ t, k: key(t, i) }))
    .sort((a, b) => a.k.rank - b.k.rank || a.k.date.localeCompare(b.k.date) || a.k.prio - b.k.prio || a.k.i - b.k.i)
    .map((x) => x.t);
}

export function nextStep(project: Project, milestones: Milestone[], tasks: Task[], when?: { today: LocalDate; tz: string }): Task | null {
  return nextSteps(project, milestones, tasks, when)[0] ?? null;
}

/** „Next actions”: câte un pas din fiecare proiect activ, apoi al doilea pas, până la `limit`. */
export function nextActions(projects: Project[], milestones: Milestone[], tasks: Task[], when: { today: LocalDate; tz: string }, limit = 3): { project: Project; task: Task }[] {
  const lists = sortActive(projects).map((project) => ({ project, steps: nextSteps(project, milestones, tasks, when) }));
  const out: { project: Project; task: Task }[] = [];
  for (let round = 0; out.length < limit && lists.some((l) => l.steps.length > round); round++) {
    for (const l of lists) if (l.steps[round] && out.length < limit) out.push({ project: l.project, task: l.steps[round] });
  }
  return out;
}

/** Proiectele active, cu termenul cel mai apropiat primul. */
export function sortActive(projects: Project[]) {
  return projects.filter((p) => !p.deletedAt && p.status === 'active')
    .sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || a.createdAt.localeCompare(b.createdAt));
}

/* ---------- Sănătate ---------- */

export type HealthStatus = 'done' | 'paused' | 'no_data' | 'no_deadline' | 'on_track' | 'behind' | 'impossible' | 'overdue';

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
  if (lateMs.length) risks.push(`Grupul „${lateMs[0].title}” a depășit data${lateMs.length > 1 ? ` (și încă ${lateMs.length - 1})` : ''}.`);
  if (project.status === 'active' && tks.length && !nextStep(project, milestones, tasks) && prog.fraction !== null && prog.fraction < 1) {
    risks.push('Nu există un următor pas posibil acum.');
  }

  const result = (status: HealthStatus, label: string, extra: Partial<ProjectHealth> = {}): ProjectHealth => ({
    status, label, actual: prog.fraction, planned: null, remainingMinutes: remaining, daysLeft: null,
    capacityMinutes: null, minutesPerDay: null, risks, assumptions, ...extra,
  });

  if (project.status === 'done') return result('done', 'Finalizat.');
  // Pauza nu produce avertismente; termenele rămân salvate pentru reluare.
  if (project.status !== 'active') return result('paused', `${STATUS_LABEL[project.status]}.`, { risks: [] });
  if (prog.fraction === null) return result('no_data', 'Nu are încă sarcini.');
  if (!project.deadline) return result('no_deadline', 'Fără termen — progresul nu se poate compara cu un plan.');

  const daysLeft = daysBetween(today, project.deadline);
  if (daysLeft < 0) {
    risks.unshift(`Termenul (${project.deadline}) a trecut.`);
    return result('overdue', 'Termenul a trecut.', { daysLeft });
  }

  // Progres planificat: din datele grupurilor, dacă există; altfel liniar între început și termen.
  const ms = projectMilestones(milestones, project.id);
  let planned: number;
  const dueTotal = prog.stages.filter((g) => ms.find((m) => m.id === g.milestoneId)?.dueDate).reduce((n, g) => n + g.tasksTotal, 0);
  if (dueTotal) {
    planned = prog.stages.filter((g) => { const d = ms.find((m) => m.id === g.milestoneId)?.dueDate; return d && d <= today; }).reduce((n, g) => n + g.tasksTotal, 0) / prog.tasksTotal;
    assumptions.push('Planul vine din datele grupurilor: un grup cu data trecută ar trebui să fie gata.');
  } else {
    const start = project.startDate ?? toLocalDate(project.createdAt, tz);
    const span = Math.max(1, daysBetween(start, project.deadline));
    planned = Math.min(1, Math.max(0, daysBetween(start, today) / span));
    assumptions.push('Grupurile nu au date, așa că planul presupune un ritm constant de la început până la termen.');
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

/**
 * Șterge proiectul, grupurile și fișierele lui, într-o singură acțiune care se poate anula.
 * Sarcinile finalizate rămân în istoric. Pentru cele deschise:
 *  - `keep`: rămân toate, fără proiect;
 *  - `planned`: rămân cele cu zi planificată, cele nedatate se șterg (altfel nu s-ar mai vedea nicăieri);
 *  - `none`: se șterg și cele planificate.
 */
export function deleteProject(store: Store, p: Project, actor: Actor = 'user', openTasks: 'keep' | 'planned' | 'none' = 'keep') {
  const ops: Op[] = [{ type: 'delete', collection: 'projects', id: p.id, expectedVersion: p.version }];
  for (const m of store.all('milestones').filter((x) => x.projectId === p.id)) ops.push({ type: 'delete', collection: 'milestones', id: m.id });
  for (const f of store.all('projectFiles').filter((x) => x.projectId === p.id)) ops.push({ type: 'delete', collection: 'projectFiles', id: f.id });
  for (const t of store.all('tasks').filter((x) => x.projectId === p.id)) {
    const drop = !isDone(t) && !t.recurrenceId && (openTasks === 'none' || (openTasks === 'planned' && !t.start && !t.allDayDate));
    ops.push(drop ? { type: 'delete', collection: 'tasks', id: t.id } : { type: 'patch', collection: 'tasks', id: t.id, changes: { projectId: null, milestoneId: null } });
  }
  for (const l of store.all('goalLinks').filter((x) => x.targetType === 'project' && x.targetId === p.id)) ops.push({ type: 'delete', collection: 'goalLinks', id: l.id });
  return store.commit({ actor, kind: 'project.delete', description: `Proiect șters: ${p.title}`, ops });
}

/* Grupuri de sarcini */

export interface MilestoneDraft {
  title: string;
  dueDate?: LocalDate | null;
  weight?: number;
  dependsOn?: ID[];
}

export function validateMilestone(d: MilestoneDraft): string | null {
  if (!d.title.trim()) return 'Scrie un nume pentru grup.';
  if (d.dueDate && !DATE_RE.test(d.dueDate)) return 'Data grupului nu e validă.';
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
  await store.commit({ actor, kind: 'milestone.create', description: `Grup nou: ${m.title}`, ops: [{ type: 'put', collection: 'milestones', record: m }] });
  return m;
}

export async function updateMilestone(store: Store, m: Milestone, changes: Partial<Milestone>, actor: Actor = 'user') {
  if (changes.title !== undefined || changes.dueDate !== undefined || changes.weight !== undefined) {
    const err = validateMilestone({ title: changes.title ?? m.title, dueDate: changes.dueDate !== undefined ? changes.dueDate : m.dueDate, weight: changes.weight ?? m.weight });
    if (err) throw new Error(err);
  }
  if (changes.dependsOn) {
    const edges = new Map(store.all('milestones').filter((x) => x.projectId === m.projectId && !x.deletedAt).map((x) => [x.id, x.id === m.id ? [] : x.dependsOn]));
    for (const d of changes.dependsOn) if (d === m.id || wouldCycle(edges, m.id, d)) throw new Error('Dependența ar crea un cerc: un grup nu poate depinde, indirect, de el însuși.');
  }
  return store.commit({ actor, kind: 'milestone.update', description: `Grup modificat: ${changes.title ?? m.title}`, ops: [{ type: 'patch', collection: 'milestones', id: m.id, changes, expectedVersion: m.version }] });
}

export function moveMilestone(store: Store, m: Milestone, dir: -1 | 1) {
  const ms = projectMilestones(store.all('milestones'), m.projectId);
  const i = ms.findIndex((x) => x.id === m.id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ms.length) return null;
  const reordered = [...ms];
  [reordered[i], reordered[j]] = [reordered[j], reordered[i]];
  const ops: Op[] = reordered.map((x, k) => ({ type: 'patch', collection: 'milestones', id: x.id, changes: { order: k } }) as Op);
  return store.commit({ actor: 'user', kind: 'milestone.reorder', description: `Grup mutat: ${m.title}`, ops });
}

export function deleteMilestone(store: Store, m: Milestone, actor: Actor = 'user') {
  const ops: Op[] = [{ type: 'delete', collection: 'milestones', id: m.id, expectedVersion: m.version }];
  for (const t of store.all('tasks').filter((x) => x.milestoneId === m.id)) ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { milestoneId: null } });
  for (const o of store.all('milestones').filter((x) => x.dependsOn.includes(m.id))) ops.push({ type: 'patch', collection: 'milestones', id: o.id, changes: { dependsOn: o.dependsOn.filter((d) => d !== m.id) } });
  return store.commit({ actor, kind: 'milestone.delete', description: `Grup șters: ${m.title}`, ops });
}

/* Sarcini de proiect */

export interface ProjectTaskDraft {
  title: string;
  milestoneId?: ID | null;
  estimatedMinutes?: number | null;
  dependsOn?: ID[];
  isPriority?: boolean;
}

export function projectTaskRecord(store: Store, p: Project, d: ProjectTaskDraft, actor: Actor): Task {
  return {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    kind: 'task', title: d.title.trim(), categoryId: p.categoryId, status: 'unscheduled',
    isPriority: !!d.isPriority, priority: d.isPriority ? 'high' : 'none', fixed: false,
    start: null, end: null, allDay: false, allDayDate: null,
    estimatedMinutes: d.estimatedMinutes ?? null, projectId: p.id, milestoneId: d.milestoneId ?? null,
    dependsOn: d.dependsOn ?? [], postponeCount: 0,
  } as Task;
}

/** Sarcină nedatată: rămâne doar în proiect până când îi dai o zi. */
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

export interface ProjectTaskEdit {
  title: string;
  description?: string;
  milestoneId: ID | null;
  /** null = fără zi: rămâne doar în proiect */
  date: LocalDate | null;
  time: LocalTime | null;
  minutes: number | null;
  /** separat de ziua planificată */
  deadline: LocalDate | null;
  priority: Priority;
  checklist: ChecklistItem[];
  dependsOn: ID[];
}

const minutesOf = (t: Task) => (t.start && t.end ? Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000) : t.estimatedMinutes ?? null);

export function taskToEdit(t: Task, tz: string): ProjectTaskEdit {
  return {
    title: t.title, description: t.description ?? '', milestoneId: t.milestoneId ?? null, date: plannedDate(t, tz), time: t.start ? toLocalTime(t.start, tz) : null,
    minutes: minutesOf(t), deadline: t.deadline ? toLocalDate(t.deadline, tz) : null,
    priority: t.priority !== 'none' ? t.priority : t.isPriority ? 'high' : 'none', checklist: t.checklist ?? [], dependsOn: t.dependsOn ?? [],
  };
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Câmpurile de planificare ale aceleiași sarcini (fără copii): zi, oră, durată; fără zi = iese din Planner. */
export function planFields(t: Pick<Task, 'status' | 'kind'>, d: { date: LocalDate | null; time: LocalTime | null; minutes: number | null }, tz: string): Partial<Task> {
  if (d.date && !DATE_RE.test(d.date)) throw new Error('Ziua nu e validă.');
  if (d.time && !d.date) throw new Error('Alege întâi ziua, apoi ora.');
  if (d.time && !TIME_RE.test(d.time)) throw new Error('Ora nu e validă.');
  if (d.minutes != null && (d.minutes < 5 || d.minutes > 24 * 60)) throw new Error('Durata trebuie să fie între 5 minute și 24 de ore.');
  const keep = t.status === 'done' || t.status === 'in_progress';
  if (!d.date) return { start: null, end: null, allDay: false, allDayDate: null, estimatedMinutes: d.minutes, ...(keep ? {} : { status: 'unscheduled' }) };
  const f = draftToFields({ kind: 'task', title: '-', isPriority: false, fixed: false, date: d.date, startTime: d.time, durationMinutes: d.time ? d.minutes ?? 60 : d.minutes }, tz);
  return { start: f.start, end: f.end, allDay: f.allDay, allDayDate: f.allDayDate, estimatedMinutes: f.estimatedMinutes, ...(keep ? {} : { status: d.time ? 'planned' : 'unscheduled' }) };
}

/** Planificare rapidă sau scoaterea din Planner (`date: null`). Termenul-limită nu se schimbă. */
export function planTask(store: Store, t: Task, d: { date: LocalDate | null; time?: LocalTime | null }, tz: string, actor: Actor = 'user') {
  const changes = planFields(t, { date: d.date, time: d.time ?? null, minutes: minutesOf(t) }, tz);
  return patchTask(store, t, changes, 'task.move', d.date ? `Planificat: ${t.title}` : `Scos din Planner: ${t.title}`, actor);
}

export function saveProjectTask(store: Store, t: Task, d: ProjectTaskEdit, tz: string, actor: Actor = 'user') {
  const title = d.title.trim();
  if (!title) throw new Error('Scrie un titlu.');
  if (title.length > 200) throw new Error('Titlul e prea lung (max. 200 caractere).');
  if (d.deadline && !DATE_RE.test(d.deadline)) throw new Error('Termenul nu e valid.');
  const was = taskToEdit(t, tz);
  const plan = was.date !== d.date || was.time !== d.time || was.minutes !== d.minutes ? planFields(t, d, tz) : {};
  const high = d.priority === 'high';
  const changes: Partial<Task> = {
    title, description: d.description?.trim() || undefined, milestoneId: d.milestoneId, priority: d.priority, isPriority: high,
    ...(d.deadline !== was.deadline ? { deadline: d.deadline ? draftToFields({ kind: 'task', title, isPriority: high, fixed: false, date: d.deadline, deadline: d.deadline }, tz).deadline : null } : {}),
    checklist: d.checklist.filter((c) => c.text.trim()).map((c) => ({ ...c, text: c.text.trim() })),
    dependsOn: d.dependsOn,
    // mutată în alt grup → la finalul lui
    ...(d.milestoneId !== (t.milestoneId ?? null) ? { projectOrder: null } : {}),
    ...plan,
  };
  return patchTask(store, t, changes, 'task.update', `Modificat: ${title}`, actor);
}

/** Bifează un subtask. Sarcina rămâne deschisă: o închizi tu. */
export function toggleSubtask(store: Store, t: Task, id: ID) {
  return patchTask(store, t, { checklist: (t.checklist ?? []).map((c) => (c.id === id ? { ...c, done: !c.done } : c)) }, 'task.subtask', `Subtask: ${t.title}`);
}

/** Mută sarcina cu un loc; la marginea grupului trece în grupul vecin. */
export function shiftTask(store: Store, t: Task, dir: -1 | 1) {
  const sections = projectSections(t.projectId!, store.all('milestones'), store.all('tasks')).map((x) => ({ id: x.group?.id ?? null, open: x.tasks.filter((k) => !isDone(k)) }));
  const si = sections.findIndex((x) => x.open.some((k) => k.id === t.id));
  if (si < 0) return null;
  const from = sections[si];
  const i = from.open.findIndex((k) => k.id === t.id);
  const ops: Op[] = [];
  const renumber = (list: Task[], group: ID | null) => list.forEach((k, n) => {
    const changes: Partial<Task> = { ...(k.projectOrder !== n ? { projectOrder: n } : {}), ...(k.id === t.id && (k.milestoneId ?? null) !== group ? { milestoneId: group } : {}) };
    if (Object.keys(changes).length) ops.push({ type: 'patch', collection: 'tasks', id: k.id, changes: changes as Record<string, unknown> });
  });
  if (i + dir >= 0 && i + dir < from.open.length) {
    const list = [...from.open];
    [list[i], list[i + dir]] = [list[i + dir], list[i]];
    renumber(list, from.id);
  } else {
    const to = sections[si + dir];
    if (!to) return null;
    renumber(dir === 1 ? [t, ...to.open] : [...to.open, t], to.id);
  }
  return ops.length ? store.commit({ actor: 'user', kind: 'task.reorder', description: `Mutat în listă: ${t.title}`, ops }) : null;
}

/* Plan complet (folosit de Milo): proiect + etape + sarcini într-un singur commit atomic. */

export interface ProjectPlan extends ProjectDraft {
  milestones: { title: string; dueDate?: LocalDate | null; weight?: number; dependsOnPrevious?: boolean; tasks: { title: string; estimatedMinutes?: number | null; sequential?: boolean }[] }[];
}

export async function createProjectPlan(store: Store, plan: ProjectPlan, actor: Actor = 'milo') {
  const err = validateProject(plan);
  if (err) throw new Error(err);
  if (plan.milestones.length > 20) throw new Error('Prea multe grupuri (max. 20).');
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
  await store.commit({ actor, kind: 'project.plan', description: `Proiect planificat: ${p.title} (${plan.milestones.length} grupuri, ${count} sarcini)`, ops });
  return p;
}

/* Notițe și linkuri */

export const isWebUrl = (u: string) => /^https?:\/\/[^\s]+$/i.test(u.trim());
function checkUrl(u?: string | null) {
  if (!u?.trim() || !isWebUrl(u)) throw new Error('Linkul trebuie să înceapă cu http:// sau https://');
}
const firstLine = (t?: string | null) => (t ?? '').trim().split('\n')[0].slice(0, 80) || 'Notiță';

export async function addResource(store: Store, p: Project, r: { kind: 'link' | 'note'; title: string; url?: string; text?: string }) {
  if (!r.title.trim() && !r.url?.trim() && !r.text?.trim()) throw new Error('Scrie ceva întâi.');
  if (r.kind === 'link') checkUrl(r.url);
  const item = { id: newId(), kind: r.kind, title: r.title.trim() || r.url?.trim() || firstLine(r.text), url: r.url?.trim() || null, text: r.text?.trim() || null, createdAt: store.tick() };
  return updateProject(store, p, { resources: [...(p.resources ?? []), item] }, 'user', `Adăugat: ${item.title}`);
}

export async function removeResource(store: Store, p: Project, id: ID) {
  return updateProject(store, p, { resources: (p.resources ?? []).filter((r) => r.id !== id) }, 'user', 'Notiță sau link șters');
}

export async function updateResource(store: Store, p: Project, id: ID, r: { title: string; url?: string; text?: string }) {
  const cur = (p.resources ?? []).find((x) => x.id === id);
  if (!cur) throw new Error('Nu mai există.');
  if (!r.title.trim() && !r.url?.trim() && !r.text?.trim()) throw new Error('Scrie ceva întâi.');
  if (cur.kind === 'link') checkUrl(r.url);
  const next = { ...cur, title: r.title.trim() || r.url?.trim() || firstLine(r.text), url: cur.kind === 'link' ? r.url?.trim() || null : cur.url, text: r.text?.trim() || null };
  return updateProject(store, p, { resources: (p.resources ?? []).map((x) => (x.id === id ? next : x)) }, 'user', `Modificat: ${next.title}`);
}

/* Fotografii și documente */

export const MAX_FILE_BYTES = 6 * 1024 * 1024;

export async function addProjectFile(store: Store, p: Project, a: Omit<Attachment, 'id' | 'createdAt'>) {
  if (a.size > MAX_FILE_BYTES) throw new Error('Fișierul e prea mare (max. 6 MB).');
  if (!/^data:/.test(a.dataUrl)) throw new Error('Fișier invalid.');
  const record: ProjectFile = { ...store.base('manual'), ...a, projectId: p.id };
  return store.commit({ actor: 'user', kind: 'project.file', description: `Atașat: ${a.name}`, ops: [{ type: 'put', collection: 'projectFiles', record }] });
}

export function removeProjectFile(store: Store, f: ProjectFile) {
  return store.commit({ actor: 'user', kind: 'project.file', description: `Șters: ${f.name}`, ops: [{ type: 'delete', collection: 'projectFiles', id: f.id }] });
}

/* Buget: o cheltuială are o estimare și oricâte plăți (avans, rest), deci nimic nu se numără de două ori. */

export interface ExpenseView {
  id: ID;
  title: string;
  category: string | null;
  estimateMinor: number | null;
  payments: { id: ID; amountMinor: number; date: LocalDate }[];
  paidMinor: number;
  /** estimarea sau, dacă ai plătit mai mult, cât ai plătit */
  costMinor: number;
  remainingMinor: number;
  dueDate: LocalDate | null;
  notes: string | null;
}

/** Citește și înregistrările vechi: „cheltuit” = plătit integral, „rezervat” = estimat, încă neplătit. */
export function expenseView(e: ProjectExpense): ExpenseView {
  const payments = e.payments ?? (e.kind === 'spent' ? [{ id: `${e.id}-p`, amountMinor: e.amountMinor, date: e.date }] : []);
  const estimateMinor = e.estimateMinor !== undefined ? e.estimateMinor : e.amountMinor;
  const paidMinor = payments.reduce((n, x) => n + x.amountMinor, 0);
  return {
    id: e.id, title: e.title, category: e.category?.trim() || null, estimateMinor, payments, paidMinor,
    costMinor: Math.max(estimateMinor ?? 0, paidMinor), remainingMinor: Math.max(0, (estimateMinor ?? 0) - paidMinor), dueDate: e.dueDate ?? null, notes: e.notes ?? null,
  };
}

export interface ExpenseDraft {
  title: string;
  estimateMinor: number | null;
  payments: { id?: ID; amountMinor: number; date: LocalDate }[];
  category?: string | null;
  dueDate?: LocalDate | null;
  notes?: string | null;
}

export function expenseRecord(d: ExpenseDraft, today: LocalDate, prev?: ProjectExpense): ProjectExpense {
  const title = d.title.trim();
  if (!title) throw new Error('Scrie ce cheltuială este.');
  const okSum = (n: number) => Number.isFinite(n) && n >= 0 && n < 1e12;
  if (d.estimateMinor != null && !okSum(d.estimateMinor)) throw new Error('Suma estimată nu e validă.');
  for (const x of d.payments) {
    if (!okSum(x.amountMinor) || x.amountMinor === 0) throw new Error('Suma plătită trebuie să fie mai mare decât zero.');
    if (!DATE_RE.test(x.date)) throw new Error('Data plății nu e validă.');
  }
  if (d.dueDate && !DATE_RE.test(d.dueDate)) throw new Error('Termenul de plată nu e valid.');
  const payments = d.payments.map((x) => ({ id: x.id ?? newId(), amountMinor: Math.round(x.amountMinor), date: x.date }));
  const paid = payments.reduce((n, x) => n + x.amountMinor, 0);
  const estimateMinor = d.estimateMinor == null ? null : Math.round(d.estimateMinor);
  return {
    ...prev, id: prev?.id ?? newId(), title, estimateMinor, payments, category: d.category?.trim() || null, dueDate: d.dueDate ?? null, notes: d.notes?.trim() || null,
    amountMinor: estimateMinor ?? paid, kind: paid > 0 && paid >= (estimateMinor ?? 0) ? 'spent' : 'reserved', date: prev?.date ?? today,
  };
}

export async function saveExpense(store: Store, p: Project, d: ExpenseDraft, today: LocalDate, id?: ID) {
  const list = p.expenses ?? [];
  const rec = expenseRecord(d, today, list.find((x) => x.id === id));
  return updateProject(store, p, { expenses: id ? list.map((x) => (x.id === id ? rec : x)) : [...list, rec] }, 'user', `Buget ${p.title}: ${rec.title}`);
}

export async function removeExpense(store: Store, p: Project, id: ID) {
  return updateProject(store, p, { expenses: (p.expenses ?? []).filter((x) => x.id !== id) }, 'user', 'Cheltuială ștearsă');
}

export function budgetSummary(p: Project) {
  const items = (p.expenses ?? []).map(expenseView);
  const sum = (f: (x: ExpenseView) => number, l = items) => l.reduce((n, x) => n + f(x), 0);
  const names = [...new Set(items.map((x) => x.category))].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b, 'ro')));
  const cost = sum((x) => x.costMinor);
  const budget = p.budgetMinor ?? null;
  return {
    items, budget, cost, paid: sum((x) => x.paidMinor), remaining: sum((x) => x.remainingMinor), left: budget !== null ? budget - cost : null,
    categories: names.map((name) => { const l = items.filter((x) => x.category === name); return { name, items: l, cost: sum((x) => x.costMinor, l), paid: sum((x) => x.paidMinor, l) }; }),
  };
}
