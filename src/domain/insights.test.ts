import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { ensureDefaults } from '@/data/defaults';
import { addTransaction, contribute, createAccount, createSavingGoal, ensureFinanceDefaults } from './finance';
import { createHabit, toggleHabit, markMissed } from './habits';
import { collectInsightData, estimateAdvice, habitInsights, moneyInsights, periodRange, postponeInsights, previousRange, shiftRange, summaryText, timeInsights } from './insights';
import { createTask, setDone } from './tasks';

const TZ = 'Europe/Bucharest';
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  await ensureFinanceDefaults(store);
  const p = store.all('profile')[0];
  await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
});
const data = (from: string, to: string) => collectInsightData((c) => store.all(c), from, to);
const task = (title: string, date: string, startTime: string | null, durationMinutes: number | null, categoryId?: string) =>
  createTask(store, { kind: 'task', title, isPriority: false, fixed: false, date, startTime, durationMinutes, categoryId }, TZ);

describe('intervale', () => {
  it('săptămâna începe luni; luna și anul au capete corecte; navigarea și perioada anterioară', () => {
    const w = periodRange('week', '2026-12-03');
    expect([w.from, w.to]).toEqual(['2026-11-30', '2026-12-06']);
    expect(previousRange('week', w).from).toBe('2026-11-23');
    const m = periodRange('month', '2026-02-10');
    expect([m.from, m.to]).toEqual(['2026-02-01', '2026-02-28']);
    expect(previousRange('month', periodRange('month', '2026-01-15')).from).toBe('2025-12-01');
    expect(shiftRange('year', periodRange('year', '2026-05-01'), 1).from).toBe('2027-01-01');
  });
});

describe('timp', () => {
  it('suprapunerile se numără o dată; sarcinile anulate nu intră; categoriile se adună', async () => {
    const cat = store.all('categories')[0].id;
    await task('A', '2026-12-01', '10:00', 60, cat);
    await task('B', '2026-12-01', '10:30', 60, cat); // suprapunere 30 min
    const c = await task('C', '2026-12-02', '09:00', 120);
    await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: c.id, changes: { status: 'cancelled' } }] });
    const t = timeInsights(data('2026-11-30', '2026-12-06'), periodRange('week', '2026-12-01'));
    expect(t.plannedMinutes).toBe(90);
    expect(t.byCategory).toEqual([{ categoryId: cat, minutes: 90 }]);
  });

  it('timpul efectiv vine doar din durate măsurate; sfatul cere ≥3 măsurători', async () => {
    const cat = store.all('categories')[0].id;
    for (const [i, actual] of [90, 80, 100].entries()) {
      const t = await task(`S${i}`, '2026-12-01', `1${i}:00`, 60, cat);
      await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { actualMinutes: actual } }] });
      await setDone(store, store.get('tasks', t.id)!, true);
    }
    const d2 = await task('Fără timer', '2026-12-02', '09:00', 30, cat);
    await setDone(store, d2, true);
    const t = timeInsights(data('2026-11-30', '2026-12-06'), periodRange('week', '2026-12-01'));
    expect(t.doneCount).toBe(4);
    expect(t.measuredCount).toBe(3);
    expect(t.estimateVsActual[0]).toMatchObject({ estimated: 180, actual: 270, count: 3 });
    expect(estimateAdvice(t.estimateVsActual, () => 'Studiu')[0]).toMatch(/50% mai mult/);
    expect(estimateAdvice(t.estimateVsActual.map((x) => ({ ...x, count: 2 })), () => 'Studiu')).toEqual([]);
  });
});

describe('amânări', () => {
  it('numără amânările și restanțele fără să le eticheteze', async () => {
    const t = await task('Raport', '2026-12-01', '10:00', 60);
    await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { postponeCount: 3 } }] });
    const p = postponeInsights(data('2026-11-30', '2026-12-06'), periodRange('week', '2026-12-01'), new Date('2026-12-03T12:00:00Z'));
    expect(p).toMatchObject({ postponedTasks: 1, totalPostpones: 3, overdue: 1, recoverMinutes: 60 });
  });
});

describe('obiceiuri', () => {
  it('consecvența exclude zilele neînregistrate', async () => {
    const h = await createHabit(store, { title: 'Apă', type: 'check', color: '#000', icon: 'drop', frequency: { kind: 'daily' } }, '2026-11-30');
    await toggleHabit(store, h, '2026-11-30');
    await toggleHabit(store, store.get('habits', h.id)!, '2026-12-01');
    await markMissed(store, store.get('habits', h.id)!, '2026-12-02');
    const r = habitInsights(data('2026-11-30', '2026-12-06'), periodRange('week', '2026-12-01'), '2026-12-04');
    expect(r.rows[0].consistency).toBeCloseTo(2 / 3);
    expect(r.rows[0].unlogged).toBeGreaterThan(0);
    expect(r.average).toBeCloseTo(2 / 3);
  });
});

describe('bani', () => {
  it('rambursările scad cheltuiala; economiile vin din contribuții; transferurile nu sunt cheltuieli', async () => {
    const bank = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 500000 });
    const cat = store.all('financeCategories')[0].id;
    await addTransaction(store, { type: 'income', amountMinor: 400000, accountId: bank.id, date: '2026-12-01' });
    const e = await addTransaction(store, { type: 'expense', amountMinor: 20000, accountId: bank.id, date: '2026-12-02', categoryId: cat });
    await addTransaction(store, { type: 'refund', amountMinor: 5000, accountId: bank.id, date: '2026-12-03', refundOfId: e.id });
    const g = await createSavingGoal(store, { title: 'Vacanță', targetMinor: 100000 });
    await contribute(store, g, 30000, '2026-12-04');
    const m = moneyInsights(data('2026-12-01', '2026-12-31'), periodRange('month', '2026-12-10'));
    expect(m).toMatchObject({ income: 400000, expense: 15000, saved: 30000 });
    expect(m.byCategory).toEqual([{ categoryId: cat, amount: 15000 }]);
  });
});

describe('rezumat pentru Milo', () => {
  it('nu conține date despre ciclu și spune explicit când lipsesc datele', async () => {
    const r = periodRange('week', '2026-12-01');
    const s = summaryText(data(previousRange('week', r).from, r.to), r, previousRange('week', r), new Date('2026-12-03T10:00:00Z'));
    expect(s).toMatch(/fără date/);
    expect(s).not.toMatch(/ciclu|menstru/i);
  });
});
