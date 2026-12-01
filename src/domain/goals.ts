/**
 * Obiective (spec cap. 11): direcția. Proiectele și obiceiurile sunt mijloace, sarcinile sunt acțiuni.
 * Progresul vine din activități reale și confirmări — niciodată din simpla trecere a timpului.
 * Nu toate obiectivele sunt procente: economii, etape, frecvență sau reflecții calitative.
 */
import { newId } from '@/data/ids';
import type { Actor, Op, Store } from '@/data/store';
import { habitStats } from './habits';
import { computeProgress } from './projects';
import { addDays, pad, toLocalDate } from './time';
import type { Goal, GoalLink, GoalMeasure, Habit, HabitLog, ID, LocalDate, Milestone, Project, Task } from './types';

export const GOAL_CATEGORIES = ['Carieră', 'Finanțe', 'Dezvoltare', 'Sănătate', 'Viață personală', 'Relații', 'Casă', 'Altele'];

export const MEASURE_LABEL: Record<GoalMeasure, string> = {
  percent: 'Procent',
  savings: 'Sumă (economii)',
  milestones: 'Etape',
  frequency: 'Frecvență',
  qualitative: 'Calitativ (fără procent)',
};

export const GOAL_STATUS_LABEL: Record<Goal['status'], string> = {
  active: 'În desfășurare', paused: 'În pauză', done: 'Realizat', archived: 'Arhivat', abandoned: 'Abandonat asumat',
};

/* ---------- Perioade ---------- */

export type GoalPeriod = Goal['period'];

export function periodRange(period: GoalPeriod, today: LocalDate): { start: LocalDate | null; end: LocalDate | null } {
  const [y, m] = today.split('-').map(Number);
  if (period === 'year') return { start: `${y}-01-01`, end: `${y}-12-31` };
  if (period === 'quarter') {
    const q0 = Math.floor((m - 1) / 3) * 3 + 1;
    const endM = q0 + 2;
    return { start: `${y}-${pad(q0)}-01`, end: addDays(endM === 12 ? `${y + 1}-01-01` : `${y}-${pad(endM + 1)}-01`, -1) };
  }
  if (period === 'month') return { start: `${y}-${pad(m)}-01`, end: addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`, -1) };
  return { start: null, end: null };
}

export function periodLabel(g: Pick<Goal, 'period' | 'periodStart' | 'periodEnd'>) {
  if (g.period === 'ongoing') return 'Continuu';
  const s = g.periodStart;
  if (!s) return { year: 'Anual', quarter: 'Trimestrial', month: 'Lunar' }[g.period];
  const [y, m] = s.split('-').map(Number);
  if (g.period === 'year') return `${y}`;
  if (g.period === 'quarter') return `T${Math.floor((m - 1) / 3) + 1} ${y}`;
  const months = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
  return `${months[m - 1]} ${y}`;
}

/** Obiectivul se încadrează în filtrul de perioadă (an/trimestru/lună care conține ziua aleasă). */
export function inPeriodFilter(g: Goal, filter: 'all' | GoalPeriod, today: LocalDate) {
  if (filter === 'all') return true;
  if (filter === 'ongoing') return g.period === 'ongoing';
  if (g.period !== filter) return false;
  const r = periodRange(filter, today);
  return !g.periodStart || (g.periodStart <= r.end! && (g.periodEnd ?? g.periodStart) >= r.start!);
}

/* ---------- Progres ---------- */

export interface GoalProgress {
  /** null = obiectivul nu se măsoară în procente sau nu are încă date */
  fraction: number | null;
  label: string;
  formula: string;
  contributions: { type: GoalLink['targetType'] | 'checkpoint'; id: ID; title: string; weight: number; fraction: number | null }[];
}

export interface GoalData {
  links: GoalLink[];
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  habits?: Habit[];
  habitLogs?: HabitLog[];
  /** ziua curentă (pentru consecvența obiceiurilor) */
  today?: LocalDate;
}

/** Obiceiurile care servesc obiectivul (obicei.goalId). */
export function goalHabits(goal: Goal, habits: Habit[] = []) {
  return habits.filter((h) => h.goalId === goal.id && !h.deletedAt && !h.archived);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function linksOf(goal: Goal, links: GoalLink[]) {
  return links.filter((l) => l.goalId === goal.id && !l.deletedAt);
}

/** Sarcinile care contribuie direct la obiectiv (o sarcină poate contribui la mai multe obiective). */
export function goalTasks(goal: Goal, tasks: Task[]) {
  return tasks.filter((t) => !t.deletedAt && !t.virtual && t.goalIds?.includes(goal.id));
}

function inGoalPeriod(goal: Goal, t: Task, tz: string) {
  if (!goal.periodStart || !goal.periodEnd) return true;
  const d = t.end ? toLocalDate(t.end, tz) : t.allDayDate ?? toLocalDate(t.updatedAt, tz);
  return d >= goal.periodStart && d <= goal.periodEnd;
}

export function goalProgress(goal: Goal, data: GoalData, tz: string): GoalProgress {
  const links = linksOf(goal, data.links);
  const unit = goal.unit ? ` ${goal.unit}` : '';

  if (goal.status === 'done') return { fraction: 1, label: 'Realizat', formula: 'Obiectivul e marcat ca realizat.', contributions: [] };

  switch (goal.measure) {
    case 'qualitative': {
      const last = [...(goal.reviews ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0];
      return {
        fraction: null,
        label: last ? `Ultima revizuire: ${last.date}` : 'Fără revizuiri încă',
        formula: 'Obiectiv calitativ: îl urmărești prin revizuiri (intenție vs rezultat), nu prin procente.',
        contributions: [],
      };
    }
    case 'savings': {
      if (!goal.target || goal.target <= 0) return { fraction: null, label: 'Setează o sumă țintă', formula: 'Economisit ÷ ținta.', contributions: [] };
      const cur = Math.max(0, goal.current ?? 0);
      return { fraction: clamp01(cur / goal.target), label: `${fmt(cur)} din ${fmt(goal.target)}${unit || ' RON'}`, formula: 'Suma economisită (actualizată de tine) ÷ suma țintă. Legătura automată cu Finance vine în etapa 4.', contributions: [] };
    }
    case 'milestones': {
      const cps = goal.checkpoints ?? [];
      if (!cps.length) return { fraction: null, label: 'Adaugă etape', formula: 'Etape atinse ÷ total etape.', contributions: [] };
      const d = cps.filter((c) => c.done).length;
      return {
        fraction: d / cps.length, label: `${d} din ${cps.length} etape`, formula: 'Etape atinse ÷ total etape (toate cântăresc la fel).',
        contributions: cps.map((c) => ({ type: 'checkpoint' as const, id: c.id, title: c.title, weight: 1, fraction: c.done ? 1 : 0 })),
      };
    }
    case 'frequency': {
      if (!goal.target || goal.target <= 0) return { fraction: null, label: 'Setează de câte ori', formula: 'Realizări în perioadă ÷ ținta.', contributions: [] };
      const done = goalTasks(goal, data.tasks).filter((t) => t.status === 'done' && inGoalPeriod(goal, t, tz)).length;
      const hIds = new Set(goalHabits(goal, data.habits).map((h) => h.id));
      const habitDays = (data.habitLogs ?? []).filter((l) => hIds.has(l.habitId) && !l.deletedAt && l.value > 0 && l.status !== 'missed'
        && (!goal.periodStart || (l.date >= goal.periodStart && l.date <= (goal.periodEnd ?? l.date)))).length;
      const count = done + habitDays + Math.max(0, goal.current ?? 0);
      return {
        fraction: clamp01(count / goal.target), label: `${count} din ${goal.target}${unit || ' ori'}`,
        formula: 'Sarcinile legate realizate în perioada obiectivului + zilele reușite ale obiceiurilor legate + înregistrările tale manuale, ÷ ținta.',
        contributions: [],
      };
    }
    case 'percent':
    default: {
      const contributions: GoalProgress['contributions'] = [];
      for (const l of links) {
        if (l.targetType === 'project') {
          const p = data.projects.find((x) => x.id === l.targetId && !x.deletedAt);
          if (!p) continue;
          contributions.push({ type: 'project', id: p.id, title: p.title, weight: Math.max(0, l.weight), fraction: computeProgress(p, data.milestones, data.tasks).fraction });
        }
      }
      for (const h of goalHabits(goal, data.habits)) {
        const st = data.today ? habitStats(h, data.habitLogs ?? [], data.today) : null;
        contributions.push({ type: 'habit', id: h.id, title: h.title, weight: 1, fraction: st?.consistency ?? null });
      }
      for (const t of goalTasks(goal, data.tasks)) {
        if (t.status === 'cancelled' || t.status === 'skipped') continue;
        contributions.push({ type: 'task', id: t.id, title: t.title, weight: 1, fraction: t.status === 'done' ? 1 : 0 });
      }
      const measurable = contributions.filter((c) => c.fraction !== null && c.weight > 0);
      if (measurable.length) {
        const w = measurable.reduce((s, c) => s + c.weight, 0);
        const f = measurable.reduce((s, c) => s + c.weight * c.fraction!, 0) / w;
        return {
          fraction: f, label: pct(f), contributions,
          formula: 'Media ponderată a contribuțiilor: Σ (pondere × progres) ÷ Σ ponderi. Proiectele vin cu progresul lor; un obicei legat contribuie cu consecvența lui; o sarcină legată valorează 0% sau 100%, cu pondere 1.' +
            (contributions.length > measurable.length ? ' Proiectele fără date încă nu intră în calcul.' : ''),
        };
      }
      if (goal.current != null) return { fraction: clamp01(goal.current / 100), label: pct(clamp01(goal.current / 100)), formula: 'Procent actualizat de tine (nu există încă proiecte sau sarcini legate).', contributions };
      return { fraction: null, label: 'Fără date încă', formula: 'Leagă un proiect sau sarcini, ori actualizează procentul manual.', contributions };
    }
  }
}

function fmt(n: number) {
  return new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format(n);
}

/* ---------- Operații ---------- */

export interface GoalDraft {
  title: string;
  description?: string;
  category: string;
  period: GoalPeriod;
  measure: GoalMeasure;
  target?: number | null;
  unit?: string | null;
}

export function validateGoal(d: GoalDraft): string | null {
  if (!d.title.trim()) return 'Scrie obiectivul.';
  if (d.title.length > 160) return 'Titlul e prea lung (max. 160 caractere).';
  if ((d.measure === 'savings' || d.measure === 'frequency') && (!d.target || d.target <= 0)) {
    return d.measure === 'savings' ? 'Pune suma țintă.' : 'Pune de câte ori vrei să se întâmple.';
  }
  if (d.target != null && (!Number.isFinite(d.target) || d.target < 0)) return 'Ținta nu e validă.';
  return null;
}

export async function createGoal(store: Store, d: GoalDraft, today: LocalDate, actor: Actor = 'user') {
  const err = validateGoal(d);
  if (err) throw new Error(err);
  const r = periodRange(d.period, today);
  const g: Goal = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    title: d.title.trim(), description: d.description?.trim() || undefined, category: d.category,
    period: d.period, periodStart: r.start, periodEnd: r.end, measure: d.measure,
    target: d.target ?? null, current: null, unit: d.unit ?? null, checkpoints: [], reviews: [], status: 'active',
  };
  await store.commit({ actor, kind: 'goal.create', description: `Obiectiv nou: ${g.title}`, ops: [{ type: 'put', collection: 'goals', record: g }] });
  return g;
}

export async function updateGoal(store: Store, g: Goal, changes: Partial<Goal>, actor: Actor = 'user', description = `Obiectiv modificat: ${g.title}`) {
  return store.commit({ actor, kind: 'goal.update', description, ops: [{ type: 'patch', collection: 'goals', id: g.id, changes, expectedVersion: g.version }] });
}

export async function editGoal(store: Store, g: Goal, d: GoalDraft, today: LocalDate) {
  const err = validateGoal(d);
  if (err) throw new Error(err);
  const r = d.period !== g.period ? periodRange(d.period, today) : { start: g.periodStart ?? null, end: g.periodEnd ?? null };
  return updateGoal(store, g, {
    title: d.title.trim(), description: d.description?.trim() || undefined, category: d.category, period: d.period,
    periodStart: r.start, periodEnd: r.end, measure: d.measure, target: d.target ?? null, unit: d.unit ?? null,
  });
}

export async function setGoalStatus(store: Store, g: Goal, status: Goal['status'], note?: string, actor: Actor = 'user') {
  return updateGoal(store, g, { status, statusNote: note?.trim() || null }, actor, `${GOAL_STATUS_LABEL[status]}: ${g.title}`);
}

export async function setGoalCurrent(store: Store, g: Goal, current: number | null, actor: Actor = 'user') {
  if (current != null && (!Number.isFinite(current) || current < 0)) throw new Error('Valoarea nu e validă.');
  if (g.measure === 'percent' && current != null && current > 100) throw new Error('Procentul e între 0 și 100.');
  return updateGoal(store, g, { current }, actor, `Progres actualizat: ${g.title}`);
}

export async function addCheckpoint(store: Store, g: Goal, title: string) {
  if (!title.trim()) throw new Error('Scrie etapa.');
  return updateGoal(store, g, { checkpoints: [...(g.checkpoints ?? []), { id: newId(), title: title.trim(), done: false }] }, 'user', `Etapă nouă: ${title.trim()}`);
}

export async function toggleCheckpoint(store: Store, g: Goal, id: ID) {
  const cps = (g.checkpoints ?? []).map((c) => (c.id === id ? { ...c, done: !c.done, doneAt: !c.done ? store.tick() : null } : c));
  return updateGoal(store, g, { checkpoints: cps }, 'user', `Etapă actualizată: ${g.title}`);
}

export async function removeCheckpoint(store: Store, g: Goal, id: ID) {
  return updateGoal(store, g, { checkpoints: (g.checkpoints ?? []).filter((c) => c.id !== id) }, 'user', 'Etapă ștearsă');
}

export async function addReview(store: Store, g: Goal, r: { date: LocalDate; intention: string; result: string; note?: string }) {
  if (!r.intention.trim() && !r.result.trim()) throw new Error('Scrie intenția sau rezultatul.');
  const item = { id: newId(), date: r.date, intention: r.intention.trim(), result: r.result.trim(), note: r.note?.trim() || undefined };
  return updateGoal(store, g, { reviews: [...(g.reviews ?? []), item] }, 'user', `Revizuire: ${g.title}`);
}

/** Leagă un proiect (sau alt mijloc) de obiectiv; ponderea e explicită. */
export async function linkToGoal(store: Store, g: Goal, targetType: GoalLink['targetType'], targetId: ID, weight = 1, actor: Actor = 'user') {
  if (linksOf(g, store.all('goalLinks')).some((l) => l.targetType === targetType && l.targetId === targetId)) throw new Error('Legătura există deja.');
  if (!Number.isFinite(weight) || weight < 0 || weight > 100) throw new Error('Ponderea trebuie să fie între 0 și 100.');
  const l: GoalLink = { ...store.base(actor === 'milo' ? 'milo' : 'manual'), goalId: g.id, targetType, targetId, weight };
  await store.commit({ actor, kind: 'goal.link', description: `Legat de obiectivul ${g.title}`, ops: [{ type: 'put', collection: 'goalLinks', record: l }] });
  return l;
}

/** Ștergerea legăturii NU șterge proiectul. */
export function unlinkFromGoal(store: Store, l: GoalLink, actor: Actor = 'user') {
  return store.commit({ actor, kind: 'goal.unlink', description: 'Legătură ștearsă', ops: [{ type: 'delete', collection: 'goalLinks', id: l.id, expectedVersion: l.version }] });
}

export async function setLinkWeight(store: Store, l: GoalLink, weight: number) {
  if (!Number.isFinite(weight) || weight < 0 || weight > 100) throw new Error('Ponderea trebuie să fie între 0 și 100.');
  return store.commit({ actor: 'user', kind: 'goal.weight', description: 'Pondere modificată', ops: [{ type: 'patch', collection: 'goalLinks', id: l.id, changes: { weight }, expectedVersion: l.version }] });
}

/** Leagă/dezleagă o sarcină direct de obiectiv. */
export function toggleTaskGoal(store: Store, t: Task, goalId: ID, actor: Actor = 'user') {
  const has = t.goalIds?.includes(goalId);
  const goalIds = has ? (t.goalIds ?? []).filter((x) => x !== goalId) : [...(t.goalIds ?? []), goalId];
  return store.commit({ actor, kind: 'task.goal', description: `${has ? 'Dezlegat' : 'Legat'}: ${t.title}`, ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { goalIds } }] });
}

export function deleteGoal(store: Store, g: Goal, actor: Actor = 'user') {
  const ops: Op[] = [{ type: 'delete', collection: 'goals', id: g.id, expectedVersion: g.version }];
  for (const l of store.all('goalLinks').filter((x) => x.goalId === g.id && !x.deletedAt)) ops.push({ type: 'delete', collection: 'goalLinks', id: l.id });
  for (const t of store.all('tasks').filter((x) => x.goalIds?.includes(g.id))) ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { goalIds: t.goalIds!.filter((x) => x !== g.id) } });
  return store.commit({ actor, kind: 'goal.delete', description: `Obiectiv șters: ${g.title}`, ops });
}

/** Obiectivele la care contribuie un proiect (pentru afișare în proiect). */
export function goalsForProject(projectId: ID, goals: Goal[], links: GoalLink[]) {
  const ids = new Set(links.filter((l) => !l.deletedAt && l.targetType === 'project' && l.targetId === projectId).map((l) => l.goalId));
  return goals.filter((g) => ids.has(g.id) && !g.deletedAt);
}
