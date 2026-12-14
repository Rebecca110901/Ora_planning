import { beforeEach, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { movementData, syncPlanner } from './movement';
import { deleteTask } from './tasks';
import { setupMovementPlan } from './wellnessDaily';

let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); });
const walks = () => store.all('tasks').filter((t) => t.workoutKey && !t.deletedAt && t.title === 'Plimbare');

it('ștergerea plimbării dintr-o zi nu o readuce și nu atinge celelalte zile', async () => {
  await setupMovementPlan(store, '2026-12-14');
  await syncPlanner(store, movementData((k) => store.all(k)), '2026-12-14', 'Europe/Bucharest');
  const before = walks().length;
  const mon = walks().find((t) => t.workoutKey!.startsWith('2026-12-14'))!;
  await deleteTask(store, mon);
  await syncPlanner(store, movementData((k) => store.all(k)), '2026-12-14', 'Europe/Bucharest');
  expect(walks().some((t) => t.workoutKey!.startsWith('2026-12-14'))).toBe(false);
  expect(walks().length).toBe(before - 1);
  expect(walks().some((t) => t.workoutKey!.startsWith('2026-12-15'))).toBe(true);
});
