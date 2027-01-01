/**
 * Skin Ritual — rutina de îngrijire a tenului.
 *
 * Model:
 * - SkinProduct: fișa unui produs, refolosită în orice rutină (pașii o referă prin id).
 * - SkinSchedule: versiuni ale programului săptămânal, valabile de la o dată → modificările
 *   viitoare nu schimbă istoricul.
 * - SkinDayLog: ce s-a făcut efectiv într-o zi (+ rutina modificată doar pentru acea dată).
 * - SkinSettings: perioade de exfoliere / Recovery Mode și memento-uri.
 * - SkinDiaryEntry: jurnalul tenului (privat; nu ajunge la Milo, în căutare sau în Insights).
 *
 * Avertizările deosebesc siguranța de preferințele personale și nu prezintă orice
 * combinație ca incompatibilitate chimică absolută.
 */
import { newId } from '@/data/ids';
import type { Store } from '@/data/store';
import { addDays, toLocalDate, weekday } from './time';
import type {
  ID, LocalDate, LocalTime, SkinActive, SkinCategory, SkinDayLog, SkinDayTemplate, SkinDiaryEntry, SkinMetric, SkinPeriod,
  SkinPlan, SkinProduct, SkinRoutine, SkinSchedule, SkinSettings, SkinSlot, SkinSlotLog, SkinStep,
} from './types';

/* ---------- Etichete ---------- */

export const SLOT_LABEL: Record<SkinSlot, string> = { morning: 'Morning', evening: 'Evening' };

export const CATEGORY_LABEL: Record<SkinCategory, string> = {
  cleanser: 'Curățare', micellar: 'Demachiere', exfoliant: 'Exfoliere', mask: 'Mască de față', toner: 'Toner', essence: 'Esență', ampoule: 'Fiolă / ser', serum: 'Ser',
  eye: 'Zona ochilor', moisturizer: 'Cremă', sleeping_pack: 'Mască de noapte / cremă', spf: 'Protecție solară', makeup: 'Machiaj', other: 'Altele',
};

export const ACTIVE_LABEL: Record<SkinActive, string> = {
  retinoid: 'Retinoid', exfoliant: 'Exfoliant', azelaic: 'Acid azelaic', vitamin_c: 'Vitamina C', niacinamide: 'Niacinamidă',
  tranexamic: 'Acid tranexamic', arbutin: 'Arbutină', zinc: 'Zinc PCA', ferulic: 'Acid ferulic', vitamin_e: 'Vitamina E',
  hyaluronic: 'Acid hialuronic', peptides: 'Peptide', ceramides: 'Ceramide', centella: 'Centella', caffeine: 'Cafeină', collagen: 'Colagen',
};

export const STATUS_LABEL: Record<SkinProduct['status'], string> = { in_use: 'În utilizare', occasional: 'Ocazional', reserve: 'În rezervă', paused: 'În pauză', finished: 'Terminat', expired: 'Expirat' };

export const METRIC_LABEL: Record<SkinMetric, { title: string; low: string; high: string; higherIsBetter: boolean }> = {
  hydration: { title: 'Hidratare', low: 'deshidratat', high: 'foarte hidratat', higherIsBetter: true },
  sebum: { title: 'Exces de sebum', low: 'deloc', high: 'mult', higherIsBetter: false },
  blemishes: { title: 'Imperfecțiuni', low: 'deloc', high: 'multe', higherIsBetter: false },
  comedones: { title: 'Puncte albe / pori blocați', low: 'deloc', high: 'multe', higherIsBetter: false },
  redness: { title: 'Roșeață', low: 'deloc', high: 'multă', higherIsBetter: false },
  sensitivity: { title: 'Sensibilitate / iritație', low: 'deloc', high: 'mult', higherIsBetter: false },
  comfort: { title: 'Confort', low: 'deloc', high: 'foarte confortabil', higherIsBetter: true },
  texture: { title: 'Textură', low: 'neregulată', high: 'foarte netedă', higherIsBetter: true },
};
export const METRICS = Object.keys(METRIC_LABEL) as SkinMetric[];

/** Ingrediente active potențial iritante (contează pentru „două seri la rând” și Recovery Mode). */
export const IRRITANT: SkinActive[] = ['retinoid', 'exfoliant', 'azelaic'];
const RECOVERY_KEEP: SkinCategory[] = ['cleanser', 'micellar', 'essence', 'ampoule', 'moisturizer', 'sleeping_pack', 'spf'];

/* ---------- Date ---------- */

export interface SkinData {
  products: SkinProduct[];
  schedules: SkinSchedule[];
  routines: SkinRoutine[];
  logs: SkinDayLog[];
  settings: SkinSettings | null;
  diary: SkinDiaryEntry[];
}

export function skinData(get: <K extends 'skinProducts' | 'skinSchedules' | 'skinRoutines' | 'skinDayLogs' | 'skinSettings' | 'skinDiary'>(k: K) => unknown[]): SkinData {
  return {
    products: get('skinProducts') as SkinProduct[],
    schedules: get('skinSchedules') as SkinSchedule[],
    routines: get('skinRoutines') as SkinRoutine[],
    logs: get('skinDayLogs') as SkinDayLog[],
    settings: ((get('skinSettings') as SkinSettings[]).find((s) => !s.deletedAt)) ?? null,
    diary: get('skinDiary') as SkinDiaryEntry[],
  };
}

export const productMap = (products: SkinProduct[]) => new Map(products.map((p) => [p.id, p]));
const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

export function inPeriods(periods: SkinPeriod[] | undefined, date: LocalDate) {
  return (periods ?? []).some((p) => p.from <= date && (p.to == null || date <= p.to));
}

export function scheduleFor(schedules: SkinSchedule[], date: LocalDate): SkinSchedule | null {
  const ss = live(schedules).sort((a, b) => a.validFrom.localeCompare(b.validFrom) || a.createdAt.localeCompare(b.createdAt));
  if (!ss.length) return null;
  let cur = ss[0];
  for (const s of ss) if (s.validFrom <= date) cur = s;
  return cur;
}

export function logFor(logs: SkinDayLog[], date: LocalDate) {
  return live(logs).find((l) => l.date === date) ?? null;
}

const hasActive = (steps: SkinStep[], pm: Map<ID, SkinProduct>, a: SkinActive) => steps.some((s) => pm.get(s.productId)?.actives.includes(a));

/* ---------- Rutina unei zile ---------- */

export type SlotSource = 'template' | 'date' | 'exfoliation' | 'swap' | 'transition' | 'alternate' | 'postponed';

export interface ResolvedSlot {
  steps: SkinStep[];
  source: SlotSource;
  recovery: boolean;
  /** Pașii eliminați de Recovery Mode (pentru transparență). */
  hidden: SkinStep[];
  /** Pași din program lăsați în așteptare (produs neintrodus încă). */
  held: SkinStep[];
}

export interface ResolvedDay {
  date: LocalDate;
  theme: string;
  /** Titlul fiecărei rutine (identice dacă ziua are o singură temă). */
  themes: Record<SkinSlot, string>;
  morning: ResolvedSlot;
  evening: ResolvedSlot;
  exfoliation: boolean;
  recovery: boolean;
}

/** Seara alternativă cade în această zi (fără a ține cont de amânare). */
export function alternateDue(s: SkinSchedule | null, date: LocalDate) {
  const alt = s?.plan?.alternate;
  if (!alt?.anchor || date < alt.anchor || weekday(date) !== alt.weekday) return false;
  if (s!.plan!.transitionUntil && date < s!.plan!.transitionUntil) return false;
  const weeks = Math.round((Date.parse(date) - Date.parse(alt.anchor)) / 86400000) / 7;
  return weeks % Math.max(1, alt.intervalWeeks) === 0;
}

/** Următoarea seară alternativă, începând cu `from`, sărind peste cele amânate. */
export function nextAlternate(d: SkinData, from: LocalDate): LocalDate | null {
  for (let i = 0; i < 400; i++) {
    const date = addDays(from, i);
    if (alternateDue(scheduleFor(d.schedules, date), date) && !d.settings?.postponed?.includes(date)) return date;
  }
  return null;
}

/** Seara „brută” (fără Recovery și fără înlocuirea de după exfoliere). */
function rawEvening(d: SkinData, date: LocalDate): { steps: SkinStep[]; source: SlotSource } {
  const ov = logFor(d.logs, date)?.evening?.steps;
  if (ov) return { steps: ov, source: 'date' };
  const sched = scheduleFor(d.schedules, date);
  const tpl = sched?.days[weekday(date)];
  if (!sched || !tpl) return { steps: [], source: 'template' };
  const until = sched.plan?.transitionUntil;
  if (until && date < until && hasActive(tpl.evening, productMap(d.products), 'exfoliant')) return { steps: sched.hydrationEvening, source: 'transition' };
  if (alternateDue(sched, date)) {
    return d.settings?.postponed?.includes(date) ? { steps: sched.hydrationEvening, source: 'postponed' } : { steps: sched.plan!.alternate!.steps, source: 'alternate' };
  }
  if (tpl.eveningAlt?.length && inPeriods(d.settings?.exfoliation, date)) return { steps: tpl.eveningAlt, source: 'exfoliation' };
  return { steps: tpl.evening, source: 'template' };
}

function recoveryFilter(steps: SkinStep[], pm: Map<ID, SkinProduct>) {
  const keep: SkinStep[] = [];
  const hidden: SkinStep[] = [];
  for (const s of steps) {
    const p = pm.get(s.productId);
    if (p && RECOVERY_KEEP.includes(p.category) && !p.actives.some((a) => IRRITANT.includes(a) || a === 'vitamin_c')) keep.push(s);
    else hidden.push(s);
  }
  return { keep, hidden };
}

export function resolveDay(d: SkinData, date: LocalDate): ResolvedDay {
  const pm = productMap(d.products);
  const sched = scheduleFor(d.schedules, date);
  const tpl: SkinDayTemplate | undefined = sched?.days[weekday(date)];
  const log = logFor(d.logs, date);
  const recovery = inPeriods(d.settings?.recovery, date);
  const exfoliation = inPeriods(d.settings?.exfoliation, date) && !!tpl?.eveningAlt?.length;

  const morningSteps = log?.morning?.steps ?? tpl?.morning ?? [];
  let evening = rawEvening(d, date);
  // După o seară cu exfoliant, retinoidul de a doua zi se înlocuiește cu hidratare.
  if (evening.source !== 'date' && sched && hasActive(evening.steps, pm, 'retinoid') && hasActive(rawEvening(d, addDays(date, -1)).steps, pm, 'exfoliant')) {
    evening = { steps: sched.hydrationEvening, source: 'swap' };
  }
  const waiting = new Set(sched?.plan?.held ?? []);
  const slot = (all: SkinStep[], source: SlotSource): ResolvedSlot => {
    // rutina modificată de mână pentru o dată se respectă întocmai
    const held = source === 'date' ? [] : all.filter((s) => waiting.has(s.productId));
    const steps = held.length ? all.filter((s) => !waiting.has(s.productId)) : all;
    if (!recovery) return { steps, source, recovery: false, hidden: [], held };
    const f = recoveryFilter(steps, pm);
    return { steps: f.keep, source, recovery: true, hidden: f.hidden, held };
  };
  let theme = tpl?.theme ?? '';
  let eveningTheme = tpl?.eveningTheme || theme;
  if (evening.source === 'exfoliation') eveningTheme = `${eveningTheme} · exfoliere`;
  if (evening.source === 'swap') eveningTheme = `${eveningTheme} · hidratare în loc de retinol`;
  if (evening.source === 'transition') eveningTheme = sched?.hydrationTheme || 'Seara de hidratare';
  if (evening.source === 'postponed') eveningTheme = `${eveningTheme} · simplificat`;
  if (evening.source === 'alternate') eveningTheme = sched?.plan?.alternate?.theme || eveningTheme;
  if (!tpl?.eveningTheme) theme = eveningTheme;
  if (recovery) theme = eveningTheme = 'Recovery Mode';
  return {
    date, theme, themes: { morning: theme, evening: eveningTheme }, exfoliation, recovery,
    morning: slot(log?.morning?.steps ? log.morning.steps : morningSteps, log?.morning?.steps ? 'date' : 'template'),
    evening: slot(evening.steps, evening.source),
  };
}

/* ---------- Progres ---------- */

export interface SlotProgress { required: number; handled: number; done: number; optionalDone: number; total: number; value: number; complete: boolean; started: boolean }

/** Pașii opționali nu împiedică finalizarea; un pas omis explicit contează ca „rezolvat”. */
export function slotProgress(steps: SkinStep[], log: SkinSlotLog | null | undefined): SlotProgress {
  const done = new Set(log?.done ?? []);
  const skipped = new Set(log?.skipped ?? []);
  const req = steps.filter((s) => !s.optional);
  const handled = req.filter((s) => done.has(s.id) || skipped.has(s.id)).length;
  const doneN = steps.filter((s) => done.has(s.id)).length;
  const optionalDone = steps.filter((s) => s.optional && done.has(s.id)).length;
  const complete = steps.length > 0 && doneN > 0 && handled === req.length;
  return {
    required: req.length, handled, done: doneN, optionalDone, total: steps.length,
    value: req.length ? handled / req.length : doneN > 0 ? 1 : 0, complete, started: doneN > 0 || skipped.size > 0,
  };
}

export function dayProgress(d: SkinData, date: LocalDate) {
  const r = resolveDay(d, date);
  const log = logFor(d.logs, date);
  const m = slotProgress(r.morning.steps, log?.morning);
  const e = slotProgress(r.evening.steps, log?.evening);
  return { resolved: r, morning: m, evening: e, completeSlots: Number(m.complete) + Number(e.complete) };
}

/** Rutina potrivită acum: dimineața până la 15:00 (dacă nu e terminată), apoi seara. */
export function currentSlot(d: SkinData, date: LocalDate, time: LocalTime): SkinSlot {
  const p = dayProgress(d, date);
  if (time < '15:00' && !p.morning.complete) return 'morning';
  return 'evening';
}

/* ---------- Avertizări ---------- */

export type WarningLevel = 'safety' | 'caution' | 'preference' | 'info';
export const LEVEL_LABEL: Record<WarningLevel, string> = { safety: 'Siguranță', caution: 'Atenție', preference: 'Preferința ta', info: 'De știut' };

export interface SkinWarning { level: WarningLevel; text: string; key: string }

/** Avertizări pentru o singură rutină (dimineață sau seară). */
export function checkRoutine(slot: SkinSlot, steps: SkinStep[], products: SkinProduct[]): SkinWarning[] {
  const pm = productMap(products);
  const ps = steps.map((s) => pm.get(s.productId)).filter((p): p is SkinProduct => !!p);
  const out: SkinWarning[] = [];
  const retinoids = ps.filter((p) => p.actives.includes('retinoid'));
  if (slot === 'morning' && retinoids.length) {
    out.push({ level: 'safety', key: 'retinoid-morning', text: `${retinoids.map((p) => p.name).join(', ')}: retinoizii se folosesc doar seara.` });
  }
  if (retinoids.length > 1) {
    out.push({ level: 'safety', key: 'two-retinoids', text: `${retinoids.map((p) => p.name).join(' și ')} nu se folosesc împreună — sunt alternative, alege unul singur.` });
  }
  const exf = ps.filter((p) => p.actives.includes('exfoliant'));
  if (exf.length > 1) out.push({ level: 'safety', key: 'two-exfoliants', text: `${exf.map((p) => p.name).join(' și ')}: un singur exfoliant pe seară.` });
  for (const p of ps.filter((x) => x.status === 'paused')) out.push({ level: 'caution', key: `paused-${p.id}`, text: `${p.name} e în pauză.` });
  const strong = ps.filter((p) => p.actives.includes('retinoid') || p.actives.includes('azelaic'));
  if (exf.length && strong.length) {
    out.push({ level: 'safety', key: 'exfoliant-stack', text: `${exf[0].name} nu se suprapune cu ${strong.map((p) => p.name).join(', ')} în rutina inițială.` });
  }
  if (slot === 'morning') {
    const spfIdx = ps.findIndex((p) => p.category === 'spf');
    if (spfIdx === -1 && ps.length) out.push({ level: 'caution', key: 'no-spf', text: 'Rutina de dimineață nu are SPF.' });
    else if (spfIdx >= 0 && ps.slice(spfIdx + 1).some((p) => p.category !== 'makeup')) {
      out.push({ level: 'caution', key: 'spf-last', text: 'SPF-ul ar trebui să fie ultimul pas de îngrijire dimineața, înainte de machiaj.' });
    }
    const med = ps.filter((p) => /medicube/i.test(p.brand ?? '') || p.preferredSlot === 'evening');
    if (med.length) out.push({ level: 'preference', key: 'evening-pref', text: `${med.map((p) => p.name).join(', ')}: preferi să le folosești seara.` });
  }
  return out;
}

/** Avertizări pe o săptămână: seri consecutive cu tratamente potențial iritante. */
export function checkWeek(d: SkinData, from: LocalDate): SkinWarning[] {
  const pm = productMap(d.products);
  const out: SkinWarning[] = [];
  const irritating = (date: LocalDate) => resolveDay(d, date).evening.steps.map((s) => pm.get(s.productId)).filter((p) => p?.actives.some((a) => IRRITANT.includes(a))).map((p) => p!.name);
  for (let i = 0; i < 7; i++) {
    const a = addDays(from, i), b = addDays(from, i + 1);
    const ia = irritating(a), ib = irritating(b);
    if (ia.length && ib.length) out.push({ level: 'caution', key: `consecutive-${a}`, text: `Două seri la rând cu tratamente potențial iritante (${DAY_SHORT[weekday(a)]}: ${ia.join(', ')}; ${DAY_SHORT[weekday(b)]}: ${ib.join(', ')}).` });
  }
  return out;
}

/** Note de context (nu blochează nimic). */
export function productNotes(p: SkinProduct, products: SkinProduct[]): SkinWarning[] {
  const out: SkinWarning[] = [];
  if (p.actives.includes('retinoid')) {
    out.push({ level: 'safety', key: 'retinoid-pregnancy', text: 'Retinoizii se evită în sarcină sau când se planifică o sarcină.' });
    out.push({ level: 'safety', key: 'retinoid-evening', text: 'Se folosește doar seara.' });
  }
  const alt = p.alternativeOf ? products.find((x) => x.id === p.alternativeOf) : products.find((x) => x.alternativeOf === p.id);
  if (alt) out.push({ level: 'info', key: 'alternative', text: `Alternativă la ${alt.name} — nu se folosesc împreună.` });
  if (p.actives.includes('exfoliant')) out.push({ level: 'caution', key: 'exfoliant', text: 'Introdu-l treptat; nu se suprapune cu retinoizii sau acidul azelaic în rutina inițială.' });
  if (p.status === 'paused') out.push({ level: 'caution', key: 'paused', text: 'În pauză — nu îl folosi deocamdată.' });
  if (p.status === 'occasional') out.push({ level: 'info', key: 'occasional', text: 'Utilizare ocazională — nu are o zi fixă în program.' });
  if (p.category === 'spf') out.push({ level: 'info', key: 'spf', text: 'Ultimul pas de îngrijire dimineața, înainte de machiaj.' });
  if (p.preferredSlot === 'evening') out.push({ level: 'preference', key: 'pref-evening', text: 'Preferi să o folosești seara.' });
  if (p.seedKey === 'purito_ceramide') out.push({ level: 'preference', key: 'main-cream', text: 'Crema ta hidratantă principală.' });
  return out;
}

/** Sugestii pentru o anumită seară (ex. Medicube Deep Vita C joi, dacă pielea e calmă). */
export function suggestionsFor(d: SkinData, date: LocalDate, slot: SkinSlot): { text: string; replace: ID; withProduct: ID }[] {
  if (slot !== 'evening' || weekday(date) !== 4) return [];
  const vitc = d.products.find((p) => p.seedKey === 'medicube_vitc' && !p.deletedAt && p.status === 'in_use');
  const jelly = d.products.find((p) => p.seedKey === 'medicube_collagen');
  if (!vitc || !jelly) return [];
  const r = resolveDay(d, date);
  if (r.recovery || !r.evening.steps.some((s) => s.productId === jelly.id)) return [];
  return [{ text: `Dacă pielea e calmă, poți folosi ${vitc.name} în loc de ${jelly.name} în seara asta.`, replace: jelly.id, withProduct: vitc.id }];
}

export function expiryInfo(p: SkinProduct, today: LocalDate): { date: LocalDate; daysLeft: number } | null {
  if (!p.openedOn || !p.paoMonths) return null;
  const [y, m, dd] = p.openedOn.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + p.paoMonths, dd));
  const date = dt.toISOString().slice(0, 10);
  return { date, daysLeft: Math.round((Date.parse(date) - Date.parse(today)) / 86400000) };
}

/* ---------- Statistici (fără penalizări) ---------- */

/** Prima zi cu Skin Ritual (zilele dinainte nu intră în statistici). */
export function skinStart(d: SkinData, tz: string): LocalDate | null {
  if (!d.settings) return null;
  const first = [d.settings.createdAt, ...live(d.logs).map((l) => `${l.date}T12:00:00Z`)].sort()[0];
  return first.length === 10 ? first : toLocalDate(first, tz);
}

export function rangeStats(d: SkinData, from: LocalDate, to: LocalDate, today: LocalDate, since: LocalDate | null = null) {
  let morning = 0, evening = 0, morningSlots = 0, eveningSlots = 0, completeDays = 0;
  const days: { date: LocalDate; morning: boolean; evening: boolean }[] = [];
  const pm = productMap(d.products);
  const actives = new Map<SkinActive, number>();
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (date > today) break;
    if (since && date < since) continue;
    const p = dayProgress(d, date);
    const log = logFor(d.logs, date);
    morningSlots += Number(p.resolved.morning.steps.length > 0);
    eveningSlots += Number(p.resolved.evening.steps.length > 0);
    morning += Number(p.morning.complete);
    evening += Number(p.evening.complete);
    if (p.morning.complete && p.evening.complete) completeDays++;
    days.push({ date, morning: p.morning.complete, evening: p.evening.complete });
    for (const [steps, sl] of [[p.resolved.morning.steps, log?.morning], [p.resolved.evening.steps, log?.evening]] as const) {
      const done = new Set(sl?.done ?? []);
      for (const s of steps) if (done.has(s.id)) for (const a of pm.get(s.productId)?.actives ?? []) actives.set(a, (actives.get(a) ?? 0) + 1);
    }
  }
  const slots = morningSlots + eveningSlots;
  return {
    morning, evening, slots, morningSlots, eveningSlots, completeDays, days,
    rate: slots ? (morning + evening) / slots : null,
    actives: [...actives].map(([active, count]) => ({ active, count })).sort((a, b) => b.count - a.count),
  };
}

/** Media scorurilor din jurnal pe săptămâni sau luni. */
export function diaryTrend(entries: SkinDiaryEntry[], from: LocalDate, to: LocalDate, by: 'week' | 'month', weekStartsOn: 0 | 1 = 1) {
  const buckets = new Map<string, { key: string; n: number; sums: Partial<Record<SkinMetric, { s: number; n: number }>> }>();
  for (const e of live(entries).filter((e) => e.date >= from && e.date <= to)) {
    const key = by === 'month' ? e.date.slice(0, 7) : addDays(e.date, -((weekday(e.date) - weekStartsOn + 7) % 7));
    const b = buckets.get(key) ?? { key, n: 0, sums: {} };
    b.n++;
    for (const m of METRICS) {
      const v = e.scores[m];
      if (v == null) continue;
      const cur = b.sums[m] ?? { s: 0, n: 0 };
      b.sums[m] = { s: cur.s + v, n: cur.n + 1 };
    }
    buckets.set(key, b);
  }
  return [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)).map((b) => ({
    key: b.key, entries: b.n,
    avg: Object.fromEntries(METRICS.map((m) => [m, b.sums[m] ? Math.round((b.sums[m]!.s / b.sums[m]!.n) * 10) / 10 : null])) as Record<SkinMetric, number | null>,
  }));
}

/* ---------- Memento-uri și rezumat ---------- */

export function skinReminderItems(d: SkinData, dates: LocalDate[]) {
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string }[] = [];
  const rem = d.settings?.reminders;
  if (!rem || !d.schedules.length) return out;
  for (const date of dates) {
    const p = dayProgress(d, date);
    if (rem.morning && p.resolved.morning.steps.length && !p.morning.complete) out.push({ key: `skin:morning:${date}:${rem.morning}`, date, time: rem.morning, title: 'Skin Ritual · Morning', body: p.resolved.themes.morning || 'Rutina de dimineață', url: '/skin?slot=morning' });
    if (rem.evening && p.resolved.evening.steps.length && !p.evening.complete) out.push({ key: `skin:evening:${date}:${rem.evening}`, date, time: rem.evening, title: 'Skin Ritual · Evening', body: p.resolved.themes.evening || 'Rutina de seară', url: '/skin?slot=evening' });
  }
  return out;
}

/** Un rând discret pentru Evening Review (fără pașii rutinei, fără jurnal). */
export function skinSummaryLine(d: SkinData, date: LocalDate) {
  if (!d.schedules.length) return '';
  const p = dayProgress(d, date);
  const fmt = (x: SlotProgress) => (x.complete ? 'făcută' : x.started ? `${x.handled} din ${x.required} pași` : 'neînregistrată');
  return `SKIN RITUAL AZI (doar o mențiune scurtă, opțională, fără judecată): dimineața ${fmt(p.morning)}, seara ${fmt(p.evening)}.`;
}

/* ---------- Operații ---------- */

const cloneSteps = (steps: SkinStep[]) => steps.map((s) => ({ ...s, id: newId() }));

async function patchLog(store: Store, date: LocalDate, slot: SkinSlot, fn: (l: SkinSlotLog) => SkinSlotLog, description: string) {
  const log = store.all('skinDayLogs').find((l) => l.date === date);
  const cur: SkinSlotLog = log?.[slot] ?? { done: [], skipped: [] };
  const next = fn({ ...cur, done: [...(cur.done ?? [])], skipped: [...(cur.skipped ?? [])] });
  if (log) {
    await store.commit({ actor: 'user', kind: 'skin.log', description, ops: [{ type: 'patch', collection: 'skinDayLogs', id: log.id, changes: { [slot]: next } }] });
  } else {
    const rec: SkinDayLog = { ...store.base('manual'), date, [slot]: next };
    await store.commit({ actor: 'user', kind: 'skin.log', description, ops: [{ type: 'put', collection: 'skinDayLogs', record: rec }] });
  }
}

export function toggleStep(store: Store, date: LocalDate, slot: SkinSlot, stepId: ID) {
  return patchLog(store, date, slot, (l) => {
    const on = l.done.includes(stepId);
    return { ...l, done: on ? l.done.filter((x) => x !== stepId) : [...l.done, stepId], skipped: l.skipped.filter((x) => x !== stepId) };
  }, 'Skin Ritual: pas bifat');
}

export function skipStep(store: Store, date: LocalDate, slot: SkinSlot, stepId: ID) {
  return patchLog(store, date, slot, (l) => {
    const on = l.skipped.includes(stepId);
    return { ...l, skipped: on ? l.skipped.filter((x) => x !== stepId) : [...l.skipped, stepId], done: l.done.filter((x) => x !== stepId) };
  }, 'Skin Ritual: pas omis');
}

/** Toată rutina bifată (pașii opționali rămân cum erau). */
export function completeSlot(store: Store, date: LocalDate, slot: SkinSlot, steps: SkinStep[]) {
  return patchLog(store, date, slot, (l) => {
    const done = new Set(l.done);
    for (const s of steps) if (!s.optional && !l.skipped.includes(s.id)) done.add(s.id);
    return { ...l, done: [...done] };
  }, 'Skin Ritual: rutină finalizată');
}

/** Rutina modificată doar pentru o dată (null = revine la program). Bifele pașilor păstrați rămân. */
export function setDayOverride(store: Store, date: LocalDate, slot: SkinSlot, steps: SkinStep[] | null) {
  return patchLog(store, date, slot, (l) => {
    const ids = new Set((steps ?? []).map((s) => s.id));
    return steps ? { ...l, steps, done: l.done.filter((x) => ids.has(x)), skipped: l.skipped.filter((x) => ids.has(x)) } : { ...l, steps: null };
  }, steps ? 'Skin Ritual: rutina zilei modificată' : 'Skin Ritual: rutina zilei readusă la program');
}

/** Copiază rutina (dimineață + seară) a unei zile către altă dată, doar pentru acea dată. */
export async function copyDay(store: Store, d: SkinData, from: LocalDate, to: LocalDate) {
  const r = resolveDay(d, from);
  await setDayOverride(store, to, 'morning', cloneSteps(r.morning.steps));
  await setDayOverride(store, to, 'evening', cloneSteps(r.evening.steps));
}

export function replaceInSteps(steps: SkinStep[], productId: ID, withProduct: ID) {
  return steps.map((s) => (s.productId === productId ? { ...s, productId: withProduct } : s));
}

type ScheduleBody = Pick<SkinSchedule, 'days' | 'hydrationEvening' | 'hydrationTheme' | 'plan'>;

/** Modifică programul săptămânal începând de azi (istoricul folosește versiunea anterioară). */
export async function updateSchedule(store: Store, d: SkinData, today: LocalDate, fn: (s: ScheduleBody) => ScheduleBody, description: string) {
  const cur = scheduleFor(d.schedules, today);
  if (!cur) throw new Error('Programul nu e încă creat.');
  const next = fn({ days: cur.days.map((x) => ({ ...x })), hydrationEvening: cur.hydrationEvening, hydrationTheme: cur.hydrationTheme ?? null, plan: cur.plan ?? null });
  if (cur.validFrom === today) {
    await store.commit({ actor: 'user', kind: 'skin.schedule', description, ops: [{ type: 'patch', collection: 'skinSchedules', id: cur.id, changes: next }] });
  } else {
    const rec: SkinSchedule = { ...store.base('manual'), validFrom: today, ...next };
    await store.commit({ actor: 'user', kind: 'skin.schedule', description, ops: [{ type: 'put', collection: 'skinSchedules', record: rec }] });
  }
}

export type TemplatePart = 'morning' | 'evening' | 'eveningAlt' | 'hydration' | 'alternate';

export function setTemplateSteps(store: Store, d: SkinData, today: LocalDate, wd: number, part: TemplatePart, steps: SkinStep[]) {
  return updateSchedule(store, d, today, (s) => {
    if (part === 'hydration') return { ...s, hydrationEvening: steps };
    if (part === 'alternate') return s.plan?.alternate ? { ...s, plan: { ...s.plan, alternate: { ...s.plan.alternate, steps } } } : s;
    const days = [...s.days];
    days[wd] = { ...days[wd], [part]: steps };
    return { ...s, days };
  }, `Skin Ritual: program ${DAY_LONG[wd]} modificat`);
}

export function setTemplateTheme(store: Store, d: SkinData, today: LocalDate, wd: number, theme: string, evening?: string | null) {
  return updateSchedule(store, d, today, (s) => {
    const days = [...s.days];
    days[wd] = { ...days[wd], theme: theme.trim() || days[wd].theme, eveningTheme: evening?.trim() || days[wd].eveningTheme };
    return { ...s, days };
  }, `Skin Ritual: tema zilei de ${DAY_LONG[wd]}`);
}

export function copyTemplateDay(store: Store, d: SkinData, today: LocalDate, fromWd: number, toWd: number) {
  return updateSchedule(store, d, today, (s) => {
    const src = s.days[fromWd];
    const days = [...s.days];
    days[toWd] = { theme: src.theme, eveningTheme: src.eveningTheme ?? null, morning: cloneSteps(src.morning), evening: cloneSteps(src.evening), eveningAlt: src.eveningAlt ? cloneSteps(src.eveningAlt) : null };
    return { ...s, days };
  }, `Skin Ritual: ${DAY_LONG[fromWd]} copiat în ${DAY_LONG[toWd]}`);
}

function updatePlan(store: Store, d: SkinData, today: LocalDate, fn: (p: SkinPlan) => SkinPlan, description: string) {
  return updateSchedule(store, d, today, (s) => {
    if (!s.plan) throw new Error('Programul curent nu are un plan importat.');
    return { ...s, plan: fn(s.plan) };
  }, description);
}

/** Alege prima seară alternativă (ex. Sunday Spa); de acolo alternează singură. */
export function setAlternateAnchor(store: Store, d: SkinData, today: LocalDate, anchor: LocalDate) {
  const alt = scheduleFor(d.schedules, today)?.plan?.alternate;
  if (alt && weekday(anchor) !== alt.weekday) throw new Error(`Data trebuie să fie ${DAY_LONG[alt.weekday]}.`);
  return updatePlan(store, d, today, (p) => ({ ...p, alternate: p.alternate ? { ...p.alternate, anchor } : null }), 'Skin Ritual: data măștii');
}

/** Amână (sau reactivează) seara alternativă dintr-o dată; ritmul de două săptămâni nu se schimbă. */
export async function setPostponed(store: Store, date: LocalDate, on: boolean) {
  const st = store.all('skinSettings')[0];
  if (!st) return;
  const rest = (st.postponed ?? []).filter((x) => x !== date);
  await store.commit({ actor: 'user', kind: 'skin.settings', description: on ? 'Skin Ritual: masca amânată' : 'Skin Ritual: masca readusă în program', ops: [{ type: 'patch', collection: 'skinSettings', id: st.id, changes: { postponed: on ? [...rest, date].sort() : rest } }] });
}

/** Prelungește acomodarea cu un număr de zile (de la data actuală sau de azi, dacă s-a încheiat). */
export function extendTransition(store: Store, d: SkinData, today: LocalDate, days = 7) {
  return updatePlan(store, d, today, (p) => ({ ...p, transitionUntil: addDays(p.transitionUntil && p.transitionUntil > today ? p.transitionUntil : today, days) }), 'Skin Ritual: acomodare prelungită');
}

/** Pune un produs din program în așteptare sau îl reintroduce, de azi înainte. */
export function setHeld(store: Store, d: SkinData, today: LocalDate, productId: ID, on: boolean) {
  return updatePlan(store, d, today, (p) => ({ ...p, held: on ? [...new Set([...p.held, productId])] : p.held.filter((x) => x !== productId) }), on ? 'Skin Ritual: produs în așteptare' : 'Skin Ritual: produs reintrodus');
}

/** Prima seară cu exfoliant după acomodare (null dacă programul nu are). */
export function firstExfoliantEvening(d: SkinData, from: LocalDate): LocalDate | null {
  const pm = productMap(d.products);
  for (let i = 0; i < 60; i++) {
    const date = addDays(from, i);
    if (hasActive(rawEvening(d, date).steps, pm, 'exfoliant')) return date;
  }
  return null;
}

/** Când e următoarea fotografie recomandată de plan. */
export function nextPhotoOn(d: SkinData, today: LocalDate): LocalDate | null {
  const plan = scheduleFor(d.schedules, today)?.plan;
  if (!plan?.photoIntervalDays) return null;
  const last = live(d.diary).filter((e) => e.photos.length && e.date >= plan.startedOn).map((e) => e.date).sort().pop();
  return last ? addDays(last, plan.photoIntervalDays) : plan.startedOn;
}

async function setPeriod(store: Store, key: 'exfoliation' | 'recovery', on: boolean, today: LocalDate) {
  const st = store.all('skinSettings')[0];
  if (!st) return;
  const periods = [...(st[key] ?? [])];
  const openIdx = periods.findIndex((p) => p.to == null || p.to >= today);
  if (on && openIdx === -1) periods.push({ from: today, to: null });
  if (!on && openIdx >= 0) {
    const p = periods[openIdx];
    if (p.from >= today) periods.splice(openIdx, 1);
    else periods[openIdx] = { ...p, to: addDays(today, -1) };
  }
  await store.commit({ actor: 'user', kind: 'skin.settings', description: key === 'recovery' ? (on ? 'Recovery Mode pornit' : 'Recovery Mode oprit') : on ? 'Exfolierea de duminică activată' : 'Exfolierea de duminică oprită', ops: [{ type: 'patch', collection: 'skinSettings', id: st.id, changes: { [key]: periods } }] });
}
export const setExfoliation = (store: Store, on: boolean, today: LocalDate) => setPeriod(store, 'exfoliation', on, today);
export const setRecovery = (store: Store, on: boolean, today: LocalDate) => setPeriod(store, 'recovery', on, today);

export async function setReminders(store: Store, reminders: SkinSettings['reminders']) {
  const st = store.all('skinSettings')[0];
  if (!st) return;
  await store.commit({ actor: 'user', kind: 'skin.settings', description: 'Memento-uri Skin Ritual', ops: [{ type: 'patch', collection: 'skinSettings', id: st.id, changes: { reminders } }] });
}

export async function saveRoutine(store: Store, input: { name: string; slot: SkinSlot; steps: SkinStep[] }, id?: ID) {
  const name = input.name.trim();
  if (!name) throw new Error('Dă-i un nume rutinei.');
  if (id) {
    await store.commit({ actor: 'user', kind: 'skin.routine', description: `Rutina „${name}” modificată`, ops: [{ type: 'patch', collection: 'skinRoutines', id, changes: { name, slot: input.slot, steps: input.steps } }] });
    return id;
  }
  const rec: SkinRoutine = { ...store.base('manual'), name, slot: input.slot, steps: cloneSteps(input.steps) };
  await store.commit({ actor: 'user', kind: 'skin.routine', description: `Rutină salvată: ${name}`, ops: [{ type: 'put', collection: 'skinRoutines', record: rec }] });
  return rec.id;
}

export function deleteRoutine(store: Store, r: SkinRoutine) {
  return store.commit({ actor: 'user', kind: 'skin.routine', description: `Rutina „${r.name}” ștearsă`, ops: [{ type: 'delete', collection: 'skinRoutines', id: r.id }] });
}

export const routineStepsCopy = (r: SkinRoutine) => cloneSteps(r.steps);

/* ---------- Produse ---------- */

export type ProductDraft = Omit<SkinProduct, keyof import('./types').BaseEntity>;

export function validateProduct(p: ProductDraft) {
  if (!p.name.trim()) return 'Numele produsului e obligatoriu.';
  if (p.paoMonths != null && (!Number.isFinite(p.paoMonths) || p.paoMonths < 1 || p.paoMonths > 60)) return 'Perioada după deschidere trebuie să fie între 1 și 60 de luni.';
  if (p.openedOn && !/^\d{4}-\d{2}-\d{2}$/.test(p.openedOn)) return 'Data deschiderii nu e validă.';
  return null;
}

export async function saveProduct(store: Store, draft: ProductDraft, id?: ID) {
  const err = validateProduct(draft);
  if (err) throw new Error(err);
  const clean = { ...draft, name: draft.name.trim(), brand: draft.brand?.trim() || null };
  if (id) {
    await store.commit({ actor: 'user', kind: 'skin.product', description: `Produs modificat: ${clean.name}`, ops: [{ type: 'patch', collection: 'skinProducts', id, changes: clean }] });
    return id;
  }
  const rec: SkinProduct = { ...store.base('manual'), ...clean };
  await store.commit({ actor: 'user', kind: 'skin.product', description: `Produs nou: ${clean.name}`, ops: [{ type: 'put', collection: 'skinProducts', record: rec }] });
  return rec.id;
}

/** Schimbă doar imaginea produsului; restul fișei, statusul și istoricul rămân. */
export function setProductImage(store: Store, id: ID, changes: Pick<SkinProduct, 'photo'> | Pick<SkinProduct, 'illustration'> | Pick<SkinProduct, 'photo' | 'illustration'>) {
  return store.commit({ actor: 'user', kind: 'skin.product', description: 'Skin Ritual: imaginea produsului', ops: [{ type: 'patch', collection: 'skinProducts', id, changes }] });
}

/** Unde e folosit un produs în programul curent / viitor și în rutinele salvate. */
export function productUsage(d: SkinData, productId: ID, today: LocalDate) {
  const cur = scheduleFor(d.schedules, today);
  const where: string[] = [];
  cur?.days.forEach((day, wd) => {
    if (day.morning.some((s) => s.productId === productId)) where.push(`${DAY_LONG[wd]} dimineața`);
    if (day.evening.some((s) => s.productId === productId)) where.push(`${DAY_LONG[wd]} seara`);
    if (day.eveningAlt?.some((s) => s.productId === productId)) where.push(`${DAY_LONG[wd]} seara (exfoliere)`);
  });
  if (cur?.plan?.alternate?.steps.some((s) => s.productId === productId)) where.push(cur.plan.alternate.theme);
  if (cur?.plan && cur.hydrationEvening.some((s) => s.productId === productId)) where.push(cur.hydrationTheme || 'seara de hidratare');
  for (const r of live(d.routines)) if (r.steps.some((s) => s.productId === productId)) where.push(`rutina „${r.name}”`);
  return where;
}

/** Ștergerea e permisă doar dacă produsul nu mai e în program (altfel: marchează-l „terminat”). */
export async function deleteProduct(store: Store, d: SkinData, p: SkinProduct, today: LocalDate) {
  const used = productUsage(d, p.id, today);
  if (used.length) throw new Error(`Produsul e încă în program (${used.slice(0, 3).join(', ')}${used.length > 3 ? '…' : ''}). Înlocuiește-l mai întâi sau marchează-l „terminat”.`);
  await store.commit({ actor: 'user', kind: 'skin.product', description: `Produs șters: ${p.name}`, ops: [{ type: 'delete', collection: 'skinProducts', id: p.id }] });
}

/** Înlocuiește un produs cu altul în programul de acum înainte (istoricul rămâne). */
export function replaceProductInSchedule(store: Store, d: SkinData, today: LocalDate, productId: ID, withProduct: ID) {
  return updateSchedule(store, d, today, (s) => ({
    ...s,
    days: s.days.map((day) => ({ ...day, morning: replaceInSteps(day.morning, productId, withProduct), evening: replaceInSteps(day.evening, productId, withProduct), eveningAlt: day.eveningAlt ? replaceInSteps(day.eveningAlt, productId, withProduct) : day.eveningAlt })),
    hydrationEvening: replaceInSteps(s.hydrationEvening, productId, withProduct),
    plan: s.plan?.alternate ? { ...s.plan, alternate: { ...s.plan.alternate, steps: replaceInSteps(s.plan.alternate.steps, productId, withProduct) } } : s.plan,
  }), 'Skin Ritual: produs înlocuit în program');
}

/* ---------- Jurnal ---------- */

export async function saveDiaryEntry(store: Store, date: LocalDate, input: { photos: SkinDiaryEntry['photos']; scores: SkinDiaryEntry['scores']; notes?: string | null }) {
  for (const v of Object.values(input.scores)) if (v != null && (!Number.isInteger(v) || v < 1 || v > 5)) throw new Error('Scorurile sunt de la 1 la 5.');
  const cur = store.all('skinDiary').find((e) => e.date === date);
  // descrierea e neutră: jurnalul tenului e privat
  if (cur) {
    await store.commit({ actor: 'user', kind: 'skin.diary', description: 'Skin Diary actualizat', ops: [{ type: 'patch', collection: 'skinDiary', id: cur.id, changes: { photos: input.photos, scores: input.scores, notes: input.notes ?? null } }] });
    return cur.id;
  }
  const rec: SkinDiaryEntry = { ...store.base('manual'), date, photos: input.photos, scores: input.scores, notes: input.notes ?? null };
  await store.commit({ actor: 'user', kind: 'skin.diary', description: 'Skin Diary actualizat', ops: [{ type: 'put', collection: 'skinDiary', record: rec }] });
  return rec.id;
}

export function deleteDiaryEntry(store: Store, e: SkinDiaryEntry) {
  return store.commit({ actor: 'user', kind: 'skin.diary', description: 'Intrare din Skin Diary ștearsă', ops: [{ type: 'delete', collection: 'skinDiary', id: e.id, hard: true }] });
}

/* ---------- Zile ---------- */

export const DAY_SHORT = ['Dum', 'Lun', 'Mar', 'Mie', 'Joi', 'Vin', 'Sâm'];
export const DAY_LONG = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];

/* ---------- Date inițiale ---------- */

type Seed = Omit<ProductDraft, 'status' | 'actives'> & { key: string; status?: SkinProduct['status']; actives?: SkinActive[]; alt?: string };

export const SEED_PRODUCTS: Seed[] = [
  { key: 'centella', name: 'Madagascar Centella Ampoule', brand: 'SKIN1004', category: 'ampoule', actives: ['centella'], activesText: 'Centella asiatica', benefits: 'Calmare și hidratare.', usage: 'Pe pielea curată, apoi bate ușor cu degetele până se absoarbe.', amount: '2–3 picături', notes: 'Varianta aurie.' },
  { key: 'poremizing_ampoule', name: 'Poremizing Fresh Ampoule', brand: 'SKIN1004', category: 'ampoule', benefits: 'Pori și sebum.', usage: 'Pe pielea curată, pe toată fața.', amount: '2–3 picături', notes: 'Varianta roz.' },
  { key: 'poremizing_toner', name: 'Poremizing Clear Toner', brand: 'SKIN1004', category: 'toner', actives: ['exfoliant'], benefits: 'Exfoliere blândă, pori.', usage: 'Pe o dischetă de bumbac, pe pielea curată. Introdu-l treptat.', amount: 'O dischetă îmbibată', notes: 'Varianta roz, exfoliant.' },
  { key: 'cerave_retinol', name: 'Resurfacing Retinol Serum', brand: 'CeraVe', category: 'serum', actives: ['retinoid'], benefits: 'Textură și urme post-acneice.', usage: 'Doar seara, pe pielea complet uscată; evită conturul ochilor și colțurile nasului.', amount: 'Cât un bob de mazăre', preferredSlot: 'evening' },
  { key: 'sereskin_brighten', name: 'Brighten Rich Serum', brand: 'Sereskin', category: 'serum', actives: ['azelaic', 'arbutin', 'zinc'], activesText: 'Acid azelaic 8%, arbutină 1%, zinc PCA 1%', benefits: 'Luminozitate, pete, imperfecțiuni.', usage: 'Strat subțire pe pielea curată.', amount: '2–3 picături' },
  { key: 'sereskin_glow', name: 'Glow Rich Serum', brand: 'Sereskin', category: 'serum', actives: ['vitamin_c', 'ferulic', 'vitamin_e'], activesText: 'Vitamina C 10%, acid ferulic 1%, vitamina E 1%', benefits: 'Luminozitate, protecție antioxidantă.', usage: 'Dimineața, pe pielea curată, înainte de cremă și SPF.', amount: '3–4 picături' },
  { key: 'purito_retinal', name: 'TXA 6 Niacinamide 10 Retinal Serum', brand: 'Purito', category: 'serum', actives: ['tranexamic', 'niacinamide', 'retinoid'], activesText: 'Acid tranexamic 6%, niacinamidă 10%, retinal', benefits: 'Pete, textură.', usage: 'Doar seara, în locul CeraVe Retinol (nu împreună).', amount: 'Cât un bob de mazăre', status: 'reserve', preferredSlot: 'evening', alt: 'cerave_retinol' },
  { key: 'isntree_ha', name: 'Hyaluronic Acid Water Essence', brand: 'Isntree', category: 'essence', actives: ['hyaluronic'], benefits: 'Hidratare.', usage: 'Pe pielea ușor umedă, apoi sigilează cu cremă.', amount: '2–3 picături' },
  { key: 'hedison_eye', name: 'Peptide 7 Real Eye Balm', brand: 'Dr. Hedison', category: 'eye', actives: ['peptides'], benefits: 'Conturul ochilor.', usage: 'Bate ușor cu inelarul pe osul orbital.', amount: 'Cât un bob de orez pentru ambii ochi' },
  { key: 'revox_caffeine', name: 'Just Caffeine 5%', brand: 'Revox', category: 'eye', actives: ['caffeine'], benefits: 'Cearcăne și umflături.', usage: 'Dimineața, pe conturul ochilor.', amount: '1 picătură pentru ambii ochi' },
  { key: 'medicube_vitc', name: 'Deep Vita C Capsule Cream', brand: 'Medicube', category: 'moisturizer', actives: ['vitamin_c'], benefits: 'Luminozitate.', usage: 'Seara, ca ultim pas. Ocazional, joi seara, în locul Collagen Jelly — dacă pielea e calmă.', amount: 'Cât o alună', preferredSlot: 'evening' },
  { key: 'medicube_collagen', name: 'Collagen Jelly Cream', brand: 'Medicube', category: 'moisturizer', actives: ['collagen'], benefits: 'Hidratare, elasticitate.', usage: 'Seara, ca ultim pas.', amount: 'Cât o alună', preferredSlot: 'evening' },
  { key: 'purito_ceramide', name: 'Luminous Ceramide Sleeping Pack', brand: 'Purito', category: 'sleeping_pack', actives: ['ceramides'], benefits: 'Barieră cutanată, hidratare — crema hidratantă principală.', usage: 'Seara ca ultim pas; dimineața doar un strat subțire, la nevoie.', amount: 'Cât o alună (dimineața mai puțin)' },
  { key: 'spf', name: 'SPF 50', category: 'spf', benefits: 'Protecție solară.', usage: 'Ultimul pas de îngrijire dimineața; reaplică la expunere.', amount: 'Aprox. 1/4 linguriță pentru față (regula celor 2 degete)' },
  { key: 'micellar', name: 'Apă micelară', category: 'micellar', benefits: 'Demachiere.', usage: 'Pe o dischetă, fără frecare.', amount: '1–2 dischete' },
  { key: 'cleanser', name: 'Gel de curățare', category: 'cleanser', benefits: 'Curățare.', usage: 'Masează 30–60 s pe pielea umedă, apoi clătește cu apă călduță.', amount: 'Cât o alună' },
  { key: 'bb_cream', name: 'BB Cream', brand: 'Purito', category: 'makeup', benefits: 'Machiaj zilnic.', usage: 'După SPF, când acesta s-a așezat.', amount: 'După preferință' },
];

type SeedStep = [string, boolean?, string?];
const MORNING_A: SeedStep[] = [['cleanser'], ['poremizing_ampoule'], ['sereskin_glow'], ['revox_caffeine', true], ['purito_ceramide', true, 'strat subțire, la nevoie'], ['spf'], ['bb_cream', true]];
const MORNING_HYDRA: SeedStep[] = [['cleanser'], ['centella'], ['isntree_ha', true], ['revox_caffeine', true], ['purito_ceramide', true, 'la nevoie'], ['spf'], ['bb_cream', true]];
const EVENING_RETINOL: SeedStep[] = [['micellar'], ['cleanser'], ['cerave_retinol', false, 'pe pielea uscată'], ['hedison_eye', true], ['purito_ceramide']];
const EVENING_HYDRA: SeedStep[] = [['micellar'], ['cleanser'], ['centella'], ['isntree_ha'], ['hedison_eye', true], ['purito_ceramide']];

export const SEED_SCHEDULE: { theme: string; morning: SeedStep[]; evening: SeedStep[]; eveningAlt?: SeedStep[] }[] = [
  // 0 duminică
  {
    theme: 'Skin Recovery / Pore Care',
    morning: [['cleanser'], ['poremizing_ampoule'], ['revox_caffeine', true], ['purito_ceramide', true, 'la nevoie'], ['spf']],
    evening: [['cleanser', false, 'curățarea tenului'], ['centella'], ['isntree_ha'], ['purito_ceramide']],
    eveningAlt: [['cleanser', false, 'curățarea tenului'], ['poremizing_toner'], ['centella'], ['hedison_eye', true], ['purito_ceramide']],
  },
  { theme: 'Retinol & Texture', morning: MORNING_A, evening: EVENING_RETINOL },
  { theme: 'Deep Hydration', morning: MORNING_HYDRA, evening: EVENING_HYDRA },
  {
    theme: 'Brightening & Clear Skin', morning: MORNING_A,
    evening: [['micellar'], ['cleanser'], ['centella'], ['sereskin_brighten'], ['hedison_eye', true], ['purito_ceramide']],
  },
  {
    theme: 'Skin Recovery',
    morning: [['cleanser'], ['poremizing_ampoule'], ['revox_caffeine', true], ['purito_ceramide', true, 'la nevoie'], ['spf'], ['bb_cream', true]],
    evening: [['micellar'], ['cleanser'], ['centella'], ['isntree_ha'], ['hedison_eye', true], ['medicube_collagen']],
  },
  { theme: 'Retinol & Texture', morning: MORNING_A, evening: EVENING_RETINOL },
  {
    theme: 'Hydration & Recovery',
    morning: [['cleanser'], ['centella'], ['isntree_ha'], ['hedison_eye', true], ['purito_ceramide', true, 'la nevoie'], ['spf']],
    evening: [['micellar', true, 'dacă e necesară'], ['cleanser'], ['centella'], ['isntree_ha'], ['hedison_eye', true], ['medicube_collagen']],
  },
];

/** Preîncarcă produsele și programul o singură dată (nu atinge datele existente). */
export async function ensureSkinDefaults(store: Store) {
  if (store.all('skinSettings').length || store.all('skinProducts').length || store.all('skinSchedules').length) return;
  const ids = new Map<string, ID>();
  const ops: import('@/data/store').Op[] = [];
  const recs: SkinProduct[] = [];
  for (const s of SEED_PRODUCTS) {
    const { key, alt: _alt, ...rest } = s;
    const rec = { ...store.base('system'), actives: [], status: 'in_use', ...rest, seedKey: key, photo: null, openedOn: null, paoMonths: null } as SkinProduct;
    ids.set(key, rec.id);
    recs.push(rec);
  }
  for (const r of recs) {
    const alt = SEED_PRODUCTS.find((x) => x.key === r.seedKey)?.alt;
    if (alt) r.alternativeOf = ids.get(alt) ?? null;
    ops.push({ type: 'put', collection: 'skinProducts', record: r });
  }
  const steps = (xs: SeedStep[]): SkinStep[] => xs.map(([k, optional, note]) => ({ id: newId(), productId: ids.get(k)!, optional: !!optional, note: note ?? null }));
  const sched: SkinSchedule = {
    ...store.base('system'), validFrom: '2000-01-01',
    days: SEED_SCHEDULE.map((d) => ({ theme: d.theme, morning: steps(d.morning), evening: steps(d.evening), eveningAlt: d.eveningAlt ? steps(d.eveningAlt) : null })),
    hydrationEvening: steps(EVENING_HYDRA),
  };
  const settings: SkinSettings = { ...store.base('system'), exfoliation: [], recovery: [], reminders: { morning: null, evening: null } };
  ops.push({ type: 'put', collection: 'skinSchedules', record: sched }, { type: 'put', collection: 'skinSettings', record: settings });
  await store.commit({ actor: 'system', kind: 'skin.setup', description: 'Skin Ritual: produsele și programul inițial', ops, idempotencyKey: 'skin.setup' });
}
