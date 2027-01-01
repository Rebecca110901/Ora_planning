import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { storeCalendar } from '@/domain/dayType';
import { inQuietHours, planNotifications } from './notifications';
import { createRecurrence, tasksWithOccurrences } from './recurrence';
import { createTask, setDone } from './tasks';
import { addDays, toLocalTime } from './time';

const TZ = 'Europe/Bucharest';
const NOW = new Date('2026-12-01T08:00:00Z'); // 10:00 local, marți
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  const p = store.all('profile')[0];
  await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
});
const plan = () => planNotifications({
  tasks: tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), '2026-12-01', addDays('2026-12-01', 6), storeCalendar(store)),
  categories: store.all('categories'), rituals: store.all('rituals'), permissions: store.all('permissions')[0], profile: store.all('profile')[0], now: NOW,
});
const draft = (o: object) => ({ kind: 'task' as const, title: 'T', isPriority: false, fixed: false, date: '2026-12-01', startTime: '15:00', durationMinutes: 60, ...o });

describe('plan de notificări', () => {
  it('sarcină obișnuită: o singură notificare, la ora stabilită', async () => {
    const t = await createTask(store, draft({ title: 'Curățenie' }), TZ);
    const mine = plan().filter((n) => n.taskId === t.id);
    expect(mine).toHaveLength(1);
    expect(toLocalTime(mine[0].fireAt, TZ)).toBe('15:00');
  });

  it('importantă: înainte, la început și follow-up; eveniment: cu 15 min înainte', async () => {
    const a = await createTask(store, draft({ title: 'Studiu', isPriority: true }), TZ);
    const e = await createTask(store, draft({ title: 'Ședință', kind: 'event', startTime: '17:00' }), TZ);
    expect(plan().filter((n) => n.taskId === a.id).map((n) => toLocalTime(n.fireAt, TZ))).toEqual(['14:50', '15:00', '16:15']);
    expect(plan().filter((n) => n.taskId === e.id).map((n) => toLocalTime(n.fireAt, TZ))).toEqual(['16:45']);
  });

  it('finalizarea anulează notificările viitoare; trecutul nu se programează', async () => {
    const t = await createTask(store, draft({ isPriority: true }), TZ);
    await createTask(store, draft({ title: 'Trecut', startTime: '08:00' }), TZ);
    await setDone(store, store.get('tasks', t.id)!, true);
    const p = plan();
    expect(p.filter((n) => n.taskId === t.id)).toHaveLength(0);
    expect(p.some((n) => n.title === 'Trecut')).toBe(false);
  });

  it('recurentele primesc reminder simplu, fără serie de verificări', async () => {
    await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-12-01', timezone: TZ, template: { kind: 'task', title: 'Sport', isPriority: false, fixed: false, startTime: '18:00', durationMinutes: 60 } });
    const s = plan().filter((n) => n.title === 'Sport');
    expect(s).toHaveLength(7);
    expect(new Set(s.map((n) => toLocalTime(n.fireAt, TZ)))).toEqual(new Set(['18:00']));
  });

  it('ritualuri: Morning 07:00 (de mâine), Evening 22:00 (nu 21:30), Weekly duminică 19:00', () => {
    const p = plan();
    const ev = p.filter((n) => n.key.startsWith('ritual:evening'));
    expect(ev.map((n) => toLocalTime(n.fireAt, TZ))).toContain('22:00');
    expect(ev.every((n) => toLocalTime(n.fireAt, TZ) === '22:00')).toBe(true);
    expect(p.find((n) => n.key.startsWith('ritual:morning'))?.key).toBe('ritual:morning:2026-12-02');
    expect(p.find((n) => n.key.startsWith('ritual:weekly'))?.key).toBe('ritual:weekly:2026-12-06');
  });

  it('ore de liniște: nicio notificare de activitate între 22:30 și 07:00', async () => {
    await createTask(store, draft({ title: 'Noapte', startTime: '23:00', durationMinutes: 30 }), TZ);
    expect(plan().some((n) => n.title === 'Noapte')).toBe(false);
    expect(inQuietHours('23:00', { start: '22:30', end: '07:00' })).toBe(true);
    expect(inQuietHours('07:00', { start: '22:30', end: '07:00' })).toBe(false);
  });

  it('proactiv: amânări repetate și termen fără timp rezervat, maximum 3 pe zi', async () => {
    for (let i = 0; i < 5; i++) {
      const t = await createTask(store, draft({ title: `A${i}`, startTime: null, durationMinutes: null }), TZ);
      await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { postponeCount: 3 } }] });
    }
    const pro = plan().filter((n) => n.kind === 'proactive');
    expect(pro).toHaveLength(3);
    expect(pro[0].url).toContain('/milo?draft=');
  });
});
