import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { createGoal, deleteGoal, goalProgress, linkToGoal, setGoalCurrent, toggleCheckpoint, addCheckpoint, unlinkFromGoal, setLinkWeight, toggleTaskGoal, periodRange } from './goals';
import {
  addMilestone, addProjectTask, blockersFor, computeProgress, createProject, createProjectPlan, dependencyViolation,
  deleteProject, nextStep, projectHealth, setTaskDependencies, updateMilestone,
} from './projects';
import { createTask, moveTask, setDone } from './tasks';
import { localToInstant } from './time';

const TZ = 'Europe/Bucharest';
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
});

const T = (id: string) => store.get('tasks', id)!;
const P = (id: string) => store.get('projects', id)!;
const data = () => ({ links: store.all('goalLinks'), projects: store.all('projects'), milestones: store.all('milestones'), tasks: store.all('tasks') });

describe('progres proiect', () => {
  it('fără date → null, explicat', async () => {
    const p = await createProject(store, { title: 'Concurs' });
    expect(computeProgress(p, [], []).fraction).toBeNull();
  });

  it('se bazează pe efort, nu pe numărul de bife', async () => {
    const p = await createProject(store, { title: 'Concurs' });
    const a = await addProjectTask(store, p, { title: 'Recapitulare', estimatedMinutes: 180 });
    await addProjectTask(store, p, { title: 'Formular', estimatedMinutes: 20 });
    await setDone(store, T(a.id), true);
    const pr = computeProgress(P(p.id), store.all('milestones'), store.all('tasks'));
    expect(pr.fraction).toBeCloseTo(180 / 200);
    expect(pr.tasksDone).toBe(1);
  });

  it('schimbarea ponderilor recalculează progresul', async () => {
    const p = await createProject(store, { title: 'Nuntă' });
    const m1 = await addMilestone(store, p, { title: 'Locație', weight: 1 });
    const m2 = await addMilestone(store, p, { title: 'Invitații', weight: 1 });
    const t = await addProjectTask(store, p, { title: 'Semnat contract', milestoneId: m1.id, estimatedMinutes: 60 });
    await addProjectTask(store, p, { title: 'Design', milestoneId: m2.id, estimatedMinutes: 60 });
    await setDone(store, T(t.id), true);
    expect(computeProgress(P(p.id), store.all('milestones'), store.all('tasks')).fraction).toBeCloseTo(0.5);
    await updateMilestone(store, store.get('milestones', m1.id)!, { weight: 3 });
    expect(computeProgress(P(p.id), store.all('milestones'), store.all('tasks')).fraction).toBeCloseTo(0.75);
  });

  it('finalizarea unei sarcini din Today se propagă la proiect și la obiectiv', async () => {
    const p = await createProject(store, { title: 'Curs' });
    const t = await addProjectTask(store, p, { title: 'Modulul 1', estimatedMinutes: 60 });
    await addProjectTask(store, p, { title: 'Modulul 2', estimatedMinutes: 60 });
    const g = await createGoal(store, { title: 'Dezvoltare', category: 'Dezvoltare', period: 'year', measure: 'percent' }, '2026-12-01');
    await linkToGoal(store, g, 'project', p.id, 1);
    // programată din Planner, apoi bifată din Today
    await moveTask(store, T(t.id), '2026-12-02', '10:00', TZ);
    await setDone(store, T(t.id), true);
    expect(goalProgress(store.get('goals', g.id)!, data(), TZ).fraction).toBeCloseTo(0.5);
  });
});

describe('dependențe', () => {
  it('sarcina blocată nu se programează înainte de dependență', async () => {
    const p = await createProject(store, { title: 'Renovare' });
    const a = await addProjectTask(store, p, { title: 'Demolare', estimatedMinutes: 120 });
    const b = await addProjectTask(store, p, { title: 'Zugrăvit', estimatedMinutes: 120 });
    await setTaskDependencies(store, T(b.id), [a.id]);
    expect(blockersFor(T(b.id), store.all('tasks'), []).map((x) => x.title)).toEqual(['Demolare']);
    expect(dependencyViolation(T(b.id), localToInstant('2026-12-05', '10:00', TZ), store.all('tasks'), [], TZ)).toMatch(/nu e încă programată/);
    await moveTask(store, T(a.id), '2026-12-05', '09:00', TZ);
    expect(dependencyViolation(T(b.id), localToInstant('2026-12-05', '10:00', TZ), store.all('tasks'), [], TZ)).toMatch(/se termină abia/);
    expect(dependencyViolation(T(b.id), localToInstant('2026-12-05', '11:00', TZ), store.all('tasks'), [], TZ)).toBeNull();
    expect(nextStep(P(p.id), [], store.all('tasks'))?.id).toBe(a.id);
  });

  it('refuză dependențele circulare', async () => {
    const p = await createProject(store, { title: 'X' });
    const a = await addProjectTask(store, p, { title: 'A' });
    const b = await addProjectTask(store, p, { title: 'B' });
    await setTaskDependencies(store, T(b.id), [a.id]);
    await expect(setTaskDependencies(store, T(a.id), [b.id])).rejects.toThrow(/cerc/);
  });

  it('etapa dependentă blochează sarcinile ei', async () => {
    const p = await createProject(store, { title: 'Y' });
    const m1 = await addMilestone(store, p, { title: 'Plan' });
    const m2 = await addMilestone(store, p, { title: 'Execuție', dependsOn: [m1.id] });
    await addProjectTask(store, p, { title: 'Schiță', milestoneId: m1.id });
    const t2 = await addProjectTask(store, p, { title: 'Construcție', milestoneId: m2.id });
    expect(blockersFor(T(t2.id), store.all('tasks'), store.all('milestones'))[0].title).toBe('Plan');
  });
});

describe('sănătate', () => {
  it('plan imposibil → avertizare, nu suprapuneri ascunse', async () => {
    const p = await createProject(store, { title: 'Teză', startDate: '2026-11-01', deadline: '2026-12-03' });
    await addProjectTask(store, p, { title: 'Scris', estimatedMinutes: 20 * 60 });
    const h = projectHealth(P(p.id), [], store.all('tasks'), new Date('2026-12-01T08:00:00Z'), TZ, () => 120);
    expect(h.status).toBe('impossible');
    expect(h.risks[0]).toMatch(/depășește timpul liber/);
    expect(h.assumptions.length).toBeGreaterThan(0);
  });

  it('fără termen sau fără date → spune că lipsesc datele', async () => {
    const p = await createProject(store, { title: 'Hobby' });
    expect(projectHealth(p, [], [], new Date(), TZ).status).toBe('no_data');
    await addProjectTask(store, p, { title: 'Ceva' });
    expect(projectHealth(P(p.id), [], store.all('tasks'), new Date(), TZ).status).toBe('no_deadline');
  });

  it('în urmă față de plan', async () => {
    const p = await createProject(store, { title: 'Z', startDate: '2026-11-01', deadline: '2026-12-31' });
    await addProjectTask(store, p, { title: 'A', estimatedMinutes: 60 });
    const h = projectHealth(P(p.id), [], store.all('tasks'), new Date('2026-12-15T10:00:00Z'), TZ, () => 300);
    expect(h.status).toBe('behind');
  });
});

describe('plan Milo și ștergere', () => {
  it('creează proiect + etape + sarcini atomic, cu dependențe secvențiale', async () => {
    const p = await createProjectPlan(store, {
      title: 'Concurs Auditor', deadline: '2027-02-01',
      milestones: [
        { title: 'Legislație', tasks: [{ title: 'Legea 672' }, { title: 'Norme', sequential: true }] },
        { title: 'Simulări', dependsOnPrevious: true, tasks: [{ title: 'Test 1', estimatedMinutes: 90 }] },
      ],
    });
    const ms = store.all('milestones').filter((m) => m.projectId === p.id);
    const ts = store.all('tasks').filter((t) => t.projectId === p.id);
    expect(ms).toHaveLength(2);
    expect(ts).toHaveLength(3);
    expect(ms[1].dependsOn).toEqual([ms[0].id]);
    expect(ts.find((t) => t.title === 'Norme')!.dependsOn).toHaveLength(1);
    expect(store.history(1)[0].changes).toHaveLength(6);
  });

  it('ștergerea proiectului păstrează sarcinile; ștergerea legăturii păstrează proiectul', async () => {
    const p = await createProject(store, { title: 'P' });
    const t = await addProjectTask(store, p, { title: 'T' });
    const g = await createGoal(store, { title: 'G', category: 'Altele', period: 'ongoing', measure: 'percent' }, '2026-12-01');
    const l = await linkToGoal(store, g, 'project', p.id);
    await unlinkFromGoal(store, l);
    expect(store.get('projects', p.id)?.deletedAt).toBeFalsy();
    await deleteProject(store, P(p.id));
    expect(store.get('tasks', t.id)?.deletedAt).toBeFalsy();
    expect(store.get('tasks', t.id)?.projectId).toBeNull();
  });
});

describe('obiective', () => {
  it('obiectiv calitativ fără procent', async () => {
    const g = await createGoal(store, { title: 'Mai multă liniște', category: 'Viață personală', period: 'quarter', measure: 'qualitative' }, '2026-12-01');
    expect(goalProgress(g, data(), TZ).fraction).toBeNull();
  });

  it('etape, economii și procent manual', async () => {
    const g = await createGoal(store, { title: 'Fond de urgență', category: 'Finanțe', period: 'year', measure: 'savings', target: 10000, unit: 'RON' }, '2026-12-01');
    await setGoalCurrent(store, g, 2500);
    expect(goalProgress(store.get('goals', g.id)!, data(), TZ).fraction).toBeCloseTo(0.25);
    const h = await createGoal(store, { title: 'Engleză B2', category: 'Dezvoltare', period: 'year', measure: 'milestones' }, '2026-12-01');
    await addCheckpoint(store, h, 'A2');
    await addCheckpoint(store, store.get('goals', h.id)!, 'B1');
    const cur = store.get('goals', h.id)!;
    await toggleCheckpoint(store, cur, cur.checkpoints![0].id);
    expect(goalProgress(store.get('goals', h.id)!, data(), TZ).label).toBe('1 din 2 etape');
    await expect(setGoalCurrent(store, store.get('goals', h.id)!, -1)).rejects.toThrow();
  });

  it('o sarcină contribuie la două obiective; ponderile proiectelor contează', async () => {
    const g1 = await createGoal(store, { title: 'A', category: 'Altele', period: 'ongoing', measure: 'percent' }, '2026-12-01');
    const g2 = await createGoal(store, { title: 'B', category: 'Altele', period: 'ongoing', measure: 'frequency', target: 4 }, '2026-12-01');
    const t = await createTask(store, { kind: 'task', title: 'Sală', isPriority: false, fixed: false, date: '2026-12-01', startTime: '18:00', durationMinutes: 60 }, TZ);
    await toggleTaskGoal(store, T(t.id), g1.id);
    await toggleTaskGoal(store, T(t.id), g2.id);
    await setDone(store, T(t.id), true);
    expect(goalProgress(store.get('goals', g1.id)!, data(), TZ).fraction).toBe(1);
    expect(goalProgress(store.get('goals', g2.id)!, data(), TZ).label).toBe('1 din 4 ori');

    const p = await createProject(store, { title: 'Proiect' });
    await addProjectTask(store, p, { title: 'X' });
    const l = await linkToGoal(store, store.get('goals', g1.id)!, 'project', p.id, 1);
    expect(goalProgress(store.get('goals', g1.id)!, data(), TZ).fraction).toBeCloseTo(0.5);
    await setLinkWeight(store, store.get('goalLinks', l.id)!, 3);
    expect(goalProgress(store.get('goals', g1.id)!, data(), TZ).fraction).toBeCloseTo(0.25);
    await deleteGoal(store, store.get('goals', g1.id)!);
    expect(T(t.id).goalIds).toEqual([g2.id]);
  });

  it('perioade: trimestru și lună corecte, inclusiv decembrie', () => {
    expect(periodRange('quarter', '2026-12-01')).toEqual({ start: '2026-10-01', end: '2026-12-31' });
    expect(periodRange('month', '2027-02-10')).toEqual({ start: '2027-02-01', end: '2027-02-28' });
  });
});
