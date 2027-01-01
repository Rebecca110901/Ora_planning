/**
 * Cum se arată datele din My cycle: marcajele calendarului, intervalul estimat și barele din istoric.
 * Doar prezentare: calculele și estimările vin neschimbate din `cycle.ts`.
 */
import { cycleStats, dayKind, diffDays, logFor, periods, predictNext, type Prediction } from './cycle';
import type { CycleRecord, CycleSettings, LocalDate, SymptomLog } from './types';

/** `period` = înregistrat · `assumed` = zile presupuse, când sfârșitul nu e notat · `start_estimated` = intervalul în care ar putea începe. */
export type DayMark = 'period' | 'assumed' | 'start_estimated' | 'spotting' | 'fertile_estimated' | 'none';

export function dayMark(records: CycleRecord[], logs: SymptomLog[], date: LocalDate, settings: Pick<CycleSettings, 'fertilityPredictions'>, today: LocalDate): DayMark {
  const k = dayKind(records, logs, date, settings, today);
  if (k === 'period') {
    const p = periods(records).filter((x) => x.periodStart <= date).pop();
    const flow = logFor(logs, date)?.flow;
    const confirmed = !p || date === p.periodStart || (!!p.periodEnd && date <= p.periodEnd) || (!!flow && flow !== 'none' && flow !== 'spotting') || (!p.periodEnd && diffDays(p.periodStart, today) < 10);
    return confirmed ? 'period' : 'assumed';
  }
  if (k === 'spotting') return k;
  const pred = predictNext(records);
  if (pred && date > today && date >= pred.earliest && date <= pred.latest) return 'start_estimated';
  return k === 'fertile_estimated' ? k : 'none';
}

/** Unde se află ziua de azi față de intervalul estimat. */
export function untilText(pred: Prediction, today: LocalDate): string {
  const days = (n: number) => `${n} ${n === 1 ? 'zi' : n >= 20 ? 'de zile' : 'zile'}`;
  const d = diffDays(today, pred.next);
  if (today > pred.latest) return `întârziere de ${days(-d)} față de estimare`;
  if (today >= pred.earliest) return d === 0 ? 'azi, ca estimare' : 'ești în intervalul estimat';
  return `peste ~${days(d)}`;
}

export interface CycleRow { p: CycleRecord; /** zile până la următoarea; null = ciclul curent */ length: number | null; periodDays: number | null; /** fracții din cel mai lung ciclu; null = fără bară */ bar: { cycle: number; period: number } | null }

/** De la cel mai recent. Bară au doar ciclurile finalizate care intră și în calcule (10–120 de zile). */
export function cycleRows(records: CycleRecord[]): CycleRow[] {
  const ps = periods(records);
  const valid = cycleStats(records).cycleLengths;
  const max = Math.max(0, ...valid);
  return ps.map((p, i) => {
    const length = ps[i + 1] ? diffDays(p.periodStart, ps[i + 1].periodStart) : null;
    const periodDays = p.periodEnd ? diffDays(p.periodStart, p.periodEnd) + 1 : null;
    return { p, length, periodDays, bar: length != null && valid.includes(length) ? { cycle: length / max, period: Math.min(length, periodDays ?? 0) / max } : null };
  }).reverse();
}

/** Sub acest număr de zile cu check-in se arată doar ce s-a notat, fără proporții sau medii. */
export const MIN_CHECKINS = 5;
