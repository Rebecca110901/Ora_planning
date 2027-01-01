import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { storeCalendar } from '@/domain/dayType';
import {
  addPause, addToHabit, confirmSuccess, createHabit, createRoutine, dayState, habitReminderItems, habitStats, markMissed, setHabitValue,
  todayRing, toggleHabit, toggleRoutineStep, type HabitDraft,
} from './habits';
import { tasksWithOccurrences } from './recurrence';
import { setDone } from './tasks';
import { addDays } from './time';
import type { Habit } from './types';

const TZ = 'Europe/Bucharest';
const TODAY = '2026-12-10'; // joi
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
});
const H = (id: string) => store.get('habits', id)!;
const logs = () => store.all('habitLogs');
const draft = (o: Partial<HabitDraft>): HabitDraft => ({ title: 'X', type: 'check', color: 'sage', icon: 'check', frequency: { kind: 'daily' }, ...o });
async function habit(o: Partial<HabitDraft>, start = '2026-12-01') {
  const h = await createHabit(store, draft(o), start);
  return h;
}

describe('cantitate și corecții', () => {
  it('se acumulează corect și se poate corecta', async () => {
    const h = await habit({ title: 'Apă', type: 'quantity', target: 2000, unit: 'ml', quickAdd: 250 });
    await addToHabit(store, H(h.id), TODAY, 250);
    await addToHabit(store, H(h.id), TODAY, 250);
    expect(dayState(H(h.id), TODAY, logs(), TODAY)).toBe('pending');
    await addToHabit(store, H(h.id), TODAY, 1500);
    expect(dayState(H(h.id), TODAY, logs(), TODAY)).toBe('done');
    await addToHabit(store, H(h.id), TODAY, -250);
    expect(logs()[0].value).toBe(1750);
    await setHabitValue(store, H(h.id), TODAY, 2100);
    expect(logs()).toHaveLength(1);
    expect(logs()[0].value).toBe(2100);
  });

  it('o zi trecută cu valoare sub țintă e „parțial”', async () => {
    const h = await habit({ title: 'Lectură', type: 'duration', target: 30 });
    await addToHabit(store, H(h.id), '2026-12-09', 10);
    expect(dayState(H(h.id), '2026-12-09', logs(), TODAY)).toBe('partial');
  });
});

describe('date lipsă, pauze, frecvență', () => {
  it('neînregistrat nu e nici succes, nici eșec', async () => {
    const h = await habit({ title: 'Skincare' });
    await toggleHabit(store, H(h.id), '2026-12-08');
    await toggleHabit(store, H(h.id), '2026-12-09');
    const st = habitStats(H(h.id), logs(), TODAY);
    expect(st.consistency).toBe(1); // 2 reușite din 2 zile cu rezultat
    expect(st.unlogged).toBe(7); // 1–7 dec. neînregistrate
    expect(st.explanation).toMatch(/neînregistrate nu intră/);
    expect(st.streak).toBe(2); // azi în curs nu rupe seria
  });

  it('pauza nu rupe seria și nu intră în numitor', async () => {
    const h = await habit({ title: 'Sport' }, '2026-12-05');
    for (const d of ['2026-12-05', '2026-12-06', '2026-12-09']) await toggleHabit(store, H(h.id), d);
    await addPause(store, H(h.id), '2026-12-07', '2026-12-08', 'răcită');
    const st = habitStats(H(h.id), logs(), TODAY);
    expect(st.streak).toBe(3);
    expect(st.paused).toBe(2);
    expect(dayState(H(h.id), '2026-12-07', logs(), TODAY)).toBe('paused');
  });

  it('obiceiul de 3 ori pe săptămână nu e eșec zilnic', async () => {
    const h = await habit({ title: 'Sală', type: 'frequency', frequency: { kind: 'per_week', times: 3 } }, '2026-11-23');
    // săpt. 23–29 nov: 3 ori; 30 nov–6 dec: 1 dată; 7–13 dec: în curs
    for (const d of ['2026-11-23', '2026-11-25', '2026-11-27', '2026-12-02', '2026-12-08']) await toggleHabit(store, H(h.id), d);
    expect(dayState(H(h.id), '2026-12-09', logs(), TODAY)).toBe('not_scheduled');
    const st = habitStats(H(h.id), logs(), TODAY);
    expect(st.consistency).toBe(0.5);
    expect(st.streakUnit).toBe('săptămâni');
    expect(st.streak).toBe(0);
    expect(todayRing([H(h.id)], logs(), TODAY)).toEqual({ due: 1, done: 0 });
  });

  it('zilele neprogramate nu contează', async () => {
    const h = await habit({ title: 'Engleză', frequency: { kind: 'weekdays', days: [1, 3, 5] } }, '2026-12-07');
    await toggleHabit(store, H(h.id), '2026-12-07'); // luni
    await toggleHabit(store, H(h.id), '2026-12-09'); // miercuri
    expect(dayState(H(h.id), '2026-12-08', logs(), TODAY)).toBe('not_scheduled');
    expect(habitStats(H(h.id), logs(), TODAY).streak).toBe(2);
  });
});

describe('limitare și renunțare', () => {
  it('renunțarea cere confirmarea succesului', async () => {
    const h = await habit({ title: 'Fără zahăr', type: 'quit' });
    expect(dayState(H(h.id), '2026-12-09', logs(), TODAY)).toBe('unlogged');
    await confirmSuccess(store, H(h.id), '2026-12-09');
    expect(dayState(H(h.id), '2026-12-09', logs(), TODAY)).toBe('done');
    await markMissed(store, H(h.id), '2026-12-08');
    expect(dayState(H(h.id), '2026-12-08', logs(), TODAY)).toBe('missed');
  });

  it('limitarea depășită e nerealizată și nu poate fi confirmată', async () => {
    const h = await habit({ title: 'Cafea', type: 'limit', target: 2, unit: 'cești' });
    await addToHabit(store, H(h.id), TODAY, 3);
    expect(dayState(H(h.id), TODAY, logs(), TODAY)).toBe('missed');
    await expect(confirmSuccess(store, H(h.id), TODAY)).rejects.toThrow(/depășit/);
  });
});

describe('rutine', () => {
  it('rutina din planner e un singur bloc; finalizarea actualizează obiceiurile o singură dată', async () => {
    const skin = await habit({ title: 'Skincare' });
    const read = await habit({ title: 'Lectură', type: 'duration', target: 20 });
    const r = await createRoutine(store, {
      title: 'Seara', timeOfDay: 'evening', startTime: '21:30',
      steps: [{ title: 'Demachiere', minutes: 5, habitId: skin.id }, { title: 'Citit', minutes: 20, habitId: read.id }],
    }, '2026-12-01', TZ);
    const occ = tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), TODAY, TODAY, storeCalendar(store)).filter((t) => t.routineId === r.id);
    expect(occ).toHaveLength(1);
    expect(occ[0].estimatedMinutes).toBe(25);

    const rr = store.get('routines', r.id)!;
    await toggleRoutineStep(store, rr, TODAY, rr.steps[0].id);
    expect(logs()).toHaveLength(0);
    await toggleRoutineStep(store, store.get('routines', r.id)!, TODAY, rr.steps[1].id);
    expect(dayState(H(skin.id), TODAY, logs(), TODAY)).toBe('done');
    expect(dayState(H(read.id), TODAY, logs(), TODAY)).toBe('done');
    const block = tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), TODAY, TODAY, storeCalendar(store)).find((t) => t.routineId === r.id)!;
    expect(block.status).toBe('done');

    // bifarea blocului din planner nu dublează: debifez, apoi bifez blocul
    await setDone(store, block, false);
    expect(logs().filter((l) => !l.deletedAt)).toHaveLength(0);
    const again = tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), TODAY, TODAY, storeCalendar(store)).find((t) => t.routineId === r.id)!;
    await setDone(store, again, true);
    await setDone(store, again, true).catch(() => undefined);
    expect(logs().find((l) => l.habitId === read.id)!.value).toBe(20);
  });
});

describe('remindere', () => {
  it('nu se trimit pentru obiceiurile deja realizate sau pe pauză', async () => {
    const water = await habit({ title: 'Apă', type: 'quantity', target: 1000, unit: 'ml', reminderTimes: ['11:00', '15:00'] });
    const skin = await habit({ title: 'Skincare', reminderTimes: ['21:00'] });
    await toggleHabit(store, H(skin.id), TODAY);
    const items = habitReminderItems(store.all('habits') as Habit[], logs(), [], [TODAY, addDays(TODAY, 1)], TODAY);
    expect(items.filter((i) => i.date === TODAY).map((i) => i.title)).toEqual(['Apă', 'Apă']);
    await addToHabit(store, H(water.id), TODAY, 1000);
    await addPause(store, H(skin.id), addDays(TODAY, 1), addDays(TODAY, 3));
    const after = habitReminderItems(store.all('habits') as Habit[], logs(), [], [TODAY, addDays(TODAY, 1)], TODAY);
    expect(after.filter((i) => i.date === TODAY)).toHaveLength(0);
    expect(after.filter((i) => i.title === 'Skincare')).toHaveLength(0);
  });
});

describe('Reia de azi', () => {
  it('încheie pauza curentă ieri și lasă celelalte pauze neatinse', async () => {
    const { resumePauses } = await import('./habits');
    const pauses = [
      { from: '2026-11-01', to: '2026-11-05' },
      { from: '2026-12-08', to: '2026-12-14', reason: 'concediu' },
      { from: '2026-12-11', to: '2026-12-12' },
      { from: '2026-12-20', to: '2026-12-24' },
    ];
    expect(resumePauses(pauses, '2026-12-11')).toEqual([
      { from: '2026-11-01', to: '2026-11-05' },
      { from: '2026-12-08', to: '2026-12-10', reason: 'concediu' },
      { from: '2026-12-20', to: '2026-12-24' },
    ]);
  });
});
