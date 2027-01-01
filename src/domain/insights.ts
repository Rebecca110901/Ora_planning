/**
 * Insights (spec cap. 13): agregări pe intervale, din date reale — fără statistici fictive.
 * - timpul planificat = reuniunea intervalelor (suprapunerile se numără o dată);
 * - timpul efectiv vine doar din timer/durată confirmată; durata necunoscută nu e „măsurată”;
 * - amânarea nu e etichetată automat procrastinare;
 * - economiile = contribuțiile din Finance; datele despre ciclu NU intră aici.
 */
import { habitStats, isPaused, isScheduled, dayState, habitStart } from './habits';
import { goalProgress } from './goals';
import { computeProgress, quietProjectIds } from './projects';
import { addMonths, monthRange, savedAmount } from './finance';
import { addDays, clip, dayRange, toLocalDate, totalMinutes, unionIntervals, weekday, type Interval } from './time';
import { dayIndicators } from './today';
import { dayCalendar } from './dayType';
import { tasksWithOccurrences } from './recurrence';
import { overlapPairs } from './parallel';
import type { Category, Collections, FinanceCategory, Goal, GoalLink, Habit, HabitLog, LocalDate, MealPlan, Milestone, OverlapLink, Project, Recipe, SavingGoal, ScheduleBlock, Task, Transaction, UserProfile } from './types';

export type PeriodKind = 'week' | 'month' | 'quarter' | 'year';

export interface Range { from: LocalDate; to: LocalDate; label: string }

export function periodRange(kind: PeriodKind, anchor: LocalDate, weekStartsOn: 0 | 1 = 1): Range {
  if (kind === 'week') {
    const from = addDays(anchor, -((weekday(anchor) - weekStartsOn + 7) % 7));
    return { from, to: addDays(from, 6), label: 'săptămâna' };
  }
  if (kind === 'month') {
    const [from, to] = monthRange(anchor.slice(0, 7));
    return { from, to, label: 'luna' };
  }
  if (kind === 'quarter') {
    const q = Math.floor((Number(anchor.slice(5, 7)) - 1) / 3);
    const first = `${anchor.slice(0, 4)}-${String(q * 3 + 1).padStart(2, '0')}`;
    return { from: `${first}-01`, to: monthRange(addMonths(first, 2))[1], label: 'trimestrul' };
  }
  const y = anchor.slice(0, 4);
  return { from: `${y}-01-01`, to: `${y}-12-31`, label: 'anul' };
}

export function quarterName(r: Range) {
  return `T${Math.floor((Number(r.from.slice(5, 7)) - 1) / 3) + 1} ${r.from.slice(0, 4)}`;
}

export function previousRange(kind: PeriodKind, r: Range, weekStartsOn: 0 | 1 = 1): Range {
  if (kind === 'week') return periodRange('week', addDays(r.from, -7), weekStartsOn);
  if (kind === 'month') return periodRange('month', `${addMonths(r.from.slice(0, 7), -1)}-01`, weekStartsOn);
  if (kind === 'quarter') return periodRange('quarter', `${addMonths(r.from.slice(0, 7), -3)}-01`, weekStartsOn);
  return periodRange('year', `${Number(r.from.slice(0, 4)) - 1}-06-01`, weekStartsOn);
}

export function shiftRange(kind: PeriodKind, r: Range, dir: -1 | 1, weekStartsOn: 0 | 1 = 1): Range {
  if (kind === 'week') return periodRange('week', addDays(r.from, 7 * dir), weekStartsOn);
  if (kind === 'month') return periodRange('month', `${addMonths(r.from.slice(0, 7), dir)}-01`, weekStartsOn);
  if (kind === 'quarter') return periodRange('quarter', `${addMonths(r.from.slice(0, 7), 3 * dir)}-01`, weekStartsOn);
  return periodRange('year', `${Number(r.from.slice(0, 4)) + dir}-06-01`, weekStartsOn);
}

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

export interface InsightData {
  tasks: Task[]; // reale + apariții recurente în interval
  blocks: ScheduleBlock[];
  categories: Category[];
  habits: Habit[];
  habitLogs: HabitLog[];
  transactions: Transaction[];
  financeCategories: FinanceCategory[];
  savingGoals: SavingGoal[];
  goals: Goal[];
  goalLinks: GoalLink[];
  projects: Project[];
  milestones: Milestone[];
  meals: MealPlan[];
  recipes: Recipe[];
  profile: UserProfile;
  /** relațiile Parallel Activities (opțional — fără ele, suprapunerile din aceeași categorie se contopesc) */
  overlapLinks?: OverlapLink[];
}

function taskDate(t: Task, tz: string): LocalDate | null {
  if (t.start) return toLocalDate(t.start, tz);
  return t.allDayDate ?? null;
}

function inRange(d: LocalDate | null, r: Range) {
  return !!d && d >= r.from && d <= r.to;
}

/* ---------- Timp ---------- */

export interface TimeInsights {
  plannedMinutes: number;
  byCategory: { categoryId: string | null; minutes: number }[];
  doneTasks: number;
  plannedTasks: number;
  freeMinutes: number;
  /** estimat vs efectiv, doar pe sarcinile cu durată măsurată */
  estimateVsActual: { categoryId: string | null; estimated: number; actual: number; count: number }[];
  measuredCount: number;
  doneCount: number;
}

export function timeInsights(d: InsightData, r: Range): TimeInsights {
  const tz = d.profile.timezone;
  const [s] = dayRange(r.from, tz);
  const [, e] = dayRange(r.to, tz);
  const win: Interval = { start: s.getTime(), end: e.getTime() };
  const active = live(d.tasks).filter((t) => !['cancelled', 'skipped'].includes(t.status));
  const scheduled = active.filter((t) => t.start && t.end).map((t) => ({ t, i: clip({ start: Date.parse(t.start!), end: Date.parse(t.end!) }, win) })).filter((x): x is { t: Task; i: Interval } => !!x.i);
  const plannedMinutes = totalMinutes(unionIntervals(scheduled.map((x) => x.i)));
  const cats = new Map<string | null, Interval[]>();
  for (const x of scheduled) cats.set(x.t.categoryId ?? null, [...(cats.get(x.t.categoryId ?? null) ?? []), x.i]);
  // Timpul total = reuniunea intervalelor (două activități simultane nu dublează timpul ocupat).
  // Pe categorii, activitățile confirmate în paralel / integrate își păstrează fiecare durata proprie.
  const sharedByCat = new Map<string | null, number>();
  if (d.overlapLinks?.length) {
    for (let day = r.from; day <= r.to; day = addDays(day, 1)) {
      for (const p of overlapPairs(active, day, tz, d.overlapLinks, { includeDone: true })) {
        if (p.mode !== 'parallel' && p.mode !== 'nested') continue;
        const k = p.a.categoryId ?? null;
        if (k !== (p.b.categoryId ?? null)) continue;
        sharedByCat.set(k, (sharedByCat.get(k) ?? 0) + p.minutes);
      }
    }
  }
  const byCategory = [...cats].map(([categoryId, is]) => ({ categoryId, minutes: totalMinutes(unionIntervals(is)) + (sharedByCat.get(categoryId) ?? 0) })).sort((a, b) => b.minutes - a.minutes);
  const inR = active.filter((t) => inRange(taskDate(t, tz), r));
  const done = inR.filter((t) => t.status === 'done' && t.kind === 'task');
  const measured = done.filter((t) => t.actualMinutes != null && t.actualMinutes > 0);
  const eva = new Map<string | null, { estimated: number; actual: number; count: number }>();
  for (const t of measured) {
    const est = t.estimatedMinutes ?? (t.start && t.end ? Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000) : null);
    if (est == null) continue;
    const k = t.categoryId ?? null;
    const cur = eva.get(k) ?? { estimated: 0, actual: 0, count: 0 };
    eva.set(k, { estimated: cur.estimated + est, actual: cur.actual + t.actualMinutes!, count: cur.count + 1 });
  }
  let freeMinutes = 0;
  for (let day = r.from; day <= r.to; day = addDays(day, 1)) freeMinutes += dayIndicators(d.tasks, d.blocks, day, d.profile).freeMinutes;
  return {
    plannedMinutes, byCategory, doneTasks: done.length, plannedTasks: inR.filter((t) => t.kind === 'task').length, freeMinutes,
    estimateVsActual: [...eva].map(([categoryId, v]) => ({ categoryId, ...v })).sort((a, b) => b.count - a.count),
    measuredCount: measured.length, doneCount: done.length,
  };
}

/** Sugestie de ajustare a estimărilor: doar cu cel puțin 3 măsurători într-o categorie, nu după o singură observație. */
export function estimateAdvice(eva: TimeInsights['estimateVsActual'], categoryName: (id: string | null) => string) {
  return eva.filter((x) => x.count >= 3 && x.estimated > 0).map((x) => ({ ...x, ratio: x.actual / x.estimated }))
    .filter((x) => x.ratio > 1.25 || x.ratio < 0.75)
    .map((x) => `${categoryName(x.categoryId)}: durează în medie ${x.ratio > 1 ? 'cu' : 'cu'} ${Math.round(Math.abs(x.ratio - 1) * 100)}% ${x.ratio > 1 ? 'mai mult' : 'mai puțin'} decât estimezi (${x.count} sarcini măsurate).`);
}

/* ---------- Amânări ---------- */

export function postponeInsights(d: InsightData, r: Range, now: Date) {
  const tz = d.profile.timezone;
  const ts = live(d.tasks).filter((t) => !t.virtual && t.kind === 'task');
  const postponed = ts.filter((t) => t.postponeCount > 0 && (inRange(taskDate(t, tz), r) || inRange(t.updatedAt.slice(0, 10), r)));
  const quiet = quietProjectIds(d.projects);
  const overdue = ts.filter((t) => !(t.projectId && quiet.has(t.projectId)) && !['done', 'cancelled', 'skipped'].includes(t.status) && ((t.end && Date.parse(t.end) < now.getTime()) || (t.deadline && Date.parse(t.deadline) < now.getTime())));
  return {
    postponedTasks: postponed.length,
    totalPostpones: postponed.reduce((s, t) => s + t.postponeCount, 0),
    overdue: overdue.length,
    recoverMinutes: overdue.reduce((s, t) => s + (t.estimatedMinutes ?? (t.start && t.end ? Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000) : 30)), 0),
    top: [...postponed].sort((a, b) => b.postponeCount - a.postponeCount).slice(0, 5).map((t) => ({ id: t.id, title: t.title, count: t.postponeCount })),
  };
}

/* ---------- Obiceiuri ---------- */

/** Consecvența pe interval: zile reușite ÷ zile cu rezultat cunoscut, mediată pe obiceiuri (fără neînregistrate). */
export function habitInsights(d: InsightData, r: Range, today: LocalDate) {
  const rows = live(d.habits).filter((h) => !h.archived && habitStart(h) <= r.to).map((h) => {
    let ok = 0, known = 0, unlogged = 0;
    for (let day = r.from; day <= r.to && day <= today; day = addDays(day, 1)) {
      if (day < habitStart(h) || isPaused(h, day) || (h.frequency.kind !== 'per_week' && !isScheduled(h, day))) continue;
      const st = dayState(h, day, d.habitLogs, today);
      if (st === 'done') { ok++; known++; } else if (st === 'partial' || st === 'missed') known++; else if (st === 'unlogged') unlogged++;
    }
    const streak = habitStats(h, d.habitLogs, today).streak;
    return { habit: h, consistency: h.frequency.kind === 'per_week' ? null : known ? ok / known : null, done: ok, unlogged, streak };
  });
  const measurable = rows.filter((x) => x.consistency != null);
  return { rows, average: measurable.length ? measurable.reduce((s, x) => s + x.consistency!, 0) / measurable.length : null };
}

/* ---------- Bani ---------- */

export function moneyInsights(d: InsightData, r: Range) {
  const txs = live(d.transactions).filter((t) => t.date >= r.from && t.date <= r.to);
  let income = 0, expense = 0;
  const cats = new Map<string | null, number>();
  for (const t of txs) {
    if (t.type === 'income') income += t.amountMinor;
    else if (t.type === 'expense') { expense += t.amountMinor; cats.set(t.categoryId ?? null, (cats.get(t.categoryId ?? null) ?? 0) + t.amountMinor); }
    else if (t.type === 'refund') {
      const o = d.transactions.find((x) => x.id === t.refundOfId);
      const k = o?.categoryId ?? t.categoryId ?? null;
      expense -= t.amountMinor;
      cats.set(k, (cats.get(k) ?? 0) - t.amountMinor);
    }
  }
  const saved = live(d.savingGoals).reduce((s, g) => s + (g.contributions ?? []).filter((c) => c.date >= r.from && c.date <= r.to).reduce((a, c) => a + c.amountMinor, 0), 0);
  return { income, expense, net: income - expense, saved, byCategory: [...cats].map(([categoryId, amount]) => ({ categoryId, amount })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount), totalSaved: live(d.savingGoals).reduce((s, g) => s + savedAmount(g), 0) };
}

/* ---------- Obiective, proiecte, bucătărie ---------- */

export function planInsights(d: InsightData, today: LocalDate) {
  const data = { links: d.goalLinks, projects: d.projects, milestones: d.milestones, tasks: d.tasks, habits: d.habits, habitLogs: d.habitLogs, today };
  return {
    goals: live(d.goals).filter((g) => g.status === 'active').map((g) => ({ goal: g, progress: goalProgress(g, data, d.profile.timezone) })),
    projects: live(d.projects).filter((p) => p.status === 'active').map((p) => ({ project: p, progress: computeProgress(p, d.milestones, d.tasks).fraction })),
  };
}

export function kitchenInsights(d: InsightData, r: Range) {
  const meals = live(d.meals).filter((m) => m.date >= r.from && m.date <= r.to);
  const cooked = meals.filter((m) => m.prepared);
  const rs = cooked.map((m) => d.recipes.find((x) => x.id === m.recipeId)).filter((x): x is Recipe => !!x);
  const minutes = rs.map((x) => (x.prepMinutes ?? 0) + (x.cookMinutes ?? 0)).filter((x) => x > 0);
  return { planned: meals.length, cooked: cooked.length, distinctRecipes: new Set(rs.map((x) => x.id)).size, avgCookMinutes: minutes.length ? Math.round(minutes.reduce((s, x) => s + x, 0) / minutes.length) : null };
}

/* ---------- Rezumat pentru Milo (fără date sensibile) ---------- */

export function summaryText(d: InsightData, r: Range, prev: Range, now: Date) {
  const today = toLocalDate(now, d.profile.timezone);
  const t = timeInsights(d, r), tp = timeInsights(d, prev);
  const p = postponeInsights(d, r, now);
  const h = habitInsights(d, r, today);
  const m = moneyInsights(d, r), mp = moneyInsights(d, prev);
  const k = kitchenInsights(d, r);
  const cat = (id: string | null) => d.categories.find((c) => c.id === id)?.name ?? 'fără categorie';
  const fcat = (id: string | null) => d.financeCategories.find((c) => c.id === id)?.name ?? 'necategorisit';
  const pl = planInsights(d, today);
  const h2 = (x: number) => `${Math.round(x / 6) / 10}h`;
  return [
    `INTERVAL: ${r.from} – ${r.to} (comparat cu ${prev.from} – ${prev.to}).`,
    `Timp: ${t.doneTasks} sarcini finalizate (înainte ${tp.doneTasks}); planificat ${h2(t.plannedMinutes)} (înainte ${h2(tp.plannedMinutes)}); timp liber ${h2(t.freeMinutes)}. Pe categorii: ${t.byCategory.slice(0, 5).map((c) => `${cat(c.categoryId)} ${h2(c.minutes)}`).join(', ') || '—'}. Durate măsurate la ${t.measuredCount} din ${t.doneCount} sarcini.`,
    `Amânări: ${p.postponedTasks} sarcini amânate (${p.totalPostpones} amânări); ${p.overdue} restante. Top: ${p.top.map((x) => `${x.title} ×${x.count}`).join(', ') || '—'}. Motivele nu sunt cunoscute decât dacă le-a spus.`,
    `Obiceiuri: consecvență medie ${h.average == null ? 'fără date' : Math.round(h.average * 100) + '%'}; ${h.rows.map((x) => `${x.habit.title} ${x.consistency == null ? `${x.done} zile` : Math.round(x.consistency * 100) + '%'}${x.unlogged ? ` (${x.unlogged} zile neînregistrate)` : ''}`).join('; ') || 'niciunul'}.`,
    `Bani: venituri ${m.income / 100} lei, cheltuieli ${m.expense / 100} lei (înainte ${mp.expense / 100}), economisit ${m.saved / 100} lei. Top cheltuieli: ${m.byCategory.slice(0, 4).map((c) => `${fcat(c.categoryId)} ${c.amount / 100}`).join(', ') || '—'}.`,
    `Obiective: ${pl.goals.map((g) => `${g.goal.title} (${g.progress.label})`).join('; ') || '—'}. Proiecte: ${pl.projects.map((x) => `${x.project.title} ${x.progress == null ? 'fără date' : Math.round(x.progress * 100) + '%'}`).join('; ') || '—'}.`,
    k.planned ? `Bucătărie: ${k.cooked}/${k.planned} mese gătite, ${k.distinctRecipes} rețete diferite${k.avgCookMinutes ? `, ~${k.avgCookMinutes} min/masă` : ''}.` : '',
  ].filter(Boolean).join('\n');
}

/** Adună datele pentru un interval (cu aparițiile recurente). `get` = store.all sau echivalentul din UI. */
export function collectInsightData(get: <K extends keyof Collections>(c: K) => Collections[K][], from: LocalDate, to: LocalDate): InsightData {
  return {
    tasks: tasksWithOccurrences(get('tasks'), get('recurrences'), from, to, dayCalendar(get('profile')[0] ?? { workSchedule: [] }, get('dayOverrides'))),
    blocks: get('scheduleBlocks'), categories: get('categories'), habits: get('habits'), habitLogs: get('habitLogs'),
    transactions: get('transactions'), financeCategories: get('financeCategories'), savingGoals: get('savingGoals'),
    goals: get('goals'), goalLinks: get('goalLinks'), projects: get('projects'), milestones: get('milestones'),
    meals: get('mealPlans'), recipes: get('recipes'), profile: get('profile')[0], overlapLinks: get('overlapLinks'),
  };
}
