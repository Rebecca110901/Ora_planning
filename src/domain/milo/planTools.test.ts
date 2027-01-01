import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { buildContext, runTool } from './tools';

const TZ = 'Europe/Bucharest';
const NOW = new Date('2026-12-01T09:00:00Z');
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  const p = store.all('profile')[0];
  await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
});
const env = () => ({ store, profile: store.all('profile')[0], now: NOW });

const plan = {
  title: 'Concurs', deadline: '2026-12-20',
  milestones: [
    { title: 'Legislație', tasks: [{ title: 'Legea 672', estimated_minutes: 120 }, { title: 'Norme', estimated_minutes: 90, sequential: true }] },
    { title: 'Simulări', depends_on_previous: true, tasks: [{ title: 'Test 1', estimated_minutes: 60 }] },
  ],
};

describe('unelte proiecte', () => {
  it('planul cere confirmare, raportează încadrarea și apoi creează totul', async () => {
    const r = await runTool('create_project_plan', plan, env());
    expect(r.status).toBe('needs_confirmation');
    expect((r as { summary: string }).summary).toMatch(/2 grupuri.*3 sarcini/);
    expect((r as { summary: string }).summary).toMatch(/timp liber până la termen/);
    expect(store.all('projects')).toHaveLength(0);
    const ok = await runTool('create_project_plan', plan, env(), true);
    expect(ok.status).toBe('done');
    expect(store.all('tasks').filter((t) => t.projectId)).toHaveLength(3);
    expect(buildContext(store, store.all('profile')[0], NOW)).toMatch(/PROIECTE[\s\S]*Concurs/);
  });

  it('move_task refuză programarea înaintea dependenței', async () => {
    await runTool('create_project_plan', plan, env(), true);
    const norme = store.all('tasks').find((t) => t.title === 'Norme')!;
    const r = await runTool('move_task', { task_id: norme.id, date: '2026-12-02', start_time: '10:00' }, env());
    expect(r).toMatchObject({ status: 'error' });
    expect((r as { message: string }).message).toMatch(/depinde de „Legea 672”/);
  });

  it('termenul proiectului nu se schimbă fără confirmare', async () => {
    await runTool('create_project_plan', plan, env(), true);
    const p = store.all('projects')[0];
    expect((await runTool('update_project', { project_id: p.id, deadline: '2027-01-10' }, env())).status).toBe('needs_confirmation');
    expect(store.get('projects', p.id)!.deadline).toBe('2026-12-20');
    expect((await runTool('update_project', { project_id: p.id, purpose: 'Postul' }, env())).status).toBe('done');
  });

  it('plan imposibil e semnalat', async () => {
    const r = await runTool('create_project_plan', { title: 'Mare', deadline: '2026-12-02', milestones: [{ title: 'Tot', tasks: Array.from({ length: 30 }, (_, i) => ({ title: `T${i}`, estimated_minutes: 120 })) }] }, env());
    expect((r as { summary: string }).summary).toMatch(/ATENȚIE: efortul estimat/);
  });

  it('respectă lipsa accesului la proiecte', async () => {
    const perm = store.all('permissions')[0];
    await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'permissions', id: perm.id, changes: { aiAccess: { ...perm.aiAccess, projects: false } } }] });
    expect(await runTool('create_project_plan', plan, env(), true)).toMatchObject({ status: 'error' });
  });
});

describe('unelte obiective', () => {
  it('progresul raportat se salvează; ținta cere confirmare', async () => {
    const c = await runTool('create_goal', { title: 'Fond de urgență', category: 'Finanțe', period: 'year', measure: 'savings', target: 10000 }, env(), true);
    const id = (c as { result: { goal_id: string } }).result.goal_id;
    expect((await runTool('update_goal', { goal_id: id, current: 2000 }, env())).status).toBe('done');
    expect(store.get('goals', id)!.current).toBe(2000);
    expect((await runTool('update_goal', { goal_id: id, target: 20000 }, env())).status).toBe('needs_confirmation');
    expect(store.get('goals', id)!.target).toBe(10000);
    expect(((await runTool('get_goal', { goal_id: id }, env())) as { result: string }).result).toMatch(/2\.000 din 10\.000/);
  });
});

describe('unelte obiceiuri', () => {
  it('creează cu confirmare, înregistrează ce spune ea, refuză viitorul', async () => {
    expect((await runTool('create_habit', { title: 'Apă', type: 'quantity', target: 2000, unit: 'ml' }, env())).status).toBe('needs_confirmation');
    const c = await runTool('create_habit', { title: 'Apă', type: 'quantity', target: 2000, unit: 'ml', reminder_times: ['11:00'] }, env(), true);
    const id = (c as { result: { habit_id: string } }).result.habit_id;
    const r = await runTool('log_habit', { habit_id: id, action: 'add', value: 500 }, env());
    expect(r.status).toBe('done');
    expect((r as { result: string }).result).toMatch(/500 \/ 2\.000 ml/);
    expect(await runTool('log_habit', { habit_id: id, action: 'add', value: 500, date: '2026-12-05' }, env())).toMatchObject({ status: 'error' });
    expect(buildContext(store, store.all('profile')[0], NOW)).toMatch(/OBICEIURI AZI/);
  });
});

describe('unelte notițe / inbox / căutare', () => {
  it('notiță fără alertă, inbox, căutare cu sursa', async () => {
    const n = await runTool('create_note', { title: 'Cărți de finanțe', checklist: ['Psihologia banilor'], tags: ['lectură'] }, env());
    expect(n.status).toBe('done');
    expect(store.all('tasks')).toHaveLength(0);
    await runTool('add_to_inbox', { text: 'poate un curs de excel' }, env());
    expect(store.all('inbox')[0].captureMode).toBe('conversation');
    const r = await runTool('search_data', { query: 'psihologia' }, env());
    expect((r as { result: string }).result).toMatch(/\[Notițe/);
    expect(((await runTool('search_data', { query: 'zzzz' }, env())) as { result: string }).result).toMatch(/Nimic găsit/);
  });
});

describe('unelte finanțe', () => {
  it('înregistrează ce spune ea, obligațiile și bugetele cer confirmare, viitorul e refuzat', async () => {
    const { createAccount } = await import('../finance');
    const acc = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 100000 });
    const food = store.all('financeCategories').find((c) => c.name === 'Alimente')!;
    const r = await runTool('add_transaction', { type: 'expense', amount: 45.5, account_id: acc.id, category_id: food.id, merchant: 'Lidl' }, env());
    expect(r.status).toBe('done');
    expect(store.all('transactions')[0].amountMinor).toBe(4550);
    expect(await runTool('add_transaction', { type: 'expense', amount: 10, account_id: acc.id, date: '2026-12-09' }, env())).toMatchObject({ status: 'error' });
    expect((await runTool('set_budget', { category_id: food.id, amount: 1500 }, env())).status).toBe('needs_confirmation');
    const ob = await runTool('add_obligation', { title: 'Internet', amount: 50, due_date: '2026-12-04', recurrence: 'monthly' }, env(), true);
    const oid = (ob as { result: { obligation_id: string } }).result.obligation_id;
    expect((await runTool('settle_obligation', { obligation_id: oid, account_id: acc.id }, env())).status).toBe('needs_confirmation');
    expect(((await runTool('get_finance', {}, env())) as { result: string }).result).toMatch(/Internet/);
  });
});
