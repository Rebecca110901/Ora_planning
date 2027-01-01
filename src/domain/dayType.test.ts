import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { dayCalendar, dayTypeText, legalHolidays, orthodoxEaster, removeDayOverride, saveWorkSchedule, setDayType, storeCalendar, workBusy } from './dayType';
import { describeDay } from './milo/tools';
import { planNotifications } from './notifications';
import { createRecurrence, endRecurrenceFrom, migrateWorkdaySeries, splitRecurrence, tasksWithOccurrences, updateRecurrence } from './recurrence';
import { createTask, firstFreeSlot, moveToDate, setDone } from './tasks';
import { layoutDay } from './timeline';
import { toLocalDate } from './time';
import type { LocalDate, RepeatRule, Task } from './types';

const TZ = 'Europe/Bucharest';
const WORK: RepeatRule = { freq: 'daytype', interval: 1, days: 'work' };
let store: Store;
const on = (d: LocalDate, to = d) => tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), d, to, storeCalendar(store)).filter((t) => !t.deletedAt && !['cancelled', 'skipped'].includes(t.status));
const titles = (d: LocalDate) => on(d).filter((t) => (t.start ? toLocalDate(t.start, TZ) : t.allDayDate) === d).map((t) => t.title).sort();
const dates = (title: string, a: LocalDate, b: LocalDate) => on(a, b).filter((t) => t.title === title).map((t) => t.occurrenceKey);
const series = (title: string, rule: RepeatRule, startDate = '2026-12-01', startTime = '09:00', durationMinutes = 480) =>
  createRecurrence(store, { rule, startDate, timezone: TZ, template: { kind: 'event', title, isPriority: false, fixed: true, startTime, durationMinutes } });
const rec = (title: string) => store.all('recurrences').filter((r) => r.template.title === title && !r.deletedAt);
beforeEach(async () => { store = new Store(new MemoryAdapter()); await ensureDefaults(store); });

describe('sărbători legale', () => {
  it('Paștele ortodox', () => {
    expect([2024, 2025, 2026, 2027, 2028, 2030].map(orthodoxEaster)).toEqual(['2024-05-05', '2025-04-20', '2026-04-12', '2027-05-02', '2028-04-16', '2030-04-28']);
  });
  it('2027: toate cele 17 zile', () => {
    expect([...legalHolidays(2027).keys()]).toEqual(['2027-01-01', '2027-01-02', '2027-01-06', '2027-01-07', '2027-01-24', '2027-04-30', '2027-05-01', '2027-05-02', '2027-05-03', '2027-06-01', '2027-06-20', '2027-06-21', '2027-08-15', '2027-11-30', '2027-12-01', '2027-12-25', '2027-12-26']);
    expect(legalHolidays(2026).get('2026-06-01')).toBe('Ziua Copilului · A doua zi de Rusalii');
    expect(legalHolidays(2023).has('2023-01-06')).toBe(false);
  });
});

describe('tipul zilei', () => {
  it('ordinea: alegerea mea → sărbătoare → program', async () => {
    const c = () => storeCalendar(store);
    expect([c()('2027-01-04').type, c()('2027-01-09').type, c()('2027-01-06').type]).toEqual(['work', 'weekend', 'holiday']);
    await setDayType(store, '2027-01-04', '2027-01-08', 'vacation');
    expect(dayTypeText(c()('2027-01-06'))).toBe('Concediu · Boboteaza');
    await setDayType(store, '2027-01-06', '2027-01-06', 'work');
    expect(['04', '05', '06', '07', '08', '09'].map((d) => c()(`2027-01-${d}`).type)).toEqual(['vacation', 'vacation', 'work', 'vacation', 'vacation', 'weekend']);
    await setDayType(store, '2027-01-04', '2027-01-08', null);
    expect(c()('2027-01-06').type).toBe('holiday');
    const e = await setDayType(store, '2027-01-11', '2027-01-11', 'off', 'Ziua mea');
    expect(dayTypeText(c()('2027-01-11'))).toBe('Ziua mea');
    await store.undo(e!.id);
    expect(c()('2027-01-11').type).toBe('work');
    await setDayType(store, '2027-01-12', '2027-01-12', 'off');
    await removeDayOverride(store, store.all('dayOverrides').find((o) => !o.deletedAt && o.from === '2027-01-12')!.id);
    expect(c()('2027-01-12').type).toBe('work');
  });
  it('program propriu: marți–sâmbătă', () => {
    const c = dayCalendar({ workSchedule: [2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '10:00', end: '18:00' })) }, []);
    expect([c('2027-01-11').type, c('2027-01-16').type, c('2027-01-17').type]).toEqual(['off', 'work', 'weekend']);
  });
});

describe('recurențe inteligente', () => {
  it('Work se oprește de sărbătoare, cele zilnice rămân, intervalul devine liber', async () => {
    await series('Work', WORK);
    await series('Autobuz', WORK, '2026-12-01', '08:15', 15);
    await series('Suplimente', { freq: 'daily', interval: 1 }, '2026-12-01', '12:00', 5);
    await createTask(store, { kind: 'event', title: 'Dentist', date: '2027-01-06', startTime: '15:00', durationMinutes: 30, isPriority: false, fixed: true }, TZ);
    expect(titles('2027-01-05')).toEqual(['Autobuz', 'Suplimente', 'Work']);
    expect(titles('2027-01-06')).toEqual(['Dentist', 'Suplimente']);
    const slot = (d: LocalDate) => firstFreeSlot(on(d), d, TZ, 120, { dayStart: '08:30', dayEnd: '23:00' }, new Date('2026-12-01T08:00:00Z'));
    expect([slot('2027-01-05'), slot('2027-01-06')]).toEqual(['17:00', '08:30']);
    await setDayType(store, '2027-01-06', '2027-01-06', 'work');
    expect(titles('2027-01-06')).toEqual(['Autobuz', 'Dentist', 'Suplimente', 'Work']);
    await setDayType(store, '2027-01-11', '2027-01-15', 'vacation');
    expect(dates('Work', '2027-01-08', '2027-01-20')).toEqual(['2027-01-08', '2027-01-18', '2027-01-19', '2027-01-20']);
  });
  it('weekend și zile libere', async () => {
    await series('W', { freq: 'daytype', interval: 1, days: 'weekend' });
    await series('L', { freq: 'daytype', interval: 1, days: 'free' });
    expect(dates('W', '2027-01-04', '2027-01-10')).toEqual(['2027-01-09', '2027-01-10']);
    expect(dates('L', '2027-01-04', '2027-01-10')).toEqual(['2027-01-06', '2027-01-07', '2027-01-09', '2027-01-10']);
  });
  it('o apariție deja modificată sau finalizată nu dispare când ziua devine liberă', async () => {
    await createRecurrence(store, { rule: WORK, startDate: '2027-01-04', timezone: TZ, template: { kind: 'task', title: 'Raport', isPriority: false, fixed: false, startTime: '10:00', durationMinutes: 30 } });
    await setDone(store, on('2027-01-05').find((t) => t.title === 'Raport')!, true);
    await setDayType(store, '2027-01-04', '2027-01-05', 'vacation');
    expect(dates('Raport', '2027-01-04', '2027-01-08')).toEqual(['2027-01-05', '2027-01-08']);
  });
  it('migrarea: luni–vineri devine „zile lucrătoare” doar de azi încolo, o singură dată', async () => {
    const mf: RepeatRule = { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] };
    await series('Work', mf);
    await series('Sală', { freq: 'weekly', interval: 1, weekdays: [1, 3] });
    const p = store.all('profile')[0];
    await store.commit({ actor: 'system', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { smartDays: false } }] });
    await migrateWorkdaySeries(store, '2027-01-02');
    expect(dates('Work', '2026-12-24', '2027-01-08')).toEqual(['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-08']);
    expect(dates('Sală', '2027-01-04', '2027-01-08')).toEqual(['2027-01-04', '2027-01-06']);
    const v = rec('Work')[0].version;
    await migrateWorkdaySeries(store, '2027-01-09');
    expect(rec('Work')[0].version).toBe(v);
  });
});

describe('doar aceasta / de acum înainte / toată seria', () => {
  it('de acum înainte: trecutul și excepțiile rămân; anularea reface tot', async () => {
    await series('Pilates', { freq: 'daily', interval: 1 }, '2027-01-04', '18:00', 60);
    await moveToDate(store, on('2027-01-12').find((t) => t.title === 'Pilates')!, '2027-01-13', TZ);
    const r = rec('Pilates')[0];
    const e = await splitRecurrence(store, r.id, '2027-01-08', { template: { ...r.template, startTime: '19:00' } });
    const at = (d: LocalDate) => on(d).filter((t) => t.title === 'Pilates' && toLocalDate(t.start!, TZ) === d).map((t) => new Date(t.start!).getUTCHours()).sort();
    expect([at('2027-01-07'), at('2027-01-08'), at('2027-01-12'), at('2027-01-13')]).toEqual([[16], [17], [], [16, 17]]);
    await store.undo(e.id);
    expect(rec('Pilates')).toHaveLength(1);
    expect([at('2027-01-08'), at('2027-01-13')]).toEqual([[16], [16, 16]]);
  });
  it('regula schimbată la toată seria nu rescrie zilele trecute', async () => {
    await series('X', { freq: 'daily', interval: 1 }, '2027-01-04');
    await updateRecurrence(store, rec('X')[0], { rule: { freq: 'daytype', interval: 1, days: 'weekend' } }, 'user', '2027-01-07');
    expect(dates('X', '2027-01-04', '2027-01-12')).toEqual(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-09', '2027-01-10']);
  });
  it('oprire de acum înainte', async () => {
    await series('X', { freq: 'daily', interval: 1 }, '2027-01-04');
    await endRecurrenceFrom(store, rec('X')[0].id, '2027-01-07');
    expect(dates('X', '2027-01-04', '2027-01-12')).toEqual(['2027-01-04', '2027-01-05', '2027-01-06']);
  });
});

describe('notificări', () => {
  it('fără memento pentru Work într-o zi liberă; cele zilnice rămân', async () => {
    await series('Work', WORK);
    await series('Suplimente', { freq: 'daily', interval: 1 }, '2026-12-01', '12:00', 5);
    const plan = () => planNotifications({ tasks: on('2027-01-05', '2027-01-12'), categories: store.all('categories'), rituals: [], permissions: store.all('permissions')[0], profile: store.all('profile')[0], now: new Date('2027-01-05T18:00:00Z') }).filter((n) => n.taskId).map((n) => `${n.title}|${toLocalDate(n.fireAt, TZ)}`);
    const has = (t: string, d: string) => plan().some((x) => x.includes(t) && x.endsWith(d));
    expect([has('Work', '2027-01-06'), has('Suplimente', '2027-01-06'), has('Work', '2027-01-08')]).toEqual([false, true, true]);
    await setDayType(store, '2027-01-06', '2027-01-06', 'work');
    expect(has('Work', '2027-01-06')).toBe(true);
  });
});

describe('program de lucru și Milo', () => {
  it('programul ocupă timpul doar în zilele lucrătoare; Milo vede tipul zilei', async () => {
    await saveWorkSchedule(store, [1, 2, 3, 4, 5], '09:00', '17:00');
    const p = store.all('profile')[0], c = storeCalendar(store);
    expect([workBusy(p, '2027-01-05', c).length, workBusy(p, '2027-01-06', c).length]).toEqual([1, 0]);
    expect(describeDay(store, '2027-01-06', p)).toContain('[Sărbătoare legală · Boboteaza]');
    expect(describeDay(store, '2027-01-05', p)).toContain('program de lucru 09:00–17:00');
  });
});

describe('activități scurte în timeline', () => {
  const mk = (title: string, s: string, e: string) => ({ id: title, title, status: 'planned', start: `2027-01-05T${s}:00+02:00`, end: `2027-01-05T${e}:00+02:00` }) as unknown as Task;
  const opts = { pxPerMinute: 0.9, dayStart: '06:00', dayEnd: '24:00', minCard: 30, minOverlay: 30 };
  it('au înălțime minimă, nu acoperă vecinele, iar durata rămâne reală', () => {
    const L = layoutDay([mk('Apă', '07:00', '07:05'), mk('Autobuz', '08:15', '08:30'), mk('Work', '08:30', '16:30'), mk('D3', '12:00', '12:05'), mk('Fier', '12:10', '12:15')], '2027-01-05', TZ, opts);
    const b = (id: string) => L.blocks.find((x) => x.task.id === id)!;
    for (const id of ['Apă', 'Autobuz', 'D3', 'Fier']) expect(b(id).height).toBeGreaterThanOrEqual(30);
    expect(b('Autobuz').top + b('Autobuz').height).toBeLessThanOrEqual(b('Work').top + 0.01);
    expect(b('Autobuz').endMs - b('Autobuz').startMs).toBe(15 * 60000);
    expect([b('D3').nestedIn, b('Fier').nestedIn]).toEqual(['Work', 'Work']);
    expect(b('D3').left + b('D3').width).toBeLessThanOrEqual(b('Fier').left + 1e-9); // alăturate, nu una peste alta
    expect(L.blocks.some((x) => x.conflict)).toBe(false);
  });
  it('săptămâna: orele rămân aliniate, cardul scurt crește în sus', () => {
    const L = layoutDay([mk('Autobuz', '08:15', '08:30'), mk('Work', '08:30', '16:30')], '2027-01-05', TZ, { ...opts, pxPerMinute: 0.8, mode: 'lanes', minCard: 18 });
    const [a, w] = ['Autobuz', 'Work'].map((id) => L.blocks.find((x) => x.task.id === id)!);
    expect(w.top).toBeCloseTo(150 * 0.8);
    expect(a.top + a.height).toBeCloseTo(w.top);
  });
});
