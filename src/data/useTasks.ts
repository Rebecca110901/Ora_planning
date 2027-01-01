import { useMemo } from 'react';
import { dayCalendar, type DayCalendar } from '@/domain/dayType';
import { tasksWithOccurrences } from '@/domain/recurrence';
import type { LocalDate, Task } from '@/domain/types';
import { useCollection, useProfile } from './StoreProvider';

/** Tipul fiecărei zile (lucrătoare, weekend, sărbătoare, concediu, liberă) — aceeași sursă peste tot. */
export function useDayCalendar(): DayCalendar {
  const profile = useProfile();
  const overrides = useCollection('dayOverrides');
  return useMemo(() => dayCalendar({ workSchedule: profile.workSchedule }, overrides), [profile.workSchedule, overrides]);
}

/** Activitățile reale + aparițiile recurente dintr-un interval de zile locale (inclusiv capetele). */
export function useTasksInRange(from: LocalDate, to: LocalDate): Task[] {
  const tasks = useCollection('tasks');
  const recs = useCollection('recurrences');
  const cal = useDayCalendar();
  return useMemo(() => tasksWithOccurrences(tasks, recs, from, to, cal), [tasks, recs, from, to, cal]);
}
