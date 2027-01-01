import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { storeCalendar } from '@/domain/dayType';
import { affectedFromEntry, overlapPairs, pendingOverlaps, refOf, relationBetween, setRelation, unresolvedConflicts } from './parallel';
import { createRecurrence, tasksWithOccurrences } from './recurrence';
import { createTask, deleteTask, moveTask, setDone, updateTask, taskToDraft, type TaskDraft } from './tasks';
import { layoutDay, STACK } from './timeline';
import { dayIndicators } from './today';
import { timeInsights } from './insights';
import type { Task } from './types';

const TZ = 'Europe/Bucharest';
const D = '2026-12-18';
const draft = (o: Partial<TaskDraft> = {}): TaskDraft => ({ kind: 'task', title: 'X', isPriority: false, fixed: false, date: D, startTime: '10:00', durationMinutes: 60, ...o });

let store: Store;
const day = (date = D) => tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), date, date, storeCalendar(store));
const byTitle = (list: Task[], title: string) => list.find((t) => t.title === title)!;
const layout = (date = D) => layoutDay(day(date), date, TZ, { pxPerMinute: 1, dayStart: '06:00', dayEnd: '24:00', links: store.all('overlapLinks') });

beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
});

describe('Nested Activities', () => {
  it('Pizza timeee 19:10–20:40 cu lectura 19:30–20:00 în interior, la ora reală', async () => {
    await createTask(store, draft({ title: 'Pizza timeee', startTime: '19:10', durationMinutes: 90 }), TZ);
    const read = await createTask(store, draft({ title: 'Lectură', startTime: '19:30', durationMinutes: 30 }), TZ);
    expect(pendingOverlaps(store, D, TZ, { taskIds: new Set([read.id]), recIds: new Set() })).toHaveLength(1);
    // înainte de confirmare: simultane, fără conflict, stivuite
    expect(layout().groups[0].kind).toBe('overlap');

    const [pizza, lect] = [byTitle(day(), 'Pizza timeee'), byTitle(day(), 'Lectură')];
    await setRelation(store, lect, pizza, 'nested', 'day', D);
    const L = layout();
    const p = L.blocks.find((b) => b.task.title === 'Pizza timeee')!;
    const r = L.blocks.find((b) => b.task.title === 'Lectură')!;
    expect(L.groups).toHaveLength(0);
    expect(p.width).toBe(1);
    expect(p.hasNested).toBe(true);
    expect(r.overlay).toBe(true);
    expect(r.nestedIn).toBe(pizza.id);
    expect(r.left).toBeGreaterThan(0);
    expect(r.top - p.top).toBeCloseTo(20); // 19:30 − 19:10 la 1 px/min
    expect(r.height).toBeCloseTo(30);
    expect(r.conflict || p.conflict).toBe(false);
    // nu mai e de confirmat; nu e conflict pentru Today
    expect(pendingOverlaps(store, D, TZ, { taskIds: new Set([read.id]), recIds: new Set() })).toHaveLength(0);
    expect(unresolvedConflicts(day(), TZ, store.all('overlapLinks'))).toHaveLength(0);
  });

  it('fiecare rămâne independentă: bifa, editarea, mutarea', async () => {
    const pizza = await createTask(store, draft({ title: 'Pizza', startTime: '19:10', durationMinutes: 90 }), TZ);
    const read = await createTask(store, draft({ title: 'Lectură', startTime: '19:30', durationMinutes: 30 }), TZ);
    await setRelation(store, store.get('tasks', read.id)!, store.get('tasks', pizza.id)!, 'nested', 'day', D);
    await setDone(store, store.get('tasks', read.id)!, true);
    expect(store.get('tasks', pizza.id)!.status).toBe('planned');
    await updateTask(store, store.get('tasks', read.id)!, { ...taskToDraft(store.get('tasks', read.id)!, TZ), title: 'Lectură — cap. 3' }, TZ);
    expect(store.get('tasks', pizza.id)!.title).toBe('Pizza');
    // mutată în afara intervalului: nu mai e integrată; relația rămâne memorată
    await moveTask(store, store.get('tasks', read.id)!, D, '21:00', TZ);
    const L = layout();
    expect(L.blocks.find((b) => b.task.id === read.id)!.overlay).toBeFalsy();
    expect(store.all('overlapLinks')).toHaveLength(1);
  });

  it('refuză integrarea când intervalele nu permit', async () => {
    const a = await createTask(store, draft({ title: 'A', startTime: '10:00', durationMinutes: 60 }), TZ);
    const b = await createTask(store, draft({ title: 'B', startTime: '10:30', durationMinutes: 60 }), TZ);
    await expect(setRelation(store, store.get('tasks', a.id)!, store.get('tasks', b.id)!, 'nested', 'day', D)).rejects.toThrow(/încapă/);
  });

  it('suplimentele rămân integrate automat (fără confirmare)', async () => {
    await createTask(store, draft({ title: 'Program', startTime: '08:00', durationMinutes: 480, kind: 'event' }), TZ);
    const v = await createTask(store, draft({ title: 'Vitamina D', startTime: '11:00', durationMinutes: 5 }), TZ);
    const L = layout();
    expect(L.blocks.find((b) => b.task.id === v.id)!.overlay).toBe(true);
    expect(pendingOverlaps(store, D, TZ, { taskIds: new Set([v.id]), recIds: new Set() })).toHaveLength(0);
  });
});

describe('Stacked Activities', () => {
  it('pe toată lățimea, stivuite vertical, fără să acopere activitatea următoare; orele reale neschimbate', async () => {
    const clean = await createTask(store, draft({ title: 'Curățenie', startTime: '10:00', durationMinutes: 60 }), TZ);
    const book = await createTask(store, draft({ title: 'Audiobook', startTime: '10:00', durationMinutes: 45 }), TZ);
    await createTask(store, draft({ title: 'Prânz', startTime: '11:00', durationMinutes: 30 }), TZ);
    await setRelation(store, store.get('tasks', book.id)!, store.get('tasks', clean.id)!, 'parallel', 'day', D);
    const L = layout();
    const [c, a, p] = ['Curățenie', 'Audiobook', 'Prânz'].map((t) => L.blocks.find((b) => b.task.title === t)!);
    expect(L.groups).toHaveLength(1);
    expect(L.groups[0].kind).toBe('parallel');
    expect(c.width).toBe(1);
    expect(a.width).toBe(1);
    expect(a.top).toBeGreaterThanOrEqual(c.top + c.height); // stivuite, nu alăturate
    expect(p.top).toBeGreaterThanOrEqual(a.top + a.height); // grupul nu acoperă ce urmează
    expect(L.groups[0].height).toBeGreaterThanOrEqual(STACK.header + 2 * STACK.card);
    expect(c.parallel && a.parallel).toBe(true);
    expect(c.conflict || a.conflict).toBe(false);
    // orele reale nu se modifică
    expect(store.get('tasks', clean.id)!.start).toBe(clean.start);
    expect(store.get('tasks', book.id)!.end).toBe(book.end);
    // timpul ocupat nu se dublează
    expect(dayIndicators(day(), [], D, { timezone: TZ, dayStart: '07:00', dayEnd: '23:00' }).plannedMinutes).toBe(90);
  });

  it('trei suprapuneri simultan + un conflict păstrat', async () => {
    const a = await createTask(store, draft({ title: 'A', startTime: '14:00', durationMinutes: 120 }), TZ);
    const b = await createTask(store, draft({ title: 'B', startTime: '14:30', durationMinutes: 60 }), TZ);
    const c = await createTask(store, draft({ title: 'C', startTime: '15:00', durationMinutes: 60 }), TZ);
    expect(overlapPairs(day(), D, TZ, [])).toHaveLength(3);
    await setRelation(store, store.get('tasks', b.id)!, store.get('tasks', a.id)!, 'parallel', 'day', D);
    await setRelation(store, store.get('tasks', c.id)!, store.get('tasks', a.id)!, 'parallel', 'day', D);
    await setRelation(store, store.get('tasks', c.id)!, store.get('tasks', b.id)!, 'conflict', 'day', D);
    const L = layout();
    expect(L.groups).toHaveLength(1);
    expect(L.groups[0].count).toBe(3);
    expect(L.groups[0].kind).toBe('conflict'); // conflictul păstrat rămâne vizibil
    expect(unresolvedConflicts(day(), TZ, store.all('overlapLinks'))).toHaveLength(1);
    // nimic de reconfirmat
    expect(pendingOverlaps(store, D, TZ, { taskIds: new Set([a.id, b.id, c.id]), recIds: new Set() })).toHaveLength(0);
    const tops = L.blocks.map((x) => [x.top, x.top + x.height]).sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < tops.length; i++) expect(tops[i][0]).toBeGreaterThanOrEqual(tops[i - 1][1]);
  });

  it('vederea săptămânală păstrează benzile', async () => {
    await createTask(store, draft({ title: 'A', startTime: '10:00', durationMinutes: 60 }), TZ);
    await createTask(store, draft({ title: 'B', startTime: '10:00', durationMinutes: 60 }), TZ);
    const L = layoutDay(day(), D, TZ, { pxPerMinute: 1, dayStart: '06:00', dayEnd: '24:00', mode: 'lanes' });
    expect(L.blocks.map((b) => b.width)).toEqual([0.5, 0.5]);
    expect(L.groups).toHaveLength(0);
  });
});

describe('activități recurente', () => {
  const recurring = async (title: string, start: string, minutes: number) => {
    const e = await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: '2026-12-14', timezone: TZ, template: { kind: 'task', title, isPriority: false, fixed: false, startTime: start, durationMinutes: minutes } });
    return e.changes[0].id;
  };

  it('doar pentru ziua respectivă vs. toate aparițiile viitoare', async () => {
    await recurring('Curățenie', '18:00', 60);
    await recurring('Podcast', '18:00', 30);
    const pair = (date: string) => [byTitle(day(date), 'Curățenie'), byTitle(day(date), 'Podcast')] as const;

    const [c1, p1] = pair(D);
    await setRelation(store, p1, c1, 'parallel', 'day', D);
    expect(relationBetween(...pair(D), D, store.all('overlapLinks'))?.mode).toBe('parallel');
    expect(relationBetween(...pair('2026-12-19'), '2026-12-19', store.all('overlapLinks'))).toBeNull();

    await setRelation(store, p1, c1, 'parallel', 'series', '2026-12-19');
    expect(relationBetween(...pair('2026-12-25'), '2026-12-25', store.all('overlapLinks'))?.mode).toBe('parallel');
    expect(relationBetween(...pair('2026-12-15'), '2026-12-15', store.all('overlapLinks'))).toBeNull(); // trecutul nu se schimbă
    expect(refOf(c1)).toMatch(/^r:/);
  });

  it('relația rămâne și după ce o apariție devine reală (editată / bifată)', async () => {
    await recurring('Curățenie', '18:00', 60);
    await recurring('Podcast', '18:00', 30);
    const [c, p] = [byTitle(day(), 'Curățenie'), byTitle(day(), 'Podcast')];
    await setRelation(store, p, c, 'nested', 'series', D, c);
    await setDone(store, byTitle(day(), 'Podcast'), true); // materializează apariția
    const real = byTitle(day(), 'Podcast');
    expect(real.virtual).toBeFalsy();
    const L = layout();
    expect(L.blocks.find((b) => b.task.id === real.id)!.overlay).toBe(true);
    expect(layout('2026-12-20').blocks.find((b) => b.task.title === 'Podcast')!.overlay).toBe(true);
  });

  it('o serie nouă care se suprapune e detectată pentru confirmare', async () => {
    await createTask(store, draft({ title: 'Ședință', startTime: '18:15', durationMinutes: 30 }), TZ);
    const e = await createRecurrence(store, { rule: { freq: 'daily', interval: 1 }, startDate: D, timezone: TZ, template: { kind: 'task', title: 'Plimbare', isPriority: false, fixed: false, startTime: '18:00', durationMinutes: 60 } });
    const p = pendingOverlaps(store, D, TZ, affectedFromEntry(e));
    expect(p).toHaveLength(1);
    expect(p[0].a.title).toBe('Plimbare');
  });
});

describe('date și statistici', () => {
  it('ștergerea unei activități nu șterge legăturile (undo o readuce cu tot cu relație)', async () => {
    const a = await createTask(store, draft({ title: 'A', startTime: '10:00', durationMinutes: 60 }), TZ);
    const b = await createTask(store, draft({ title: 'B', startTime: '10:00', durationMinutes: 60 }), TZ);
    await setRelation(store, store.get('tasks', a.id)!, store.get('tasks', b.id)!, 'parallel', 'day', D);
    const e = await deleteTask(store, store.get('tasks', b.id)!);
    await store.undo(e.id);
    expect(layout().groups[0].kind).toBe('parallel');
  });

  it('timpul total nu se dublează; pe categorii fiecare activitate își păstrează durata', async () => {
    const cat = { ...store.base('manual'), name: 'Casă', color: 'sage', order: 0 };
    const cat2 = { ...store.base('manual'), name: 'Lectură', color: 'moss', order: 1 };
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'put', collection: 'categories', record: cat }, { type: 'put', collection: 'categories', record: cat2 }] });
    const a = await createTask(store, draft({ title: 'Curățenie', startTime: '10:00', durationMinutes: 60, categoryId: cat.id }), TZ);
    const b = await createTask(store, draft({ title: 'Audiobook', startTime: '10:00', durationMinutes: 60, categoryId: cat2.id }), TZ);
    const c = await createTask(store, draft({ title: 'Rufe', startTime: '10:30', durationMinutes: 60, categoryId: cat.id }), TZ);
    await setRelation(store, store.get('tasks', a.id)!, store.get('tasks', b.id)!, 'parallel', 'day', D);
    await setRelation(store, store.get('tasks', a.id)!, store.get('tasks', c.id)!, 'parallel', 'day', D);
    const data = {
      tasks: day(), blocks: [], categories: store.all('categories'), habits: [], habitLogs: [], transactions: [], financeCategories: [], savingGoals: [],
      goals: [], goalLinks: [], projects: [], milestones: [], meals: [], recipes: [], overlapLinks: store.all('overlapLinks'),
      profile: { timezone: TZ, dayStart: '07:00', dayEnd: '23:00' } as never,
    };
    const ti = timeInsights(data, { from: D, to: D, label: D });
    expect(ti.plannedMinutes).toBe(90);
    expect(ti.byCategory.find((x) => x.categoryId === cat.id)!.minutes).toBe(120); // 60 + 60, deși se suprapun 30 min
    expect(ti.byCategory.find((x) => x.categoryId === cat2.id)!.minutes).toBe(60);
  });
});
