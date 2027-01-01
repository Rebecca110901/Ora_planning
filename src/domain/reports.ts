/**
 * Rapoarte periodice (spec cap. 17): Weekly Reset (duminică 19:00, săptămâna curentă),
 * Monthly Reset (pe 1, 09:00, luna trecută), Quarterly Review (pe 1 al trimestrului, combinat cu Monthly).
 * Secțiunile sunt calculate; Milo doar le povestește.
 */
import { upcomingObligations } from './finance';
import { habitInsights, moneyInsights, periodRange, planInsights, postponeInsights, previousRange, timeInsights, type InsightData, type PeriodKind, type Range } from './insights';
import { quietProjectIds } from './projects';
import { addDays, toLocalDate } from './time';
import { dayIndicators } from './today';
import type { InboxItem, LocalDate, Obligation, Ritual } from './types';

export type ReportKind = 'week' | 'month' | 'quarter';

export const REPORT_TITLE: Record<ReportKind, string> = { week: 'Weekly Reset.', month: 'Monthly Reset.', quarter: 'Quarterly Review.' };

/** Intervalul raportat: săptămâna curentă (se face duminică seara), luna / trimestrul încheiate. */
export function reportRange(kind: ReportKind, today: LocalDate, weekStartsOn: 0 | 1 = 1): Range {
  if (kind === 'week') return periodRange('week', today, weekStartsOn);
  const cur = periodRange(kind as PeriodKind, today, weekStartsOn);
  return previousRange(kind as PeriodKind, cur, weekStartsOn);
}

/** Intervalul pentru care se pregătește: săptămâna / luna / trimestrul care urmează raportului. */
export function aheadRange(kind: ReportKind, r: Range, weekStartsOn: 0 | 1 = 1): Range {
  return periodRange(kind as PeriodKind, addDays(r.to, 1), weekStartsOn);
}

export function isQuarterStart(date: LocalDate) {
  return date.slice(8) === '01' && ['01', '04', '07', '10'].includes(date.slice(5, 7));
}

export function reportSections(d: InsightData, r: Range, prev: Range, now: Date) {
  const today = toLocalDate(now, d.profile.timezone);
  const t = timeInsights(d, r), tp = timeInsights(d, prev);
  const h = habitInsights(d, r, today), hp = habitInsights(d, prev, today);
  const m = moneyInsights(d, r), mp = moneyInsights(d, prev);
  const p = postponeInsights(d, r, now);
  const plan = planInsights(d, today);
  const measured = h.rows.filter((x) => x.consistency != null).sort((a, b) => b.consistency! - a.consistency!);
  return {
    t, tp, h, hp, m, mp, p, plan,
    bestHabit: measured[0] ?? null,
    weakestHabit: measured.length > 1 && measured[measured.length - 1].consistency! < 0.6 ? measured[measured.length - 1] : null,
    topSpend: m.byCategory[0] ?? null,
  };
}

/** Ce urmează: termene, plăți, Inbox, timp liber — doar fapte, fără planificare automată. */
export function lookAhead(d: InsightData, ahead: Range, obligations: Obligation[], inbox: InboxItem[], today: LocalDate) {
  const quiet = quietProjectIds(d.projects);
  const deadlines = d.tasks.filter((t) => !t.deletedAt && !(t.projectId && quiet.has(t.projectId)) && !t.virtual && t.deadline && !['done', 'cancelled', 'skipped'].includes(t.status))
    .filter((t) => { const dl = t.deadline!.slice(0, 10); return dl >= today && dl <= ahead.to; })
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!));
  const days = Math.round((Date.parse(ahead.to) - Date.parse(today)) / 86400000);
  const payments = upcomingObligations(obligations, today, Math.max(0, days)).filter((o) => (o.direction ?? 'out') === 'out');
  let free = 0, planned = 0, priorities = 0;
  for (let day = ahead.from; day <= ahead.to; day = addDays(day, 1)) {
    const ind = dayIndicators(d.tasks, d.blocks, day, d.profile);
    free += ind.freeMinutes; planned += ind.plannedMinutes; priorities += ind.prioritiesTotal;
  }
  return {
    deadlines, payments,
    paymentsTotal: payments.reduce((s, o) => s + o.amountMinor, 0),
    inboxOpen: inbox.filter((i) => !i.deletedAt && i.status === 'open').length,
    freeMinutes: free, plannedMinutes: planned, priorities,
  };
}

/** Planificarea notificării lunare/trimestriale: pe 1, la ora ritualului (implicit 09:00), combinate. */
export function periodicRitualFor(date: LocalDate, rituals: Ritual[]) {
  if (date.slice(8) !== '01') return null;
  const on = (k: Ritual['kind']) => rituals.find((r) => r.kind === k && r.enabled && !r.deletedAt);
  const monthly = on('monthly');
  const quarterly = isQuarterStart(date) ? on('quarterly') : undefined;
  if (!monthly && !quarterly) return null;
  const time = (monthly ?? quarterly)!.time ?? '09:00';
  if (monthly && quarterly) return { time, title: 'Monthly Reset & Quarterly Review', body: 'Luna și trimestrul s-au încheiat. Vezi ce a mers și ce urmează.', url: '/report?kind=month&quarter=1' };
  if (quarterly) return { time, title: 'Quarterly Review', body: 'Trimestrul s-a încheiat. Vezi ce a mers și ce urmează.', url: '/report?kind=quarter' };
  return { time, title: 'Monthly Reset', body: 'Luna s-a încheiat. Vezi ce a mers și ce urmează luna aceasta.', url: '/report?kind=month' };
}

export function reportInstruction(kind: ReportKind) {
  if (kind === 'week') return 'Scrie Weekly Reset-ul: 3–5 propoziții despre săptămâna aceasta (ce a mers, ce s-a schimbat față de săptămâna trecută) și ce merită pregătit pentru săptămâna care vine, pe baza secțiunii CE URMEAZĂ. Doar propui; nu muți nimic.';
  if (kind === 'month') return 'Scrie Monthly Reset-ul: 3–5 propoziții despre luna încheiată (realizări, obiceiuri, bani comparat cu luna anterioară) și 1–2 intenții concrete pentru luna care începe, pe baza secțiunii CE URMEAZĂ.';
  return 'Scrie Quarterly Review-ul: 4–6 propoziții despre trimestrul încheiat — progresul obiectivelor și proiectelor, tendințele la obiceiuri și bani — și ce merită prioritizat în trimestrul următor.';
}
