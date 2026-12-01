/**
 * Date demo SINTETICE, marcate `isDemo: true` și `source: 'demo'`.
 * Se încarcă doar la cerere și se pot șterge separat, fără a atinge datele reale.
 * Nu conțin date personale.
 */
import { localToInstant, toLocalDate } from '@/domain/time';
import type { Task } from '@/domain/types';
import type { Op, Store } from './store';

interface DemoTask {
  title: string;
  at: string; // HH:mm
  minutes: number;
  category: string;
  isPriority?: boolean;
  kind?: Task['kind'];
  fixed?: boolean;
  done?: boolean;
}

const DEMO_DAY: DemoTask[] = [
  { title: 'Ședință de echipă', at: '09:00', minutes: 60, category: 'Muncă', kind: 'event', fixed: true },
  { title: 'Raport lunar', at: '10:30', minutes: 120, category: 'Muncă', isPriority: true },
  { title: 'Prânz', at: '13:00', minutes: 30, category: 'Casă & meniu', kind: 'event' },
  { title: 'Studiu', at: '13:30', minutes: 45, category: 'Dezvoltare personală', isPriority: true },
  { title: 'Cumpărături', at: '17:30', minutes: 45, category: 'Administrativ' },
  { title: 'Gătit și cină', at: '18:30', minutes: 60, category: 'Casă & meniu' },
  { title: 'Timp pentru mine', at: '20:00', minutes: 90, category: 'Viață personală' },
  { title: 'Lectură', at: '21:30', minutes: 30, category: 'Dezvoltare personală', isPriority: true, done: true },
];

export async function loadDemoData(store: Store, now = new Date()) {
  const profile = store.all('profile')[0];
  const tz = profile?.timezone ?? 'Europe/Bucharest';
  const today = toLocalDate(now, tz);
  const cats = store.all('categories');
  const ops: Op[] = [];

  for (const d of DEMO_DAY) {
    const start = localToInstant(today, d.at, tz);
    const end = new Date(start.getTime() + d.minutes * 60000);
    const task: Task = {
      ...store.base('demo', { isDemo: true }),
      kind: d.kind ?? 'task',
      title: d.title,
      categoryId: cats.find((c) => c.name === d.category)?.id,
      status: d.done ? 'done' : 'planned',
      isPriority: !!d.isPriority,
      priority: d.isPriority ? 'high' : 'none',
      fixed: !!d.fixed,
      start: start.toISOString(),
      end: end.toISOString(),
      estimatedMinutes: d.minutes,
      postponeCount: 0,
    };
    ops.push({ type: 'put', collection: 'tasks', record: task });
  }
  ops.push({
    type: 'put',
    collection: 'tasks',
    record: {
      ...store.base('demo', { isDemo: true }),
      kind: 'task', title: 'Sună la service', status: 'unscheduled', isPriority: false, priority: 'none',
      fixed: false, allDay: true, allDayDate: today, postponeCount: 0,
      categoryId: cats.find((c) => c.name === 'Administrativ')?.id,
    } as Task,
  });

  await store.commit({ actor: 'user', kind: 'demo.load', description: 'Date demo încărcate', ops });
}
