/**
 * Indicatorii zilei (spec cap. 4):
 *  - priorități realizate / total (doar activitățile marcate ca prioritate);
 *  - timp planificat = reuniunea intervalelor programate din zi (fără dublarea suprapunerilor);
 *  - timp liber = fereastra zilei (dayStart–dayEnd) minus timpul planificat; pauzele protejate se raportează separat.
 */
import { clip, dayRange, freeGaps, localToInstant, totalMinutes, type Interval } from './time';
import type { LocalDate, LocalTime, ScheduleBlock, Task, UserProfile } from './types';

const INACTIVE: Task['status'][] = ['cancelled', 'skipped'];

export function tasksForDay(tasks: Task[], date: LocalDate, tz: string) {
  const [s, e] = dayRange(date, tz);
  const day = { start: s.getTime(), end: e.getTime() };
  const scheduled: Task[] = [];
  const unscheduled: Task[] = [];
  for (const t of tasks) {
    if (t.deletedAt || INACTIVE.includes(t.status)) continue;
    if (t.allDay && t.allDayDate === date) unscheduled.push(t);
    else if (t.start && t.end) {
      if (clip({ start: Date.parse(t.start), end: Date.parse(t.end) }, day)) scheduled.push(t);
    }
  }
  scheduled.sort((a, b) => Date.parse(a.start!) - Date.parse(b.start!));
  return { scheduled, unscheduled, day };
}

export interface DayIndicators {
  prioritiesDone: number;
  prioritiesTotal: number;
  plannedMinutes: number;
  plannedCount: number;
  freeMinutes: number;
  protectedBreakMinutes: number;
  windowMinutes: number;
}

export function dayIndicators(
  tasks: Task[],
  blocks: ScheduleBlock[],
  date: LocalDate,
  profile: Pick<UserProfile, 'timezone' | 'dayStart' | 'dayEnd'>,
  /** programul de lucru din ziua asta (dayType.ts), dacă e configurat: nu e timp liber */
  work?: { start: LocalTime; end: LocalTime } | null,
): DayIndicators {
  const tz = profile.timezone;
  const { scheduled, unscheduled, day } = tasksForDay(tasks, date, tz);
  const all = [...scheduled, ...unscheduled];
  const priorities = all.filter((t) => t.isPriority);

  const planned: Interval[] = scheduled.map((t) => ({ start: Date.parse(t.start!), end: Date.parse(t.end!) }));
  const clippedPlanned = planned.map((i) => clip(i, day)).filter((x): x is Interval => !!x);

  const window: Interval = {
    start: localToInstant(date, profile.dayStart, tz).getTime(),
    end: localToInstant(date, profile.dayEnd, tz).getTime(),
  };
  const breaks: Interval[] = blocks
    .filter((b) => !b.deletedAt && (b.kind === 'break' || b.kind === 'protected'))
    .map((b) => clip({ start: Date.parse(b.start), end: Date.parse(b.end) }, window))
    .filter((x): x is Interval => !!x);

  const atWork = work ? clip({ start: localToInstant(date, work.start, tz).getTime(), end: localToInstant(date, work.end, tz).getTime() }, window) : null;
  const free = freeGaps(window, [...clippedPlanned, ...breaks, ...(atWork ? [atWork] : [])]);
  return {
    prioritiesDone: priorities.filter((t) => t.status === 'done').length,
    prioritiesTotal: priorities.length,
    plannedMinutes: totalMinutes(clippedPlanned),
    plannedCount: all.length,
    freeMinutes: totalMinutes(free),
    protectedBreakMinutes: totalMinutes(breaks),
    windowMinutes: Math.max(0, Math.round((window.end - window.start) / 60000)),
  };
}
