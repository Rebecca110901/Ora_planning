import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { storeCalendar } from '@/domain/dayType';
import { activeSession, elapsedMs, formatClock, pauseFocus, resumeFocus, startFocus, stopFocus } from './focus';
import { createRecurrence, expandRecurrences } from './recurrence';
import { createTask } from './tasks';

const TZ = 'Europe/Bucharest';
const T0 = new Date('2026-12-01T08:00:00Z');
const at = (min: number) => new Date(T0.getTime() + min * 60000);

describe('cronometru', () => {
  it('start → pauză → reluare → stop: timpul efectiv exclude pauza și supraviețuiește reîncărcării', async () => {
    const adapter = new MemoryAdapter();
    const store = new Store(adapter);
    await store.init();
    const t = await createTask(store, { kind: 'task', title: 'Studiu', isPriority: false, fixed: false, date: '2026-12-01', startTime: '10:00', durationMinutes: 60 }, TZ);
    await startFocus(store, store.get('tasks', t.id)!, T0);
    expect(store.get('tasks', t.id)?.status).toBe('in_progress');
    await pauseFocus(store, activeSession(store.all('focusSessions'))!, at(20));
    // aplicația e închisă și redeschisă
    const reopened = new Store(adapter);
    await reopened.init();
    const s = activeSession(reopened.all('focusSessions'))!;
    expect(elapsedMs(s, at(30))).toBe(20 * 60000);
    await resumeFocus(reopened, s, at(30));
    await stopFocus(reopened, activeSession(reopened.all('focusSessions'))!, true, at(55));
    const done = reopened.get('tasks', t.id)!;
    expect(done.actualMinutes).toBe(45);
    expect(done.status).toBe('done');
    expect(activeSession(reopened.all('focusSessions'))).toBeUndefined();
  });

  it('un singur cronometru activ; oprirea fără finalizare păstrează sarcina deschisă și adună timpul', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    const a = await createTask(store, { kind: 'task', title: 'A', isPriority: false, fixed: false, date: '2026-12-01', startTime: '10:00', durationMinutes: 60 }, TZ);
    const b = await createTask(store, { kind: 'task', title: 'B', isPriority: false, fixed: false, date: '2026-12-01', startTime: null, durationMinutes: null }, TZ);
    await startFocus(store, store.get('tasks', a.id)!, T0);
    await expect(startFocus(store, store.get('tasks', b.id)!, T0)).rejects.toThrow();
    await stopFocus(store, activeSession(store.all('focusSessions'))!, false, at(10));
    await startFocus(store, store.get('tasks', a.id)!, at(60));
    await stopFocus(store, activeSession(store.all('focusSessions'))!, false, at(75));
    const s = store.get('tasks', a.id)!;
    expect(s.actualMinutes).toBe(25);
    expect(s.status).toBe('planned');
  });

  it('funcționează pe o apariție recurentă', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-12-01', timezone: TZ, template: { kind: 'task', title: 'Sport', isPriority: false, fixed: false, startTime: '18:00', durationMinutes: 60 } });
    const [occ] = expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-01', storeCalendar(store));
    await startFocus(store, occ, T0);
    expect(store.all('tasks')).toHaveLength(1);
    expect(expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-01', storeCalendar(store))).toHaveLength(0);
  });

  it('formatare ceas', () => {
    expect(formatClock(65000)).toBe('01:05');
    expect(formatClock(3661000)).toBe('1:01:01');
  });
});
