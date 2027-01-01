import { beforeEach, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { LIFE_MENU, MODULES, SEARCH_ACCESS } from './modules';
import { searchAll } from './search';
import type { Goal, InboxItem, Note } from './types';

let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); });

it('meniul are ordinea cerută, fără Finance, Inbox și Goals', () => {
  expect(LIFE_MENU.map((g) => g.items.map((id) => MODULES.find((m) => m.id === id)!.title))).toEqual([
    ['My habits', 'Movement', 'Wellness', 'Skin Ritual', 'My cycle'], ['My kitchen', 'Shopping'], ['Projects', 'Reading Room', 'My notes'],
  ]);
});

it('căutarea nu arată Goals și Inbox, dar datele rămân și Milo le găsește', async () => {
  const put = (collection: 'goals' | 'inbox' | 'notes', x: object) => ({ type: 'put' as const, collection, record: { ...store.base('manual'), ...x } as unknown as Goal & InboxItem & Note });
  await store.commit({ actor: 'user', kind: 't', description: 't', ops: [
    put('goals', { title: 'Lavandă goal', status: 'active' }), put('inbox', { text: 'Lavandă inbox', status: 'open', captureMode: 'text' }), put('notes', { title: 'Lavandă notă', body: '', tags: [], pinned: false, archived: false }),
  ] });
  expect(searchAll(store, 'lavanda', { tz: 'Europe/Bucharest', access: SEARCH_ACCESS }).map((r) => r.source)).toEqual(['note']);
  expect(searchAll(store, 'lavanda', { tz: 'Europe/Bucharest' }).map((r) => r.source).sort()).toEqual(['goal', 'inbox', 'note']);
  expect([store.all('goals').length, store.all('inbox').length]).toEqual([1, 1]);
});
