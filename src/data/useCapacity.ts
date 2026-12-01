import { useMemo } from 'react';
import { addDays, toLocalDate } from '@/domain/time';
import { dayIndicators } from '@/domain/today';
import type { LocalDate } from '@/domain/types';
import { useCollection, useProfile } from './StoreProvider';
import { useTasksInRange } from './useTasks';

/** Timpul liber real (din program) pentru următoarele `days` zile — pentru capacitatea proiectelor. */
export function useFreeMinutes(days = 120): (date: LocalDate) => number {
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const to = addDays(today, days);
  const tasks = useTasksInRange(today, to);
  const blocks = useCollection('scheduleBlocks');
  return useMemo(() => {
    const cache = new Map<LocalDate, number>();
    return (date: LocalDate) => {
      if (!cache.has(date)) cache.set(date, dayIndicators(tasks, blocks, date, profile).freeMinutes);
      return cache.get(date)!;
    };
  }, [tasks, blocks, profile]);
}
