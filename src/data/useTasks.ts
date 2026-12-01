import { useMemo } from 'react';
import { tasksWithOccurrences } from '@/domain/recurrence';
import type { LocalDate, Task } from '@/domain/types';
import { useCollection } from './StoreProvider';

/** Activitățile reale + aparițiile recurente dintr-un interval de zile locale (inclusiv capetele). */
export function useTasksInRange(from: LocalDate, to: LocalDate): Task[] {
  const tasks = useCollection('tasks');
  const recs = useCollection('recurrences');
  return useMemo(() => tasksWithOccurrences(tasks, recs, from, to), [tasks, recs, from, to]);
}
