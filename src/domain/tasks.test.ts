import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { createTask, deleteTask, findConflicts, normalizeTime, postponeOneDay, setDone, updateTask, validateDraft, type TaskDraft } from './tasks';
import { layoutDay } from './timeline';
import { toLocalDate, toLocalTime } from './time';

const TZ = 'Europe/Bucharest';
const draft = (o: Partial<TaskDraft> = {}): TaskDraft => ({
  kind: 'task', title: 'Studiu', isPriority: false, fixed: false, date: '2026-12-01', startTime: '10:00', durationMinutes: 60, ...o,
});

describe('validare', () => {
  it('cere titlu, oră validă și durată pentru activitățile programate', () => {
    expect(validateDraft(draft({ title: ' ' })).title).toBeTruthy();
    expect(validateDraft(draft({ startTime: '25:00' })).startTime).toBeTruthy();
    expect(validateDraft(draft({ durationMinutes: null })).durationMinutes).toBeTruthy();
    expect(validateDraft(draft({ kind: 'event', startTime: null })).startTime).toBeTruthy();
    expect(validateDraft(draft())).toEqual({});
  });
  it('normalizează ora scrisă liber', () => {
    expect(normalizeTime('9')).toBe('09:00');
    expect(normalizeTime('9.30')).toBe('09:30');
    expect(normalizeTime('930')).toBe('09:30');
    expect(normalizeTime('24:00')).toBeNull();
  });
});

describe('operații', () => {
  let store: Store;
  beforeEach(async () => {
    store = new Store(new MemoryAdapter());
    await store.init();
  });

  it('creează, finalizează, redeschide și anulează (undo)', async () => {
    const t = await createTask(store, draft(), TZ);
    expect(store.get('tasks', t.id)?.status).toBe('planned');
    await setDone(store, store.get('tasks', t.id)!, true);
    expect(store.get('tasks', t.id)?.status).toBe('done');
    const last = store.history(1)[0];
    await store.undo(last.id);
    expect(store.get('tasks', t.id)?.status).toBe('planned');
  });

  it('fără oră → neprogramată în ziua aleasă', async () => {
    const t = await createTask(store, draft({ startTime: null, durationMinutes: null }), TZ);
    const s = store.get('tasks', t.id)!;
    expect(s.status).toBe('unscheduled');
    expect(s.allDayDate).toBe('2026-12-01');
  });

  it('amânarea mută ziua, păstrează ora și termenul, numără amânările', async () => {
    const t = await createTask(store, draft({ deadline: '2026-12-10' }), TZ);
    const before = store.get('tasks', t.id)!;
    await postponeOneDay(store, before, TZ);
    const after = store.get('tasks', t.id)!;
    expect(toLocalDate(after.start!, TZ)).toBe('2026-12-02');
    expect(toLocalTime(after.start!, TZ)).toBe('10:00');
    expect(after.deadline).toBe(before.deadline);
    expect(after.postponeCount).toBe(1);
  });

  it('nu amână automat o activitate fixă și nu bifează un eveniment', async () => {
    const ev = await createTask(store, draft({ kind: 'event' }), TZ);
    await expect(postponeOneDay(store, store.get('tasks', ev.id)!, TZ)).rejects.toThrow();
    await expect(setDone(store, store.get('tasks', ev.id)!, true)).rejects.toThrow();
  });

  it('editarea respinge o versiune învechită', async () => {
    const t = await createTask(store, draft(), TZ);
    const stale = store.get('tasks', t.id)!;
    await updateTask(store, stale, draft({ title: 'Nou' }), TZ);
    await expect(updateTask(store, stale, draft({ title: 'Altul' }), TZ)).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('ștergerea e reversibilă', async () => {
    const t = await createTask(store, draft(), TZ);
    await deleteTask(store, store.get('tasks', t.id)!);
    expect(store.get('tasks', t.id)).toBeUndefined();
    await store.undo(store.history(1)[0].id);
    expect(store.get('tasks', t.id)).toBeDefined();
  });

  it('detectează conflictele și nu le ascunde', async () => {
    await createTask(store, draft({ startTime: '10:00', durationMinutes: 60 }), TZ);
    await createTask(store, draft({ title: 'Ședință', kind: 'event', startTime: '10:30', durationMinutes: 60 }), TZ);
    await createTask(store, draft({ title: 'Separat', startTime: '14:00', durationMinutes: 30 }), TZ);
    const c = findConflicts(store.all('tasks'));
    expect(c).toHaveLength(1);
    expect(c[0].minutes).toBe(30);
  });
});

describe('timeline proporțional', () => {
  let store: Store;
  beforeEach(async () => {
    store = new Store(new MemoryAdapter());
    await store.init();
  });

  it('30/60/120 minute au raportul 1:2:4, iar golurile păstrează scara', async () => {
    await createTask(store, draft({ title: 'A', startTime: '08:00', durationMinutes: 30 }), TZ);
    await createTask(store, draft({ title: 'B', startTime: '09:00', durationMinutes: 60 }), TZ);
    await createTask(store, draft({ title: 'C', startTime: '12:00', durationMinutes: 120 }), TZ);
    const L = layoutDay(store.all('tasks'), '2026-12-01', TZ, { pxPerMinute: 1.5, dayStart: '07:00', dayEnd: '23:00' });
    const h = Object.fromEntries(L.blocks.map((b) => [b.task.title, b]));
    expect(h.A.height * 2).toBe(h.B.height);
    expect(h.A.height * 4).toBe(h.C.height);
    expect(h.B.top - (h.A.top + h.A.height)).toBe(30 * 1.5); // gol 08:30–09:00
    expect(h.A.top).toBe(60 * 1.5); // fereastra începe la 07:00
    expect(L.height).toBe(16 * 60 * 1.5);
  });

  it('suprapunerile primesc benzi separate (vederea săptămânală)', async () => {
    await createTask(store, draft({ title: 'A', startTime: '10:00', durationMinutes: 80 }), TZ); // sub 90 min: nu e „container”
    await createTask(store, draft({ title: 'B', startTime: '10:30', durationMinutes: 30 }), TZ);
    await createTask(store, draft({ title: 'C', startTime: '11:00', durationMinutes: 30 }), TZ);
    const L = layoutDay(store.all('tasks'), '2026-12-01', TZ, { pxPerMinute: 1, dayStart: '07:00', dayEnd: '23:00', mode: 'lanes' });
    const b = Object.fromEntries(L.blocks.map((x) => [x.task.title, x]));
    expect(b.A.lane).toBe(0);
    expect(b.B.lane).toBe(1);
    expect(b.C.lane).toBe(1); // reutilizează banda după ce B s-a terminat
    expect(b.A.lanes).toBe(2);
  });

  it('extinde fereastra pentru activități în afara intervalului zilei', async () => {
    await createTask(store, draft({ title: 'Devreme', startTime: '05:30', durationMinutes: 30 }), TZ);
    const L = layoutDay(store.all('tasks'), '2026-12-01', TZ, { pxPerMinute: 1, dayStart: '07:00', dayEnd: '23:00' });
    expect(L.hours[0].label).toBe('05:00');
    expect(L.blocks[0].top).toBe(30);
  });
});

import { firstFreeSlot } from './tasks';
describe('primul interval liber', () => {
  it('găsește primul gol în care încape durata, fără suprapuneri', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    await createTask(store, draft({ title: 'A', startTime: '07:00', durationMinutes: 60 }), TZ);
    await createTask(store, draft({ title: 'B', startTime: '08:15', durationMinutes: 60 }), TZ);
    const tasks = store.all('tasks');
    const past = new Date('2026-11-01T00:00:00Z');
    const w = { dayStart: '07:00', dayEnd: '23:00' };
    expect(firstFreeSlot(tasks, '2026-12-01', TZ, 15, w, past)).toBe('08:00');
    expect(firstFreeSlot(tasks, '2026-12-01', TZ, 30, w, past)).toBe('09:15');
    expect(firstFreeSlot(tasks, '2026-12-01', TZ, 17 * 60, w, past)).toBeNull();
    // azi: pornește de la ora curentă, rotunjită la 5 minute
    expect(firstFreeSlot(tasks, '2026-12-01', TZ, 30, w, new Date('2026-12-01T10:02:00Z'))).toBe('12:05');
  });
});

describe('activitățile scurte stau deasupra celor lungi', () => {
  it('vitamina D în timpul programului: programul pe toată lățimea, vitamina peste el', async () => {
    const { layoutDay } = await import('./timeline');
    const mk = (id: string, s: string, e: string) => ({ id, title: id, start: `2026-12-14T${s}:00Z`, end: `2026-12-14T${e}:00Z`, status: 'planned', deletedAt: null } as never);
    const L = layoutDay([mk('Program', '06:30', '15:30'), mk('Vitamina D', '11:00', '11:05'), mk('Fier', '14:00', '14:05'), mk('Ședință', '15:00', '16:00')], '2026-12-14', 'Europe/Bucharest', { pxPerMinute: 1, dayStart: '06:00', dayEnd: '24:00', mode: 'lanes' });
    const b = Object.fromEntries(L.blocks.map((x) => [x.task.id, x]));
    expect(b['Vitamina D'].overlay).toBe(true);
    expect(b['Fier'].overlay).toBe(true);
    expect(b['Vitamina D'].left).toBeGreaterThan(b['Program'].left);
    expect(b['Ședință'].overlay).toBeFalsy(); // nu e cuprinsă → coloană alături, conflictul rămâne vizibil
    expect(b['Program'].width).toBe(0.5);
  });
});
