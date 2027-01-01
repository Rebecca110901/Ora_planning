import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { storeCalendar } from '@/domain/dayType';
import { DEFAULT_RITUALS, ensureDefaults } from '@/data/defaults';
import { createAccount, createObligation, ensureFinanceDefaults } from './finance';
import { capture } from './inbox';
import { collectInsightData, periodRange, quarterName } from './insights';
import { planNotifications } from './notifications';
import { tasksWithOccurrences } from './recurrence';
import { aheadRange, isQuarterStart, lookAhead, periodicRitualFor, reportRange } from './reports';
import { createTask } from './tasks';
import { toLocalTime } from './time';
import type { Ritual } from './types';

const TZ = 'Europe/Bucharest';
const rituals = (over: Partial<Record<Ritual['kind'], boolean>> = {}) =>
  DEFAULT_RITUALS.map((r, i) => ({ ...r, id: `r${i}`, enabled: over[r.kind] ?? r.enabled, createdAt: '', updatedAt: '' })) as unknown as Ritual[];

describe('intervale de raport', () => {
  it('weekly = săptămâna curentă; monthly = luna trecută; quarterly = trimestrul trecut', () => {
    expect(reportRange('week', '2026-12-06')).toMatchObject({ from: '2026-11-30', to: '2026-12-06' });
    expect(reportRange('month', '2027-01-01')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    const q = reportRange('quarter', '2027-01-01');
    expect(q).toMatchObject({ from: '2026-10-01', to: '2026-12-31' });
    expect(quarterName(q)).toBe('T4 2026');
    expect(aheadRange('quarter', q)).toMatchObject({ from: '2027-01-01', to: '2027-03-31' });
    expect(periodRange('quarter', '2026-05-15')).toMatchObject({ from: '2026-04-01', to: '2026-06-30' });
  });
});

describe('notificări lunare / trimestriale', () => {
  it('pe 1 la 09:00; pe 1 al trimestrului se combină într-una singură', () => {
    expect(periodicRitualFor('2026-12-15', rituals())).toBeNull();
    expect(periodicRitualFor('2026-12-01', rituals())).toMatchObject({ time: '09:00', title: 'Monthly Reset', url: '/report?kind=month' });
    expect(isQuarterStart('2027-01-01')).toBe(true);
    expect(periodicRitualFor('2027-01-01', rituals())).toMatchObject({ title: 'Monthly Reset & Quarterly Review', url: '/report?kind=month&quarter=1' });
    expect(periodicRitualFor('2027-01-01', rituals({ monthly: false }))).toMatchObject({ title: 'Quarterly Review' });
    expect(periodicRitualFor('2027-01-01', rituals({ monthly: false, quarterly: false }))).toBeNull();
  });

  it('apare în planul de notificări, cu Weekly Reset deschizând raportul', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    await ensureDefaults(store);
    const p = store.all('profile')[0];
    await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
    const now = new Date('2026-12-30T08:00:00Z');
    const plan = planNotifications({
      tasks: tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), '2026-12-30', '2027-01-05', storeCalendar(store)),
      categories: store.all('categories'), rituals: store.all('rituals'), permissions: store.all('permissions')[0], profile: store.all('profile')[0], now,
    });
    const periodic = plan.find((n) => n.key === 'ritual:periodic:2027-01-01');
    expect(periodic?.title).toBe('Monthly Reset & Quarterly Review');
    expect(toLocalTime(periodic!.fireAt, TZ)).toBe('09:00');
    expect(plan.find((n) => n.key === 'ritual:weekly:2027-01-03')?.url).toBe('/report?kind=week');
  });
});

describe('ce urmează', () => {
  let store: Store;
  beforeEach(async () => {
    store = new Store(new MemoryAdapter());
    await store.init();
    await ensureDefaults(store);
    await ensureFinanceDefaults(store);
    const p = store.all('profile')[0];
    await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
  });

  it('termene, plăți și Inbox-ul netriat din săptămâna următoare', async () => {
    await createTask(store, { kind: 'task', title: 'Raport audit', isPriority: true, fixed: false, date: '2026-12-08', startTime: '10:00', durationMinutes: 60, deadline: '2026-12-10' }, TZ);
    await createTask(store, { kind: 'task', title: 'Departe', isPriority: false, fixed: false, date: '2026-12-20', startTime: null, durationMinutes: null, deadline: '2026-12-20' }, TZ);
    await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 0 });
    await createObligation(store, { title: 'Internet', amountMinor: 5000, dueDate: '2026-12-09', recurrenceRule: 'monthly' });
    await capture(store, 'cumpără baterii', 'text');
    const r = reportRange('week', '2026-12-06');
    const ahead = aheadRange('week', r);
    const d = collectInsightData((c) => store.all(c), r.from, ahead.to);
    const n = lookAhead(d, ahead, store.all('obligations'), store.all('inbox'), '2026-12-06');
    expect(n.deadlines.map((t) => t.title)).toEqual(['Raport audit']);
    expect(n.payments.map((o) => o.title)).toEqual(['Internet']);
    expect(n.paymentsTotal).toBe(5000);
    expect(n.inboxOpen).toBe(1);
    expect(n.priorities).toBe(1);
    expect(n.plannedMinutes).toBe(60);
  });

  it('migrarea pune Monthly/Quarterly la 09:00 pentru datele existente', async () => {
    const m = store.all('rituals').find((r) => r.kind === 'monthly')!;
    await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'rituals', id: m.id, changes: { time: null } }] });
    await ensureDefaults(store);
    expect(store.all('rituals').find((r) => r.kind === 'monthly')!.time).toBe('09:00');
  });
});
