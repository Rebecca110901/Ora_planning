/**
 * Smart Schedule — ce fel de zi e fiecare dată. Sursa unică pentru Today, Planner, recurențe, notificări și Milo.
 * Ordinea: ce a ales utilizatoarea pentru ziua respectivă → sărbătoare legală → weekend → programul obișnuit.
 * Sărbătorile: src/data/holidays-ro.json. O lege nouă = un rând nou acolo (`from` = primul an, `until` = ultimul).
 */
import type { Op, Store } from '@/data/store';
import data from '@/data/holidays-ro.json';
import { addDays, localToInstant, weekday } from './time';
import type { DayOverride, ID, LocalDate, Task, UserProfile, WorkWindow } from './types';

export type DayType = 'work' | 'weekend' | 'holiday' | 'vacation' | 'off';
export const DAY_TYPE_LABEL: Record<DayType, string> = { work: 'Zi lucrătoare', weekend: 'Weekend', holiday: 'Sărbătoare legală', vacation: 'Concediu', off: 'Zi liberă' };

export interface DayInfo {
  type: DayType;
  /** se lucrează efectiv în ziua asta? */
  working: boolean;
  /** denumirea sărbătorii legale, chiar dacă ziua a fost marcată altfel */
  holiday?: string;
  /** numele dat de utilizatoare unei zile libere */
  label?: string;
  /** tipul a fost ales manual */
  manual: boolean;
}
/** Răspunde pentru orice dată; rezultatele se rețin. */
export type DayCalendar = (date: LocalDate) => DayInfo;

/** Paștele ortodox (Meeus, calendar iulian), ca dată gregoriană; valabil 1900–2099. */
export function orthodoxEaster(year: number): LocalDate {
  const a = year % 4, b = year % 7, c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return addDays(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, 13);
}

const inYears = (x: { from?: number; until?: number }, y: number) => (x.from ?? 0) <= y && y <= (x.until ?? 9999);
const byYear = new Map<number, Map<LocalDate, string>>();

export function legalHolidays(year: number): Map<LocalDate, string> {
  const known = byYear.get(year);
  if (known) return known;
  const list: [LocalDate, string][] = (data.fixed as { day: string; name: string; from?: number; until?: number }[]).filter((x) => inYears(x, year)).map((x) => [`${year}-${x.day}`, x.name]);
  const easter = orthodoxEaster(year);
  for (const x of data.easter as { offset: number; name: string; from?: number; until?: number }[]) if (inYears(x, year)) list.push([addDays(easter, x.offset), x.name]);
  const out = new Map<LocalDate, string>();
  // două sărbători în aceeași zi (ex. 1 iunie 2026: Ziua Copilului și a doua zi de Rusalii)
  for (const [d, name] of list.sort((p, q) => p[0].localeCompare(q[0]))) out.set(d, out.has(d) ? `${out.get(d)} · ${name}` : name);
  byYear.set(year, out);
  return out;
}

export const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5];
export const workdaysOf = (p: Pick<UserProfile, 'workSchedule'>) => (p.workSchedule?.length ? [...new Set(p.workSchedule.map((w) => w.weekday))] : DEFAULT_WORKDAYS);

export function dayCalendar(profile: Pick<UserProfile, 'workSchedule'>, overrides: DayOverride[]): DayCalendar {
  const workdays = new Set(workdaysOf(profile));
  // la suprapuneri câștigă cea mai recentă
  const own = overrides.filter((o) => !o.deletedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cache = new Map<LocalDate, DayInfo>();
  return (date) => {
    const hit = cache.get(date);
    if (hit) return hit;
    const holiday = legalHolidays(Number(date.slice(0, 4))).get(date);
    const o = own.find((x) => date >= x.from && date <= x.to);
    const wd = weekday(date);
    const type: DayType = o ? o.type : holiday ? 'holiday' : workdays.has(wd) ? 'work' : wd === 0 || wd === 6 ? 'weekend' : 'off';
    const info: DayInfo = { type, working: type === 'work', manual: !!o, ...(holiday ? { holiday } : {}), ...(o?.label ? { label: o.label } : {}) };
    cache.set(date, info);
    return info;
  };
}

export function storeCalendar(store: Store): DayCalendar {
  return dayCalendar(store.all('profile')[0] ?? { workSchedule: [] }, store.all('dayOverrides'));
}

/** „Sărbătoare legală · Anul Nou”, „Concediu”, „Zi lucrătoare · Sfântul Andrei” (dacă lucrezi totuși). */
export function dayTypeText(i: DayInfo): string {
  return [i.type === 'off' && i.label ? i.label : DAY_TYPE_LABEL[i.type], i.type !== 'off' ? i.label : undefined, i.holiday].filter(Boolean).join(' · ');
}

/** Programul de lucru din ziua respectivă, doar dacă se lucrează și e configurat. */
export function workWindow(profile: Pick<UserProfile, 'workSchedule'>, date: LocalDate, cal: DayCalendar): WorkWindow | null {
  if (!cal(date).working || !profile.workSchedule?.length) return null;
  return profile.workSchedule.find((w) => w.weekday === weekday(date)) ?? { ...profile.workSchedule[0], weekday: weekday(date) };
}

/** Programul de lucru ca interval ocupat — pentru căutarea intervalelor libere. */
export function workBusy(profile: Pick<UserProfile, 'workSchedule' | 'timezone'>, date: LocalDate, cal: DayCalendar): Task[] {
  const w = workWindow(profile, date, cal);
  if (!w) return [];
  return [{ id: 'work', status: 'planned', start: localToInstant(date, w.start, profile.timezone).toISOString(), end: localToInstant(date, w.end, profile.timezone).toISOString() } as Task];
}

/* ---------- Modificări manuale ---------- */

/** Setează tipul pentru un interval; `null` = revine la calculul automat. Ce depășește intervalul, din alegerile vechi, rămâne. */
export async function setDayType(store: Store, from: LocalDate, to: LocalDate, type: Exclude<DayType, 'holiday' | 'weekend'> | null, label?: string) {
  if (to < from) throw new Error('Ultima zi e înaintea primei zile.');
  const ops: Op[] = [];
  for (const o of store.all('dayOverrides').filter((x) => !x.deletedAt && x.from <= to && x.to >= from)) {
    const before = o.from < from, after = o.to > to;
    if (before) ops.push({ type: 'patch', collection: 'dayOverrides', id: o.id, changes: { to: addDays(from, -1) } });
    if (after) {
      const rest = { from: addDays(to, 1), to: o.to };
      ops.push(before ? { type: 'put', collection: 'dayOverrides', record: { ...store.base('manual'), type: o.type, label: o.label ?? null, ...rest } as DayOverride } : { type: 'patch', collection: 'dayOverrides', id: o.id, changes: rest });
    }
    if (!before && !after) ops.push({ type: 'delete', collection: 'dayOverrides', id: o.id });
  }
  if (type) ops.push({ type: 'put', collection: 'dayOverrides', record: { ...store.base('manual'), from, to, type, label: label?.trim() || null } as DayOverride });
  if (!ops.length) return null;
  return store.commit({ actor: 'user', kind: 'day.type', description: `${from === to ? from : `${from} – ${to}`}: ${type ? label?.trim() || DAY_TYPE_LABEL[type] : 'automat'}`, ops });
}

export function removeDayOverride(store: Store, id: ID) {
  return store.commit({ actor: 'user', kind: 'day.type', description: 'Tipul zilei: automat', ops: [{ type: 'delete', collection: 'dayOverrides', id }] });
}

export async function saveWorkSchedule(store: Store, days: number[], start: string, end: string) {
  const p = store.all('profile')[0];
  if (!days.length) throw new Error('Alege cel puțin o zi de lucru.');
  if (end <= start) throw new Error('Ora de final trebuie să fie după ora de început.');
  return store.commit({ actor: 'user', kind: 'profile.work', description: `Program de lucru: ${start}–${end}`, ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { workSchedule: [...days].sort().map((d) => ({ weekday: d, start, end })) } }] });
}
