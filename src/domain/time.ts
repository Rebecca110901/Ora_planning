/**
 * Timp, fus orar și intervale — calcule deterministe (fără LLM).
 * Toate funcțiile primesc fusul orar explicit; nu depind de fusul mașinii.
 */
import type { Instant, LocalDate, LocalTime } from './types';

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string) {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

/** Componentele locale ale unui moment, în fusul dat. */
export function zonedParts(date: Date, tz: string) {
  const parts = Object.fromEntries(dtf(tz).formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: +parts.year,
    month: +parts.month,
    day: +parts.day,
    hour: +parts.hour,
    minute: +parts.minute,
    second: +parts.second,
  };
}

/** Diferența (ms) dintre ora locală din `tz` și UTC la momentul dat. */
function offsetMs(date: Date, tz: string) {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function toLocalDate(instant: Instant | Date, tz: string): LocalDate {
  const p = zonedParts(typeof instant === 'string' ? new Date(instant) : instant, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function toLocalTime(instant: Instant | Date, tz: string): LocalTime {
  const p = zonedParts(typeof instant === 'string' ? new Date(instant) : instant, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Data + ora locală → moment UTC. La schimbarea orei (DST):
 * - ora inexistentă (gap de primăvară) se mută înainte cu durata gap-ului;
 * - ora ambiguă (toamna) alege prima apariție.
 */
export function localToInstant(date: LocalDate, time: LocalTime, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const naive = Date.UTC(y, m - 1, d, hh, mm);
  const o1 = offsetMs(new Date(naive), tz);
  let t = naive - o1;
  const o2 = offsetMs(new Date(t), tz);
  if (o2 !== o1) {
    const alt = naive - o2;
    const p = zonedParts(new Date(alt), tz);
    t = p.hour === hh && p.minute === mm ? Math.min(t, alt) : Math.max(t, alt);
  }
  return new Date(t);
}

/** Începutul și sfârșitul unei zile locale (poate avea 23 sau 25 de ore la DST). */
export function dayRange(date: LocalDate, tz: string): [Date, Date] {
  return [localToInstant(date, '00:00', tz), localToInstant(addDays(date, 1), '00:00', tz)];
}

export function addDays(date: LocalDate, n: number): LocalDate {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 0 = duminică … 6 = sâmbătă, pentru o dată calendaristică (independent de fus). */
export function weekday(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function pad(n: number) {
  return String(n).padStart(2, '0');
}

/* ---------- Intervale ---------- */

export interface Interval {
  start: number; // ms
  end: number; // ms, exclusiv
}

/** Reuniunea intervalelor: suprapunerile nu se numără de două ori. */
export function unionIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ ...i });
  }
  return out;
}

export function clip(i: Interval, to: Interval): Interval | null {
  const s = Math.max(i.start, to.start);
  const e = Math.min(i.end, to.end);
  return e > s ? { start: s, end: e } : null;
}

export function totalMinutes(list: Interval[]): number {
  return Math.round(unionIntervals(list).reduce((sum, i) => sum + (i.end - i.start), 0) / 60000);
}

/** Golurile dintr-o fereastră după scăderea intervalelor ocupate. */
export function freeGaps(window: Interval, busy: Interval[]): Interval[] {
  const gaps: Interval[] = [];
  let cursor = window.start;
  for (const b of unionIntervals(busy.map((x) => clip(x, window)).filter((x): x is Interval => !!x))) {
    if (b.start > cursor) gaps.push({ start: cursor, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < window.end) gaps.push({ start: cursor, end: window.end });
  return gaps;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${pad(m)}`;
}
