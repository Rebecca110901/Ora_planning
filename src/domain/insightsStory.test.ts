import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { collectInsightData, periodRange, previousRange, type PeriodKind } from './insights';
import { chapters, comparison, dayFacts, habitRows, moments, splitMinutes, storySummary, sumOf, totals, yearMoments, type StoryData } from './insightsStory';
import { createRecurrence } from './recurrence';
import { createTask, setDone } from './tasks';
import type { Collections } from './types';

const TZ = 'Europe/Bucharest';
const NOW = new Date('2026-12-16T10:00:00Z'); // miercuri, 12:00
const TODAY = '2026-12-16';
let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); });

const put = (collection: keyof Collections, record: object) => store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'put', collection, record: { ...store.base('manual'), ...record } as never }] });
const patch = (collection: keyof Collections, id: string, changes: Record<string, unknown>) => store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'patch', collection, id, changes }] });
const data = (from: string, to: string): StoryData => ({
  ...collectInsightData((c) => store.all(c), from, to), focusSessions: store.all('focusSessions'), workouts: store.all('workouts'), log: store.history(9999),
  reading: { books: store.all('books'), sessions: store.all('readingSessions'), thoughts: [], collections: [], years: [], settings: null },
});
const view = (kind: PeriodKind, anchor: string, now = NOW) => {
  const r = periodRange(kind, anchor), p = previousRange(kind, r), d = data(p.from, r.to), facts = dayFacts(d, p.from, r.to, now);
  return { r, p, d, facts, t: totals(d, facts, r.from, r.to, TODAY), cmp: comparison(d, facts, r, p, TODAY) };
};
const task = async (title: string, date: string, startTime: string | null, durationMinutes: number | null, done = true, categoryId?: string, kind: 'task' | 'event' = 'task') => {
  const t = await createTask(store, { kind, title, isPriority: false, fixed: false, date, startTime, durationMinutes, categoryId }, TZ);
  if (done && kind === 'task') await setDone(store, store.get('tasks', t.id)!, true);
  return t;
};
const habit = (id: string, x: object = {}) => put('habits', { id, title: id, type: 'check', color: 'sage', icon: 'check', frequency: { kind: 'daily' }, pauses: [], archived: false, startDate: '2026-11-01', ...x });
const log = (habitId: string, date: string, value = 1, status = 'done') => put('habitLogs', { habitId, date, value, status });

describe('timpul', () => {
  it('suprapunerile se împart: suma categoriilor e timpul real', () => {
    const m = splitMinutes([{ key: 'a', start: 0, end: 120 * 60000 }, { key: 'b', start: 60 * 60000, end: 180 * 60000 }]);
    expect([m.get('a'), m.get('b'), sumOf(m)]).toEqual([90, 90, 180]);
  });
  it('programul nu e timp înregistrat; ce nu s-a făcut și ce urmează nu intră', async () => {
    const [a, b] = store.all('categories').map((c) => c.id);
    await task('Work', '2026-12-14', '09:00', 480, true, a, 'event');
    await task('Suplimente', '2026-12-14', '12:00', 10, true, b);
    await task('Nefăcut', '2026-12-15', '10:00', 60, false, b);
    await task('Ședință', '2026-12-16', '11:00', 120, true, a, 'event'); // în curs: 1h din 2
    await task('Viitor', '2026-12-18', '10:00', 60, true, a, 'event');
    const { t, facts } = view('week', TODAY);
    expect([t.program, t.recorded, t.done, t.planned]).toEqual([480 + 60, 0, 1, 2]);
    expect(t.programBy.map((x) => x.minutes)).toEqual([535, 5]);
    expect(facts.get('2026-12-18')!.future).toBe(true);
    expect(sumOf(facts.get('2026-12-18')!.plan)).toBe(60);
    expect(t.days).toBe(3);
  });
  it('înregistrat: cronometrul pe ziua lui, antrenamentul o singură dată, estimarea din Planner deloc', async () => {
    const t1 = await task('Raport', '2026-12-15', '10:00', 60);
    await put('focusSessions', { taskId: t1.id, startedAt: '2026-12-14T08:00:00Z', endedAt: '2026-12-14T08:40:00Z', pausedMs: 10 * 60000 });
    await patch('tasks', t1.id, { actualMinutes: 50 });
    const t2 = await task('Sală', '2026-12-15', '18:00', 60);
    await patch('tasks', t2.id, { movementSessionId: 's1', actualMinutes: 55 });
    await put('workouts', { kind: 'workout', type: 'strength', name: 'Sală', date: '2026-12-15', status: 'done', plannedSessionId: 's1', minutes: 48, exercises: [] });
    await put('workouts', { kind: 'activity', type: 'pilates', name: 'Bifat', date: '2026-12-15', status: 'done', fromTask: true, minutes: 30, exercises: [] });
    await put('books', { id: 'b', title: 'Carte', status: 'reading' });
    await put('readingSessions', { bookId: 'b', date: '2026-12-16', fromPage: 10, toPage: 35, minutes: 30 });
    const { t, facts } = view('week', TODAY);
    expect(sumOf(facts.get('2026-12-14')!.recorded)).toBe(30);
    expect(t.recorded).toBe(50 + 48 + 30);
    expect([t.done, t.pages]).toEqual([3, 25]); // 2 sarcini + activitatea fără sarcină
  });
});

describe('consecvența', () => {
  it('doar zilele programate, pe săptămâni pentru „de N ori”, cu săptămâna în curs în așteptare', async () => {
    await habit('zilnic'); await habit('luni', { frequency: { kind: 'weekdays', days: [1] } }); await habit('sport', { type: 'frequency', frequency: { kind: 'per_week', times: 2 } });
    for (const x of ['2026-12-07', '2026-12-08', '2026-12-14']) await log('zilnic', x);
    await log('zilnic', '2026-12-09', 0, 'missed');
    await log('luni', '2026-12-07');
    for (const x of ['2026-12-01', '2026-12-08', '2026-12-10', '2026-12-15']) await log('sport', x);
    const d = data('2026-12-01', '2026-12-31');
    const week = Object.fromEntries(habitRows(d, '2026-12-07', '2026-12-13', TODAY).map((r) => [r.habit.id, r]));
    expect(week.zilnic.consistency).toBeCloseTo(2 / 3);
    expect([week.zilnic.unlogged, week.luni.consistency, week.sport.consistency, week.sport.due]).toEqual([4, 1, 1, 2]);
    const cur = habitRows(d, '2026-12-14', '2026-12-20', TODAY).find((r) => r.habit.id === 'sport')!;
    expect([cur.consistency, cur.done, cur.due]).toEqual([null, 1, 2]);
    // luna: săptămâna 30 nov–6 dec ține de decembrie (1 din 2) + 7–13 dec (2 din 2)
    expect(habitRows(d, '2026-12-01', '2026-12-31', TODAY).find((r) => r.habit.id === 'sport')!.consistency).toBe(0.75);
  });
});

describe('comparația', () => {
  it('o perioadă în curs se compară cu la fel de multe zile; prea puține date = nimic', async () => {
    for (const x of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-12']) await task(x, x, null, null);
    await task('a', '2026-12-14', null, null);
    const { cmp } = view('week', TODAY);
    expect([cmp!.partial, cmp!.totals.done]).toEqual([true, 3]);
    expect(view('week', '2026-12-07').cmp).toBeNull();
  });
});

describe('momente', () => {
  it('data încheierii vine din jurnal; recordul cere un rezultat anterior; seria minimă e 7', async () => {
    (store as unknown as { now: () => Date }).now = () => new Date('2026-12-03T10:00:00Z');
    await put('goals', { id: 'g', title: 'Economii', category: 'x', period: 'year', measure: 'percent', status: 'active' });
    await patch('goals', 'g', { status: 'done' });
    (store as unknown as { now: () => Date }).now = () => new Date('2026-12-15T10:00:00Z');
    await patch('goals', 'g', { title: 'Fond' });
    const ex = (weight: number) => [{ id: 'e', key: 'leg press', name: 'Leg press', sets: [{ id: 's', done: true, weight, reps: 10 }] }];
    await put('workouts', { kind: 'workout', type: 'strength', name: 'A', date: '2026-11-20', status: 'done', exercises: ex(40) });
    await put('workouts', { kind: 'workout', type: 'strength', name: 'A', date: '2026-12-10', status: 'done', exercises: ex(50) });
    await habit('apa'); await habit('scurt');
    for (let i = 1; i <= 9; i++) await log('apa', `2026-12-0${i}`);
    for (let i = 1; i <= 4; i++) await log('scurt', `2026-12-0${i}`);
    const { d, facts, t, r, cmp } = view('month', TODAY);
    const ms = moments(d, facts, '2026-12-01', '2026-12-31', TODAY);
    expect(ms.map((m) => [m.kind, m.date])).toEqual([['goal', '2026-12-03'], ['streak', '2026-12-09'], ['record', '2026-12-10']]);
    expect(ms[2].note).toBe('Record: 50 kg, de la 40 kg');
    expect(moments(d, dayFacts(d, '2026-11-01', '2026-11-30', NOW), '2026-11-01', '2026-11-30', TODAY)).toEqual([]);
    const y = view('year', TODAY);
    expect(yearMoments(y.d, y.facts, 2026, TODAY).length).toBe(3);
    const chs = chapters(y.d, y.facts, 2026, '2026-11-25');
    expect([chs[0].empty, chs[10].state, chs[11].state]).toEqual([true, 'current', 'future']);
    const full = storySummary(d, 'month', r, t, cmp, ms, TODAY, undefined);
    expect(full).toContain('Leg press'); expect(full).not.toMatch(/lei/);
    const less = storySummary(d, 'month', r, t, cmp, ms, TODAY, { movement: false, habits: false, goals: false });
    expect(less).not.toMatch(/Leg press|Obiceiuri|apa|Fond/);
  });
  it('anul cu multe recurențe se calculează repede', async () => {
    for (let i = 0; i < 12; i++) await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2025-01-01', timezone: TZ, template: { kind: i ? 'task' : 'event', title: `R${i}`, isPriority: false, fixed: false, startTime: `${8 + i}:00`.padStart(5, '0'), durationMinutes: 30 } });
    const at = performance.now();
    const { t } = view('year', TODAY);
    const ms = performance.now() - at;
    console.log('an', Math.round(ms), 'ms');
    expect(t.program).toBe(350 * 30);
  });
});
