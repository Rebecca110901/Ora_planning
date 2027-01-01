/**
 * Milo + Parallel Activities: „Cât crește aluatul, citesc 30 de minute.”,
 * „Vreau să ascult un audiobook în timp ce fac curățenie.”, „Îmi iau vitaminele în timpul programului de muncă.”
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { storeCalendar } from '@/domain/dayType';
import { createRecurrence, tasksWithOccurrences } from '../recurrence';
import { createTask } from '../tasks';
import { layoutDay } from '../timeline';
import { route } from './router';
import { describeDay, runTool } from './tools';

const TZ = 'Europe/Bucharest';
const NOW = new Date('2026-12-01T09:00:00Z');
const D = '2026-12-02';
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  const p = store.all('profile')[0];
  await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
});
const env = () => ({ store, profile: store.all('profile')[0], now: NOW });
const day = (d = D) => tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), d, d, storeCalendar(store));
const layout = (d = D) => layoutDay(day(d), d, TZ, { pxPerMinute: 1, dayStart: '06:00', dayEnd: '24:00', links: store.all('overlapLinks') });
const base = { kind: 'task' as const, isPriority: false, fixed: false, date: D };

describe('Milo înțelege activitățile paralele', () => {
  it('ruta include instrumentele de planificare pentru exprimările naturale', () => {
    for (const m of ['Cât crește aluatul de pizza, citesc 30 de minute.', 'Vreau să ascult un audiobook în timp ce fac curățenie.', 'Îmi iau vitaminele în timpul programului de muncă.']) {
      expect(route({ text: m, access: { cycle: false } }).groups).toContain('planner');
    }
  });

  it('„cât crește aluatul, citesc 30 de minute” → lectură integrată în Pizza, fără conflict', async () => {
    const pizza = await createTask(store, { ...base, title: 'Pizza timeee', startTime: '19:10', durationMinutes: 90 }, TZ);
    const input = { title: 'Lectură', date: D, start_time: '19:30', duration_minutes: 30, parallel_with: pizza.id, relation: 'nested' };
    // aceeași verificare fără relație → conflict de confirmat
    const plain = await runTool('create_task', { ...input, parallel_with: undefined, relation: undefined }, env());
    expect((plain as { reason: string }).reason).toBe('conflict');
    expect(store.all('tasks')).toHaveLength(1);
    const ok = await runTool('create_task', input, env(), true);
    expect(ok.status).toBe('done');
    expect((ok as { summary: string }).summary).toMatch(/integrată cu „Pizza timeee”/);
    const read = layout().blocks.find((b) => b.task.title === 'Lectură')!;
    expect(read.overlay).toBe(true);
    expect(read.nestedIn).toBe(pizza.id);
    expect(describeDay(store, D, store.all('profile')[0])).toMatch(/„Lectură” în „Pizza timeee”/);
    expect(describeDay(store, D, store.all('profile')[0])).not.toMatch(/ATENȚIE/);
  });

  it('fără oră de început: pornește odată cu activitatea principală', async () => {
    const clean = await createTask(store, { ...base, title: 'Curățenie', startTime: '10:00', durationMinutes: 60 }, TZ);
    const ok = await runTool('create_task', { title: 'Audiobook', date: D, parallel_with: clean.id, relation: 'parallel' }, env(), true);
    expect(ok.status).toBe('done');
    const L = layout();
    expect(L.groups).toHaveLength(1);
    expect(L.groups[0].kind).toBe('parallel');
    const a = store.all('tasks').find((t) => t.title === 'Audiobook')!;
    expect(a.start).toBe(clean.start);
    expect(a.end).toBe(clean.end);
  });

  it('vitaminele în timpul programului (recurent) → integrate în toate aparițiile', async () => {
    const e = await createRecurrence(store, { rule: { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] }, startDate: '2026-11-30', timezone: TZ, template: { kind: 'event', title: 'Program', isPriority: false, fixed: true, startTime: '08:00', durationMinutes: 480 } });
    const recId = e.changes[0].id;
    const ok = await runTool('create_recurring', { title: 'Vitamine', start_date: D, freq: 'weekdays', start_time: '11:00', duration_minutes: 20, parallel_with: `rec_${recId}_${D}`, relation: 'nested' }, env(), true);
    expect(ok.status).toBe('done');
    for (const d of [D, '2026-12-08']) {
      const v = layout(d).blocks.find((b) => b.task.title === 'Vitamine')!;
      expect(v.overlay).toBe(true);
    }
  });

  it('intervalul care nu încape → eroare explicativă, nu o modificare', async () => {
    const pizza = await createTask(store, { ...base, title: 'Pizza', startTime: '19:10', durationMinutes: 90 }, TZ);
    const r = await runTool('create_task', { title: 'Film', date: D, start_time: '20:00', duration_minutes: 120, parallel_with: pizza.id, relation: 'nested' }, env(), true);
    expect(r.status).toBe('error');
    expect(store.all('tasks')).toHaveLength(1);
  });

  it('set_overlap pentru două activități existente, cu confirmare', async () => {
    const a = await createTask(store, { ...base, title: 'Curățenie', startTime: '10:00', durationMinutes: 60 }, TZ);
    const b = await createTask(store, { ...base, title: 'Podcast', startTime: '10:15', durationMinutes: 30 }, TZ);
    const r = await runTool('set_overlap', { task_id: b.id, other_task_id: a.id, relation: 'parallel' }, env());
    expect(r.status).toBe('needs_confirmation');
    expect(store.all('overlapLinks')).toHaveLength(0);
    await runTool('set_overlap', { task_id: b.id, other_task_id: a.id, relation: 'parallel' }, env(), true);
    expect(layout().groups[0].kind).toBe('parallel');
  });
});
