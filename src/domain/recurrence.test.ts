import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { createRecurrence, deleteRecurrence, describeRule, expandRecurrences, occursOn, updateRecurrence } from './recurrence';
import { deleteTask, postponeOneDay, setDone } from './tasks';
import { toLocalDate, toLocalTime } from './time';
import type { RecurrenceTemplate } from './types';

const TZ = 'Europe/Bucharest';
const tpl = (o: Partial<RecurrenceTemplate> = {}): RecurrenceTemplate => ({
  kind: 'task', title: 'Sport', isPriority: false, fixed: false, startTime: '18:00', durationMinutes: 60, ...o,
});

describe('reguli', () => {
  it('zilnic, la 2 zile, săptămânal pe zile, lunar', () => {
    expect(occursOn({ freq: 'daily', interval: 1 }, '2026-12-01', null, '2026-12-05')).toBe(true);
    expect(occursOn({ freq: 'daily', interval: 2 }, '2026-12-01', null, '2026-12-02')).toBe(false);
    expect(occursOn({ freq: 'daily', interval: 2 }, '2026-12-01', null, '2026-12-03')).toBe(true);
    const wk = { freq: 'weekly' as const, interval: 1, weekdays: [1, 3] };
    expect(occursOn(wk, '2026-12-01', null, '2026-12-07')).toBe(true); // luni
    expect(occursOn(wk, '2026-12-01', null, '2026-12-08')).toBe(false); // marți
    const bi = { freq: 'weekly' as const, interval: 2, weekdays: [2] };
    expect(occursOn(bi, '2026-12-01', null, '2026-12-08')).toBe(false);
    expect(occursOn(bi, '2026-12-01', null, '2026-12-15')).toBe(true);
  });
  it('lunar pe 31 → ultima zi a lunilor scurte; nu înainte de start, nu după final', () => {
    const r = { freq: 'monthly' as const, interval: 1, monthDay: 31 };
    expect(occursOn(r, '2026-01-31', null, '2026-02-28')).toBe(true);
    expect(occursOn(r, '2026-01-31', null, '2026-04-30')).toBe(true);
    expect(occursOn(r, '2026-01-31', null, '2026-04-29')).toBe(false);
    expect(occursOn(r, '2026-01-31', null, '2025-12-31')).toBe(false);
    expect(occursOn({ freq: 'daily', interval: 1 }, '2026-12-01', '2026-12-03', '2026-12-04')).toBe(false);
  });
  it('descriere în română', () => {
    expect(describeRule({ freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] })).toBe('în zilele lucrătoare');
    expect(describeRule({ freq: 'weekly', interval: 1, weekdays: [3, 1] })).toBe('în fiecare luni, miercuri');
  });
});

describe('apariții și excepții', () => {
  let store: Store;
  beforeEach(async () => {
    store = new Store(new MemoryAdapter());
    await store.init();
  });

  it('păstrează ora locală peste schimbarea orei (DST)', async () => {
    await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-10-24', timezone: TZ, template: tpl() });
    const occ = expandRecurrences(store.all('recurrences'), '2026-10-24', '2026-10-26');
    expect(occ).toHaveLength(3);
    expect(occ.map((t) => toLocalTime(t.start!, TZ))).toEqual(['18:00', '18:00', '18:00']);
  });

  it('„doar aceasta”: finalizarea unei apariții nu atinge celelalte', async () => {
    await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-12-01', timezone: TZ, template: tpl() });
    const [first] = expandRecurrences(store.all('recurrences'), '2026-12-02', '2026-12-02');
    await setDone(store, first, true);
    const after = [...store.all('tasks'), ...expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-03')];
    const onDay = (d: string) => after.filter((t) => (t.occurrenceKey === d));
    expect(onDay('2026-12-02')).toHaveLength(1); // nu se dublează
    expect(onDay('2026-12-02')[0].status).toBe('done');
    expect(onDay('2026-12-03')[0].status).toBe('planned');
  });

  it('amânarea unei apariții o mută fără a lăsa dubluri', async () => {
    await createRecurrence(store, { rule: { freq: 'weekly', interval: 1, weekdays: [2] }, startDate: '2026-12-01', timezone: TZ, template: tpl() });
    const [occ] = expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-01');
    await postponeOneDay(store, occ, TZ);
    const real = store.all('tasks')[0];
    expect(toLocalDate(real.start!, TZ)).toBe('2026-12-02');
    expect(expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-01')).toHaveLength(0);
    expect(expandRecurrences(store.all('recurrences'), '2026-12-08', '2026-12-08')).toHaveLength(1);
  });

  it('ștergerea unei apariții o sare; „toate” oprește seria dar păstrează ce e finalizat', async () => {
    await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-12-01', timezone: TZ, template: tpl() });
    const occ = expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-03');
    await deleteTask(store, occ[1]);
    expect(expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-03').map((t) => t.occurrenceKey)).toEqual(['2026-12-01', '2026-12-03']);
    await setDone(store, occ[0], true);
    await deleteRecurrence(store, store.all('recurrences')[0].id);
    expect(expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-10')).toHaveLength(0);
    expect(store.all('tasks').filter((t) => t.status === 'done')).toHaveLength(1);
  });

  it('„toate”: modificarea șablonului schimbă aparițiile viitoare, nu și pe cele modificate individual', async () => {
    await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-12-01', timezone: TZ, template: tpl() });
    const [d1] = expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-01');
    await setDone(store, d1, true);
    const r = store.all('recurrences')[0];
    await updateRecurrence(store, r, { template: tpl({ title: 'Alergare', startTime: '07:00' }) });
    const next = expandRecurrences(store.all('recurrences'), '2026-12-02', '2026-12-02')[0];
    expect(next.title).toBe('Alergare');
    expect(toLocalTime(next.start!, TZ)).toBe('07:00');
    expect(store.all('tasks')[0].title).toBe('Sport');
  });

  it('undo pe o apariție finalizată readuce apariția virtuală', async () => {
    await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-12-01', timezone: TZ, template: tpl() });
    const [occ] = expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-01');
    const e = await setDone(store, occ, true);
    await store.undo(e.id);
    expect(store.all('tasks')).toHaveLength(0);
    expect(expandRecurrences(store.all('recurrences'), '2026-12-01', '2026-12-01')[0].status).toBe('planned');
  });
});
