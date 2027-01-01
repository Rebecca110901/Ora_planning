/**
 * Import/export JSON pentru proiecte (format `ora_project`, vezi docs/project-schema.md).
 * Fișierul e tratat ca date, niciodată ca instrucțiuni. Previzualizarea și importul folosesc aceeași
 * funcție (`planImport`), iar totul se scrie într-un singur commit, care se poate anula.
 */
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { draftToFields } from './tasks';
import { countable, expenseRecord, expenseView, isWebUrl, planFields, projectMilestones, projectSections, projectTaskRecord, taskToEdit } from './projects';
import { toLocalDate } from './time';
import type { ChecklistItem, ID, LocalDate, LocalTime, Milestone, Priority, Project, ProjectExpense, Task } from './types';

export const PROJECT_KIND = 'ora_project';
export const PROJECT_SCHEMA = 1;

export interface FileTask {
  id: string | null; group: string | null; title: string; description: string; priority: Priority; done: boolean;
  minutes: number | null; deadline: LocalDate | null; plannedDate: LocalDate | null; plannedTime: LocalTime | null; subtasks: { title: string; done: boolean }[];
}
export interface FileExpense {
  id: string | null; title: string; category: string | null; estimateMinor: number | null; payments: { amountMinor: number; date: LocalDate | null }[]; dueDate: LocalDate | null; notes: string | null;
}
export interface ProjectFileData {
  id: string | null; title: string; description: string; deadline: LocalDate | null;
  groups: { id: string | null; title: string }[];
  tasks: FileTask[];
  notes: { id: string | null; title: string; text: string }[];
  links: { id: string | null; title: string; url: string }[];
  budget: { enabled: boolean; totalMinor: number | null; items: FileExpense[] } | null;
  warnings: string[];
}

/* ---------- Citire și validare ---------- */

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
/** Comparare fără diacritice, majuscule și spații în plus. */
export const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function text(v: unknown, where: string, max: number, required = false): string {
  if (v === undefined || v === null) { if (required) throw new Error(`${where}: lipsește.`); return ''; }
  if (typeof v !== 'string') throw new Error(`${where}: trebuie să fie text.`);
  const s = v.trim();
  if (required && !s) throw new Error(`${where}: e gol.`);
  if (s.length > max) throw new Error(`${where}: e prea lung (max. ${max} caractere).`);
  return s;
}
function date(v: unknown, where: string): LocalDate | null {
  if (v === undefined || v === null || v === '') return null;
  const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
  if (!ok) throw new Error(`${where}: data trebuie scrisă AAAA-LL-ZZ și să existe (am găsit „${String(v).slice(0, 20)}”).`);
  return v as string;
}
function money(v: unknown, where: string): number | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9) throw new Error(`${where}: suma trebuie să fie un număr pozitiv.`);
  return Math.round(v * 100);
}
function list(v: unknown, where: string, max: number): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error(`${where}: trebuie să fie o listă.`);
  if (v.length > max) throw new Error(`${where}: sunt prea multe (max. ${max}).`);
  return v;
}
const ident = (o: Obj) => (typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 120) : typeof o.id === 'number' ? String(o.id) : null);
const PRIORITY: Record<string, Priority> = { none: 'none', low: 'low', medium: 'medium', high: 'high', '': 'none' };

export function parseProjectFile(raw: string): ProjectFileData {
  if (raw.length > 2_000_000) throw new Error('Fișierul e prea mare (max. 2 MB).');
  let root: unknown;
  try { root = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new Error('Nu e un fișier JSON valid.'); }
  if (!isObj(root)) throw new Error('Fișierul trebuie să conțină un proiect.');
  if (root.kind !== undefined && root.kind !== PROJECT_KIND) throw new Error(`Fișierul nu e un proiect Ora (kind: „${String(root.kind).slice(0, 40)}”).`);
  if (root.schemaVersion !== undefined && root.schemaVersion !== PROJECT_SCHEMA) throw new Error('Fișierul e într-o versiune pe care Ora nu o cunoaște încă.');
  const p = isObj(root.project) ? root.project : root;
  const warnings: string[] = [];
  const title = text(p.title, 'Titlul proiectului', 120, true);

  const groups: ProjectFileData['groups'] = [];
  const addGroup = (name: string, id: string | null) => {
    const found = groups.find((g) => norm(g.title) === norm(name));
    if (found) return found.title;
    groups.push({ id, title: name });
    return name;
  };
  const tasks: FileTask[] = [];
  const seen = new Set<string>();
  const ids = new Set<string>();
  const addTask = (v: unknown, group: string | null, where: string) => {
    const o: Obj = typeof v === 'string' ? { title: v } : isObj(v) ? v : (() => { throw new Error(`${where}: trebuie să fie un text sau un obiect.`); })();
    const t = text(o.title, `${where}, titlu`, 200, true);
    const at = `${where} („${t.slice(0, 40)}”)`;
    const g = group ?? (o.group ? addGroup(text(o.group, `${at}, grup`, 120, true), null) : null);
    const id = ident(o);
    if (id && ids.has(id)) throw new Error(`${at}: id-ul „${id}” apare de două ori.`);
    const key = `${norm(g)}|${norm(t)}`;
    if (seen.has(key)) { warnings.push(`„${t}” apare de două ori în același grup; o iau o singură dată.`); return; }
    if (id) ids.add(id);
    seen.add(key);
    const pr = typeof o.priority === 'string' ? PRIORITY[o.priority.trim().toLowerCase()] : o.priority == null ? 'none' : undefined;
    if (!pr) warnings.push(`„${t}”: prioritatea trebuie să fie low, medium sau high; o las fără.`);
    const plannedDate = date(o.plannedDate, `${at}, plannedDate`);
    const time = o.plannedTime == null || o.plannedTime === '' ? null : o.plannedTime;
    if (time !== null && (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw new Error(`${at}, plannedTime: ora trebuie scrisă HH:MM.`);
    if (time && !plannedDate) throw new Error(`${at}: are oră, dar nu are plannedDate.`);
    const m = o.estimatedMinutes;
    if (m != null && (typeof m !== 'number' || !Number.isInteger(m) || m < 5 || m > 1440)) throw new Error(`${at}, estimatedMinutes: între 5 și 1440.`);
    if (o.done !== undefined && typeof o.done !== 'boolean') throw new Error(`${at}, done: true sau false.`);
    tasks.push({
      id, group: g, title: t, description: text(o.description, `${at}, descriere`, 4000), priority: pr ?? 'none', done: o.done === true,
      minutes: (m as number | undefined) ?? null, deadline: date(o.deadline, `${at}, deadline`), plannedDate, plannedTime: time as string | null,
      subtasks: list(o.subtasks, `${at}, subtaskuri`, 50).map((s, i) => {
        const so: Obj = typeof s === 'string' ? { title: s } : isObj(s) ? s : {};
        return { title: text(so.title, `${at}, subtaskul ${i + 1}`, 200, true), done: so.done === true };
      }),
    });
  };
  list(p.groups, 'Grupurile', 50).forEach((g, i) => {
    if (!isObj(g)) throw new Error(`Grupul ${i + 1}: trebuie să fie un obiect cu titlu.`);
    const name = addGroup(text(g.title, `Grupul ${i + 1}, titlu`, 120, true), ident(g));
    list(g.tasks, `Grupul „${name}”, sarcini`, 500).forEach((t, k) => addTask(t, name, `„${name}”, sarcina ${k + 1}`));
  });
  list(p.tasks, 'Sarcinile', 500).forEach((t, i) => addTask(t, null, `Sarcina ${i + 1}`));
  if (tasks.length > 500) throw new Error('Sunt prea multe sarcini (max. 500).');

  const notes = list(p.notes, 'Notițele', 200).map((n, i) => {
    const o: Obj = typeof n === 'string' ? { text: n } : isObj(n) ? n : {};
    const body = text(o.text, `Notița ${i + 1}`, 10000);
    const t = text(o.title, `Notița ${i + 1}, titlu`, 120);
    if (!body && !t) throw new Error(`Notița ${i + 1}: e goală.`);
    return { id: ident(o), title: t || body.split('\n')[0].slice(0, 80), text: body };
  });
  const links = list(p.links, 'Linkurile', 200).map((n, i) => {
    const o: Obj = typeof n === 'string' ? { url: n } : isObj(n) ? n : {};
    const url = text(o.url, `Linkul ${i + 1}`, 2000, true);
    if (!isWebUrl(url)) throw new Error(`Linkul ${i + 1}: trebuie să înceapă cu http:// sau https://`);
    return { id: ident(o), title: text(o.title, `Linkul ${i + 1}, titlu`, 120) || url, url };
  });

  let budget: ProjectFileData['budget'] = null;
  if (p.budget !== undefined && p.budget !== null) {
    if (!isObj(p.budget)) throw new Error('Bugetul: trebuie să fie un obiect.');
    const b = p.budget;
    if (b.currency !== undefined && b.currency !== 'RON') throw new Error('Bugetul: Ora lucrează doar în lei (currency: "RON").');
    budget = {
      enabled: b.enabled !== false, totalMinor: money(b.total, 'Bugetul total'),
      items: list(b.items, 'Cheltuielile', 300).map((e, i) => {
        if (!isObj(e)) throw new Error(`Cheltuiala ${i + 1}: trebuie să fie un obiect.`);
        const t = text(e.title, `Cheltuiala ${i + 1}, titlu`, 120, true);
        const at = `Cheltuiala „${t}”`;
        const payments = list(e.payments, `${at}, plăți`, 50).map((x, k) => {
          const o: Obj = isObj(x) ? x : {};
          const amountMinor = money(o.amount, `${at}, plata ${k + 1}`);
          if (!amountMinor) throw new Error(`${at}, plata ${k + 1}: lipsește suma.`);
          return { amountMinor, date: date(o.date, `${at}, plata ${k + 1}`) };
        });
        const paid = money(e.paid, `${at}, achitat`);
        if (paid && payments.length) throw new Error(`${at}: folosește fie „paid”, fie „payments”, nu amândouă, ca suma să nu se dubleze.`);
        return {
          id: ident(e), title: t, category: text(e.category, `${at}, categorie`, 60) || null, estimateMinor: money(e.estimated, `${at}, estimare`),
          payments: paid ? [{ amountMinor: paid, date: null }] : payments, dueDate: date(e.dueDate, `${at}, termen`), notes: text(e.notes, `${at}, notițe`, 2000) || null,
        };
      }),
    };
  }
  return { id: ident(p), title, description: text(p.description, 'Descrierea', 2000), deadline: date(p.deadline, 'Termenul proiectului'), groups, tasks, notes, links, budget, warnings };
}

/** Proiectul pe care îl completează fișierul: după id, apoi după nume. */
export function findTarget(projects: Project[], f: ProjectFileData): Project | null {
  const live = projects.filter((p) => !p.deletedAt);
  return (f.id ? live.find((p) => p.id === f.id || p.importKey === f.id) : undefined) ?? live.find((p) => norm(p.title) === norm(f.title)) ?? null;
}

/* ---------- Plan ---------- */

export interface ImportOptions {
  /** null = proiect nou */
  targetId: ID | null;
  /** pune în Planner sarcinile care au `plannedDate` */
  planDates: boolean;
  /** înlocuiește valorile diferite deja introduse (niciodată la sarcinile finalizate) */
  overwrite: boolean;
}

export interface ImportPlan {
  ops: Op[];
  projectId: ID;
  newGroups: string[];
  newTasks: FileTask[];
  /** sarcini existente la care se completează câmpuri goale */
  filled: { title: string; fields: string[] }[];
  /** valori diferite față de Ora */
  conflicts: { title: string; fields: string[] }[];
  unchanged: number;
  /** sarcini finalizate în Ora, pe care importul nu le atinge */
  doneKept: number;
  /** câte sarcini au dată în fișier și ar intra sau s-ar muta în Planner */
  datedTasks: number;
  newNotes: number;
  newLinks: number;
  newExpenses: number;
  budget: boolean;
  warnings: string[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function planImport(store: Store, f: ProjectFileData, o: ImportOptions, tz: string, now: Date): ImportPlan {
  const today = toLocalDate(now, tz);
  const target = o.targetId ? store.get('projects', o.targetId) : undefined;
  if (o.targetId && (!target || target.deletedAt)) throw new Error('Proiectul nu mai există.');
  const ops: Op[] = [];
  const out: ImportPlan = { ops, projectId: '', newGroups: [], newTasks: [], filled: [], conflicts: [], unchanged: 0, doneKept: 0, datedTasks: 0, newNotes: 0, newLinks: 0, newExpenses: 0, budget: false, warnings: [...f.warnings] };

  /** Câmp gol → completat; diferit → conflict (înlocuit doar cu acord). */
  const merge = (title: string, pairs: { label: string; cur: unknown; file: unknown; set: () => void }[]) => {
    const filled: string[] = [];
    const conflict: string[] = [];
    for (const x of pairs) {
      const empty = (v: unknown) => v === null || v === undefined || v === '' || v === 'none' || v === false;
      if (empty(x.file) || same(x.cur, x.file)) continue;
      if (empty(x.cur)) { filled.push(x.label); x.set(); } else { conflict.push(x.label); if (o.overwrite) x.set(); }
    }
    if (filled.length) out.filled.push({ title, fields: filled });
    if (conflict.length) out.conflicts.push({ title, fields: conflict });
    return filled.length + conflict.length;
  };

  /* Proiectul */
  const base = (): Project => ({ ...store.base('manual'), id: newId(), title: f.title, description: f.description || undefined, status: 'active', startDate: today, deadline: f.deadline, budgetEnabled: false, currency: 'RON', expenses: [], resources: [], importKey: f.id });
  const project: Project = target ?? base();
  out.projectId = project.id;
  const pc: Partial<Project> = {};
  if (target) {
    merge(target.title, [
      { label: 'descrierea', cur: target.description, file: f.description, set: () => { pc.description = f.description; } },
      { label: 'termenul', cur: target.deadline, file: f.deadline, set: () => { pc.deadline = f.deadline; } },
    ]);
    if (!target.importKey && f.id && f.id !== target.id) pc.importKey = f.id;
  }

  /* Notițe și linkuri */
  const resources = [...(project.resources ?? [])];
  for (const n of f.notes) {
    if (resources.some((r) => r.kind === 'note' && ((n.id && (r.id === n.id || r.importKey === n.id)) || (norm(r.title) === norm(n.title) && norm(r.text) === norm(n.text))))) continue;
    resources.push({ id: newId(), kind: 'note', title: n.title, url: null, text: n.text || null, createdAt: store.tick(), importKey: n.id });
    out.newNotes++;
  }
  for (const l of f.links) {
    if (resources.some((r) => r.kind === 'link' && ((l.id && (r.id === l.id || r.importKey === l.id)) || r.url === l.url))) continue;
    resources.push({ id: newId(), kind: 'link', title: l.title, url: l.url, text: null, createdAt: store.tick(), importKey: l.id });
    out.newLinks++;
  }
  if (out.newNotes + out.newLinks) pc.resources = resources;

  /* Buget */
  if (f.budget) {
    const expenses: ProjectExpense[] = [...(project.expenses ?? [])];
    let touched = false;
    for (const e of f.budget.items) {
      const payments = e.payments.map((x) => ({ amountMinor: x.amountMinor, date: x.date ?? today }));
      const i = expenses.findIndex((x) => (e.id && (x.id === e.id || x.importKey === e.id)) || (norm(x.title) === norm(e.title) && norm(x.category) === norm(e.category)));
      if (i < 0) {
        expenses.push({ ...expenseRecord({ ...e, payments }, today), importKey: e.id });
        out.newExpenses++; touched = true;
        continue;
      }
      const v = expenseView(expenses[i]);
      const d = { title: v.title, estimateMinor: v.estimateMinor, payments: v.payments as { id?: ID; amountMinor: number; date: LocalDate }[], category: v.category, dueDate: v.dueDate, notes: v.notes };
      let changed = false;
      const set = (fn: () => void) => () => { fn(); changed = true; };
      merge(`Buget: ${v.title}`, [
        { label: 'estimarea', cur: v.estimateMinor, file: e.estimateMinor, set: set(() => { d.estimateMinor = e.estimateMinor; }) },
        { label: 'termenul de plată', cur: v.dueDate, file: e.dueDate, set: set(() => { d.dueDate = e.dueDate; }) },
        { label: 'notițele', cur: v.notes, file: e.notes, set: set(() => { d.notes = e.notes; }) },
        ...(v.payments.length ? [] : [{ label: 'plățile', cur: null, file: payments.length ? payments : null, set: set(() => { d.payments = payments; }) }]),
      ]);
      const filePaid = payments.reduce((n, x) => n + x.amountMinor, 0);
      if (v.payments.length && filePaid && filePaid !== v.paidMinor) out.warnings.push(`„${v.title}”: suma achitată diferă. Rămân plățile din Ora.`);
      if (changed) { expenses[i] = expenseRecord(d, today, expenses[i]); touched = true; }
    }
    if (touched) pc.expenses = expenses;
    if (f.budget.totalMinor !== null) merge('Bugetul total', [{ label: 'suma', cur: project.budgetMinor ?? null, file: f.budget.totalMinor, set: () => { pc.budgetMinor = f.budget!.totalMinor!; } }]);
    if (!project.budgetEnabled && f.budget.enabled) { pc.budgetEnabled = true; out.budget = true; }
  }

  if (!target) ops.push({ type: 'put', collection: 'projects', record: { ...project, ...pc } as Project });
  else if (Object.keys(pc).length) ops.push({ type: 'patch', collection: 'projects', id: target.id, changes: pc as Record<string, unknown>, expectedVersion: target.version });

  /* Grupuri */
  const ms = target ? projectMilestones(store.all('milestones'), target.id) : [];
  const groupId = new Map<string, ID>();
  let order = ms.reduce((n, m) => Math.max(n, m.order + 1), 0);
  for (const g of f.groups) {
    const cur = ms.find((m) => (g.id && (m.id === g.id || m.importKey === g.id)) || norm(m.title) === norm(g.title));
    if (cur) { groupId.set(norm(g.title), cur.id); continue; }
    const record: Milestone = { ...store.base('manual'), id: newId(), projectId: project.id, title: g.title, dueDate: null, weight: 1, dependsOn: [], done: false, order: order++, importKey: g.id };
    groupId.set(norm(g.title), record.id);
    out.newGroups.push(g.title);
    ops.push({ type: 'put', collection: 'milestones', record });
  }

  /* Sarcini */
  const existing = target ? projectSections(target.id, store.all('milestones'), store.all('tasks')).flatMap((x) => x.tasks).filter(countable) : [];
  const used = new Set<ID>();
  const nextOrder = new Map<ID | null, number>();
  for (const t of existing) { const k = t.milestoneId ?? null; nextOrder.set(k, Math.max(nextOrder.get(k) ?? 0, (t.projectOrder ?? -1) + 1)); }
  // sarcinile fără ordine proprie stau la final, după data adăugării; cele noi vin după ele, tot fără ordine
  const unordered = new Set(existing.filter((t) => t.projectOrder == null).map((t) => t.milestoneId ?? null));
  const match = (t: FileTask) => {
    const free = existing.filter((x) => !used.has(x.id));
    const g = t.group ? groupId.get(norm(t.group)) ?? null : null;
    return (t.id ? free.find((x) => x.id === t.id || x.importKey === t.id) : undefined)
      ?? free.find((x) => norm(x.title) === norm(t.title) && (x.milestoneId ?? null) === g)
      // același titlu în alt grup: aceeași sarcină, mutată între timp (doar dacă e singura cu acest titlu în fișier)
      ?? (f.tasks.filter((y) => norm(y.title) === norm(t.title)).length === 1 ? free.find((x) => norm(x.title) === norm(t.title)) : undefined);
  };
  const toChecklist = (l: FileTask['subtasks']): ChecklistItem[] => l.map((s) => ({ id: newId(), text: s.title, done: s.done }));
  const deadlineOf = (d: LocalDate) => draftToFields({ kind: 'task', title: '-', isPriority: false, fixed: false, date: d, deadline: d }, tz).deadline;

  for (const t of f.tasks) {
    const g = t.group ? groupId.get(norm(t.group)) ?? null : null;
    const cur = match(t);
    if (!cur) {
      const n = nextOrder.get(g) ?? 0;
      nextOrder.set(g, n + 1);
      const rec: Task = { ...projectTaskRecord(store, project, { title: t.title, milestoneId: g, estimatedMinutes: t.minutes, isPriority: t.priority === 'high' }, 'user'), id: newId() };
      rec.priority = t.priority;
      rec.projectOrder = unordered.has(g) ? null : n;
      rec.importKey = t.id;
      if (t.description) rec.description = t.description;
      if (t.deadline) rec.deadline = deadlineOf(t.deadline);
      if (t.subtasks.length) rec.checklist = toChecklist(t.subtasks);
      if (t.plannedDate) out.datedTasks++;
      if (t.plannedDate && o.planDates) Object.assign(rec, planFields(rec, { date: t.plannedDate, time: t.plannedTime, minutes: t.minutes }, tz));
      if (t.done) rec.status = 'done';
      out.newTasks.push(t);
      ops.push({ type: 'put', collection: 'tasks', record: rec });
      continue;
    }
    used.add(cur.id);
    if (cur.status === 'done') { out.doneKept++; continue; }
    const was = taskToEdit(cur, tz);
    const ch: Partial<Task> = {};
    const have = new Set((cur.checklist ?? []).map((c) => norm(c.text)));
    const extra = t.subtasks.filter((s) => !have.has(norm(s.title)));
    const filePlan = t.plannedDate ? { date: t.plannedDate, time: t.plannedTime } : null;
    const samePlan = !!filePlan && was.date === filePlan.date && (!filePlan.time || was.time === filePlan.time);
    if (filePlan && !samePlan) out.datedTasks++;
    const touched = merge(cur.title, [
      { label: 'descrierea', cur: was.description, file: t.description, set: () => { ch.description = t.description; } },
      { label: 'termenul', cur: was.deadline, file: t.deadline, set: () => { ch.deadline = deadlineOf(t.deadline!); } },
      { label: 'durata', cur: was.minutes, file: t.minutes, set: () => { Object.assign(ch, planFields(cur, { date: was.date, time: was.time, minutes: t.minutes }, tz)); } },
      { label: 'prioritatea', cur: was.priority, file: t.priority, set: () => { ch.priority = t.priority; ch.isPriority = t.priority === 'high'; } },
      { label: 'subtaskuri', cur: null, file: extra.length ? extra : null, set: () => { ch.checklist = [...(cur.checklist ?? []), ...toChecklist(extra)]; } },
      { label: 'finalizarea', cur: t.done ? 'deschisă' : null, file: t.done ? 'finalizată' : null, set: () => { ch.status = 'done'; } },
      ...(o.planDates && filePlan && !samePlan ? [{ label: 'ziua planificată', cur: was.date ? { date: was.date, time: was.time } : null, file: filePlan, set: () => { Object.assign(ch, planFields(cur, { ...filePlan, minutes: t.minutes ?? was.minutes }, tz), ch.status === 'done' ? { status: 'done' } : {}); } }] : []),
    ]);
    if (!touched) out.unchanged++;
    if (Object.keys(ch).length) ops.push({ type: 'patch', collection: 'tasks', id: cur.id, changes: ch as Record<string, unknown>, expectedVersion: cur.version });
  }
  return out;
}

export async function importProject(store: Store, f: ProjectFileData, o: ImportOptions, tz: string, now: Date) {
  const plan = planImport(store, f, o, tz, now);
  if (!plan.ops.length) throw new Error('Nu e nimic nou de importat.');
  const entry = await store.commit({ actor: 'user', kind: 'project.import', description: `Import: ${f.title}`, ops: plan.ops });
  return { projectId: plan.projectId, actionId: entry.id, plan };
}

/* ---------- Export ---------- */

const lei = (m: number | null) => (m === null ? null : m / 100);
/** Scoate câmpurile goale, ca fișierul să rămână ușor de citit. */
function clean(o: Obj): Obj {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 'none' && v !== false && !(Array.isArray(v) && !v.length)));
}

export function exportProject(store: Store, p: Project, tz: string) {
  const task = (t: Task) => {
    const e = taskToEdit(t, tz);
    return clean({
      id: t.importKey ?? t.id, title: t.title, description: e.description, done: t.status === 'done', priority: e.priority, estimatedMinutes: e.minutes, deadline: e.deadline,
      plannedDate: e.date, plannedTime: e.time, subtasks: e.checklist.map((c) => clean({ title: c.text, done: c.done })),
    });
  };
  const sections = projectSections(p.id, store.all('milestones'), store.all('tasks')).map((s) => ({ ...s, tasks: s.tasks.filter(countable) }));
  const items = (p.expenses ?? []).map((e) => ({ v: expenseView(e), key: e.importKey ?? e.id }));
  return {
    kind: PROJECT_KIND, schemaVersion: PROJECT_SCHEMA,
    project: clean({
      id: p.importKey ?? p.id, title: p.title, description: p.description, deadline: p.deadline,
      groups: sections.filter((s) => s.group).map((s) => ({ id: s.group!.importKey ?? s.group!.id, title: s.group!.title, tasks: s.tasks.map(task) })),
      tasks: sections[0].tasks.map(task),
      notes: (p.resources ?? []).filter((r) => r.kind === 'note').map((r) => clean({ id: r.importKey ?? r.id, title: r.title, text: r.text })),
      links: (p.resources ?? []).filter((r) => r.kind === 'link' && r.url).map((r) => clean({ id: r.importKey ?? r.id, title: r.title, url: r.url })),
      budget: p.budgetEnabled || items.length || p.budgetMinor != null ? {
        enabled: p.budgetEnabled, currency: 'RON', ...(p.budgetMinor != null ? { total: lei(p.budgetMinor) } : {}),
        items: items.map(({ v, key }) => clean({
          id: key, title: v.title, category: v.category, estimated: lei(v.estimateMinor), payments: v.payments.map((x) => ({ amount: lei(x.amountMinor), date: x.date })), dueDate: v.dueDate, notes: v.notes,
        })),
      } : null,
    }),
  };
}

export const fileSlug = (t: string) => norm(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'proiect';

/** Model de completat (de mână sau de un asistent), arătat la import. */
export const TEMPLATE = {
  kind: PROJECT_KIND, schemaVersion: PROJECT_SCHEMA,
  project: {
    title: 'Nunta', description: 'Opțional', deadline: '2027-09-11',
    groups: [
      { title: 'Locație și furnizori', tasks: [
        { title: 'Vizită la locație', priority: 'high', estimatedMinutes: 120, deadline: '2027-02-15', plannedDate: '2027-02-06', plannedTime: '11:00', subtasks: ['Listă de întrebări', 'Fotografii'] },
        'Contract fotograf',
      ] },
      { title: 'Invitați', tasks: ['Lista de invitați'] },
    ],
    tasks: ['O sarcină fără grup'],
    notes: [{ title: 'Idei', text: 'Text liber' }],
    links: [{ title: 'Inspirație', url: 'https://example.com' }],
    budget: { total: 50000, items: [{ title: 'Locație', category: 'Furnizori', estimated: 20000, payments: [{ amount: 5000, date: '2027-01-20' }], dueDate: '2027-09-01', notes: 'Avansul e inclus în estimare' }] },
  },
};
