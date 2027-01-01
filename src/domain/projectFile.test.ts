import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { planNotifications } from './notifications';
import { exportProject, findTarget, importProject, parseProjectFile, planImport, TEMPLATE } from './projectFile';
import {
  addMilestone, addProjectFile, addProjectTask, budgetSummary, computeProgress, createProject, deleteProject, nextActions, nextStep, planTask, projectHealth, projectSections, quietProjectIds,
  saveExpense, saveProjectTask, setProjectStatus, shiftTask, taskToEdit, updateProject,
} from './projects';
import { moveTask, setDone, taskToDraft, updateTask } from './tasks';
import { tasksForDay } from './today';
import type { Permissions, UserProfile } from './types';

const TZ = 'Europe/Bucharest';
const NOW = new Date('2027-01-04T07:00:00Z');
const when = { today: '2027-01-04', tz: TZ };
let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); });
const T = (id: string) => store.get('tasks', id)!;
const P = (id: string) => store.get('projects', id)!;
const titles = (pid: string) => projectSections(pid, store.all('milestones'), store.all('tasks')).map((s) => s.tasks.map((t) => t.title));
const onDay = (d: string) => { const x = tasksForDay(store.all('tasks'), d, TZ); return [...x.scheduled, ...x.unscheduled].map((t) => t.id); };

describe('proiect ↔ Today și Planner', () => {
  it('creare → sarcină → planificare → finalizare din Today → progres, cu o singură înregistrare', async () => {
    const p = await createProject(store, { title: 'Nuntă' });
    const t = await addProjectTask(store, p, { title: 'Sună la locație' });
    await addProjectTask(store, p, { title: 'Fotograf' });
    expect(onDay('2027-01-04')).toEqual([]);
    await saveProjectTask(store, T(t.id), { ...taskToEdit(T(t.id), TZ), deadline: '2027-01-20' }, TZ);
    expect(onDay('2027-01-20')).toEqual([]); // termenul singur nu programează nimic
    await planTask(store, T(t.id), { date: '2027-01-04' }, TZ);
    expect(onDay('2027-01-04')).toEqual([t.id]);
    await moveTask(store, T(t.id), '2027-01-05', '10:00', TZ); // din Planner
    expect(onDay('2027-01-04')).toEqual([]);
    expect(taskToEdit(T(t.id), TZ)).toMatchObject({ date: '2027-01-05', time: '10:00', deadline: '2027-01-20' });
    await setDone(store, T(t.id), true); // din Today
    expect(computeProgress(P(p.id), [], store.all('tasks'))).toMatchObject({ tasksDone: 1, tasksTotal: 2, fraction: 0.5 });
    expect(store.all('tasks')).toHaveLength(2);
    await planTask(store, T(t.id), { date: null }, TZ);
    expect(T(t.id).status).toBe('done');
    expect(onDay('2027-01-05')).toEqual([]);
  });

  it('editarea din Today nu pierde grupul, subtaskurile sau prioritatea medie', async () => {
    const p = await createProject(store, { title: 'X' });
    const g = await addMilestone(store, p, { title: 'G' });
    const t = await addProjectTask(store, p, { title: 'A', milestoneId: g.id });
    await saveProjectTask(store, T(t.id), { ...taskToEdit(T(t.id), TZ), priority: 'medium', date: '2027-01-04', checklist: [{ id: '1', text: 'a', done: true }] }, TZ);
    await updateTask(store, T(t.id), { ...taskToDraft(T(t.id), TZ), title: 'B' }, TZ);
    expect(T(t.id)).toMatchObject({ title: 'B', milestoneId: g.id, priority: 'medium', checklist: [{ id: '1' }] });
  });

  it('pauza: fără pași recomandați, riscuri sau notificări; datele rămân', async () => {
    const p = await createProject(store, { title: 'X', deadline: '2027-01-01', startDate: '2026-12-01' });
    const t = await addProjectTask(store, p, { title: 'A', isPriority: true });
    await moveTask(store, T(t.id), '2027-01-04', '12:00', TZ);
    const plan = () => planNotifications({
      tasks: store.all('tasks'), categories: [], rituals: [], now: NOW, quietProjects: quietProjectIds(store.all('projects')),
      permissions: { proactive: {}, maxUnsolicitedPerDay: 3, quietHours: { start: '22:00', end: '07:00' } } as unknown as Permissions,
      profile: { timezone: TZ, dayStart: '08:00', dayEnd: '22:00' } as UserProfile,
    }).filter((n) => n.taskId === t.id);
    expect(plan().length).toBeGreaterThan(0);
    const before = T(t.id).start;
    await setProjectStatus(store, P(p.id), 'paused');
    expect(plan()).toEqual([]);
    expect(nextActions(store.all('projects'), [], store.all('tasks'), when)).toEqual([]);
    expect(projectHealth(P(p.id), [], store.all('tasks'), NOW, TZ)).toMatchObject({ status: 'paused', risks: [] });
    expect([T(t.id).start, P(p.id).deadline]).toEqual([before, '2027-01-01']);
    await setProjectStatus(store, P(p.id), 'active');
    expect(plan().length).toBeGreaterThan(0);
  });

  it('următorul pas și ordinea; mutarea la margine trece în grupul vecin', async () => {
    const p = await createProject(store, { title: 'X' });
    const g = await addMilestone(store, p, { title: 'G' });
    const [a, b] = [await addProjectTask(store, p, { title: 'a' }), await addProjectTask(store, p, { title: 'b' })];
    const c = await addProjectTask(store, p, { title: 'c', milestoneId: g.id });
    const next = () => nextStep(P(p.id), store.all('milestones'), store.all('tasks'), when)!.title;
    expect(next()).toBe('a');
    await shiftTask(store, T(b.id), -1);
    expect(titles(p.id)).toEqual([['b', 'a'], ['c']]);
    await shiftTask(store, T(a.id), 1);
    expect(titles(p.id)).toEqual([['b'], ['a', 'c']]);
    await addProjectTask(store, p, { title: 'd', milestoneId: g.id });
    expect(titles(p.id)[1]).toEqual(['a', 'c', 'd']);
    await planTask(store, T(c.id), { date: '2027-01-04' }, TZ);
    expect(next()).toBe('c');
    await planTask(store, T(b.id), { date: '2027-03-01' }, TZ);
    await planTask(store, T(c.id), { date: null }, TZ);
    expect(next()).toBe('a');
  });

  it('ștergerea cu opțiuni se anulează complet', async () => {
    const p = await createProject(store, { title: 'X' });
    const [a, b, c] = [await addProjectTask(store, p, { title: 'nedatată' }), await addProjectTask(store, p, { title: 'planificată' }), await addProjectTask(store, p, { title: 'gata' })];
    await addProjectFile(store, p, { name: 'f.pdf', mime: 'application/pdf', size: 10, dataUrl: 'data:application/pdf;base64,AA', kind: 'file' });
    await planTask(store, T(b.id), { date: '2027-01-04' }, TZ);
    await setDone(store, T(c.id), true);
    const e = await deleteProject(store, P(p.id), 'user', 'planned');
    const live = () => store.all('tasks').filter((t) => !t.deletedAt).map((t) => t.title);
    expect(live()).toEqual(['planificată', 'gata']);
    await store.undo(e.id);
    expect(live()).toHaveLength(3);
    expect(T(a.id).projectId).toBe(p.id);
    expect(store.all('projectFiles').filter((f) => !f.deletedAt)).toHaveLength(1);
  });
});

describe('buget', () => {
  it('avansul și plata finală țin de aceeași cheltuială; înregistrările vechi se citesc corect', async () => {
    const p = await createProject(store, { title: 'Nuntă', budgetMinor: 1000000 });
    await saveExpense(store, p, { title: 'Fotograf', estimateMinor: 300000, payments: [{ amountMinor: 100000, date: '2027-01-02' }], category: 'Furnizori' }, '2027-01-04');
    const id = P(p.id).expenses![0].id;
    const v = budgetSummary(P(p.id));
    expect([v.cost, v.paid, v.remaining, v.left]).toEqual([300000, 100000, 200000, 700000]);
    await saveExpense(store, P(p.id), { title: 'Fotograf', estimateMinor: 300000, payments: [...v.items[0].payments, { amountMinor: 200000, date: '2027-01-03' }], category: 'Furnizori' }, '2027-01-04', id);
    expect(budgetSummary(P(p.id))).toMatchObject({ cost: 300000, paid: 300000, remaining: 0 });
    await updateProject(store, P(p.id), { expenses: [{ id: 'v1', title: 'Rochie', amountMinor: 50000, date: '2026-12-01', kind: 'spent' }, { id: 'v2', title: 'Inele', amountMinor: 80000, date: '2026-12-01', kind: 'reserved' }] });
    expect(budgetSummary(P(p.id))).toMatchObject({ cost: 130000, paid: 50000, remaining: 80000 });
  });
});

describe('import și export', () => {
  const file = (x: object) => JSON.stringify({ kind: 'ora_project', schemaVersion: 1, project: x });
  const opt = { targetId: null, planDates: false, overwrite: false };

  it('modelul se importă; fără acord, datele nu intră în Planner', async () => {
    const f = parseProjectFile(JSON.stringify(TEMPLATE));
    const r = await importProject(store, f, opt, TZ, NOW);
    expect(r.plan.datedTasks).toBe(1);
    expect(onDay('2027-02-06')).toEqual([]);
    expect(titles(r.projectId)).toEqual([['O sarcină fără grup'], ['Vizită la locație', 'Contract fotograf'], ['Lista de invitați']]);
    expect(budgetSummary(P(r.projectId))).toMatchObject({ cost: 2000000, paid: 500000, remaining: 1500000 });
    await store.undo(r.actionId);
    expect(store.all('tasks').filter((t) => !t.deletedAt)).toHaveLength(0);
    const r2 = await importProject(store, f, { ...opt, planDates: true }, TZ, NOW);
    expect(onDay('2027-02-06')).toHaveLength(1);
    expect(r2.plan.newTasks).toHaveLength(4);
  });

  it('export → reimport: nimic de schimbat, în același proiect sau într-o altă instalare', async () => {
    const r = await importProject(store, parseProjectFile(JSON.stringify(TEMPLATE)), { ...opt, planDates: true }, TZ, NOW);
    const out = JSON.stringify(exportProject(store, P(r.projectId), TZ));
    const f = parseProjectFile(out);
    expect(findTarget(store.all('projects'), f)?.id).toBe(r.projectId);
    const again = planImport(store, f, { targetId: r.projectId, planDates: true, overwrite: true }, TZ, NOW);
    expect(again.ops).toEqual([]);
    const other = new Store(new MemoryAdapter()); await other.init();
    const o = await importProject(other, f, { ...opt, planDates: true }, TZ, NOW);
    expect(JSON.stringify(exportProject(other, other.get('projects', o.projectId)!, TZ))).toBe(out);
    expect(planImport(other, f, { targetId: o.projectId, planDates: true, overwrite: false }, TZ, NOW).ops).toEqual([]);
  });

  it('completare: umple golurile, nu atinge ce e finalizat sau diferit fără acord', async () => {
    const p = await createProject(store, { title: 'Vacanță', deadline: '2027-07-01' });
    const a = await addProjectTask(store, p, { title: 'Bilete' });
    const b = await addProjectTask(store, p, { title: 'Cazare' });
    await saveProjectTask(store, T(b.id), { ...taskToEdit(T(b.id), TZ), description: 'a mea' }, TZ);
    await setDone(store, T(a.id), true);
    const f = parseProjectFile(file({ title: 'vacanta', deadline: '2027-08-01', tasks: [{ title: 'bilete', description: 'nou' }, { title: 'Cazare', description: 'alta', deadline: '2027-05-01' }, 'Asigurare'] }));
    const target = findTarget(store.all('projects'), f)!;
    expect(target.id).toBe(p.id);
    const r = await importProject(store, f, { ...opt, targetId: p.id }, TZ, NOW);
    expect(r.plan).toMatchObject({ doneKept: 1, filled: [{ title: 'Cazare', fields: ['termenul'] }], conflicts: [{ title: 'Vacanță', fields: ['termenul'] }, { title: 'Cazare', fields: ['descrierea'] }] });
    expect([P(p.id).deadline, T(b.id).description, taskToEdit(T(b.id), TZ).deadline]).toEqual(['2027-07-01', 'a mea', '2027-05-01']);
    expect(T(a.id).description).toBeUndefined();
    await importProject(store, f, { ...opt, targetId: p.id, overwrite: true }, TZ, NOW);
    expect([P(p.id).deadline, T(b.id).description, T(a.id).description]).toEqual(['2027-08-01', 'alta', undefined]);
    expect(store.all('tasks').filter((t) => t.projectId === p.id)).toHaveLength(3);
  });

  it('respinge fișierele greșite cu un mesaj clar', () => {
    const bad = (x: object) => () => parseProjectFile(file(x));
    expect(() => parseProjectFile('nu')).toThrow(/JSON/);
    expect(() => parseProjectFile('{"kind":"ora_program"}')).toThrow(/nu e un proiect/);
    expect(bad({})).toThrow(/Titlul proiectului/);
    expect(bad({ title: 'X', tasks: [{ title: 'A', deadline: '2027-02-30' }] })).toThrow(/„A”.*data/);
    expect(bad({ title: 'X', links: ['javascript:alert(1)'] })).toThrow(/http/);
    expect(bad({ title: 'X', budget: { items: [{ title: 'F', paid: 10, payments: [{ amount: 10 }] }] } })).toThrow(/dubleze/);
    expect(parseProjectFile(file({ title: 'X', tasks: ['A', 'a '] })).tasks).toHaveLength(1);
  });
});
