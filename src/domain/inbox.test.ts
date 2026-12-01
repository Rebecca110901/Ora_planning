import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { applySelections, capture, openItems, parseOrganizeResponse, saveProposals } from './inbox';
import { createNote, noteToMarkdown, parseBody, updateNote } from './notes';
import { searchAll } from './search';

const TZ = 'Europe/Bucharest';
const TODAY = '2026-12-01';
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
});

const DUMP = 'Plătesc internetul până vineri, cumpăr detergent, sun pe mama mâine, caut cărți de finanțe, aș vrea să învăț engleză de la anul.';

function fakeResponse(id: string) {
  return 'Iată:\n```json\n' + JSON.stringify({ items: [{ item_id: id, segments: [
    { type: 'obligation', title: 'Plătește internetul', date: null, time: null, deadline: '2026-12-04', commitment: 'commitment', reason: 'are termen' },
    { type: 'shopping', title: 'Detergent', commitment: 'commitment' },
    { type: 'task', title: 'Sună-o pe mama', date: '2026-12-02', time: null, commitment: 'commitment' },
    { type: 'idea', title: 'Cărți de finanțe', commitment: 'intention' },
    { type: 'goal', title: 'Să învăț engleză', commitment: 'intention', time: '25:99' },
  ] }, { item_id: 'inexistent', segments: [{ type: 'task', title: 'X' }] }] }) + '\n```';
}

describe('Inbox / Brain Dump', () => {
  it('3 din 5 propuneri bifate → doar 3 entități; celelalte 2 rămân în Inbox', async () => {
    const item = await capture(store, DUMP, 'voice');
    const props = parseOrganizeResponse(fakeResponse(item.id), new Set([item.id]));
    expect(props.size).toBe(1);
    const segs = props.get(item.id)!;
    expect(segs).toHaveLength(5);
    expect(segs[4].time).toBeNull(); // oră invalidă ignorată, nu ghicită
    await saveProposals(store, props);
    const sel = segs.map((segment, i) => ({ itemId: item.id, segment, selected: i < 3 }));
    const { created } = await applySelections(store, sel, TZ, TODAY);
    expect(created).toHaveLength(3);
    // obligația: termenul rămâne termen, nu oră
    const bill = store.all('tasks').find((t) => t.title === 'Plătește internetul')!;
    expect(bill.start).toBeNull();
    expect(bill.deadline).toBeTruthy();
    expect(store.all('shoppingItems')).toHaveLength(1);
    expect(store.all('tasks').find((t) => t.title === 'Sună-o pe mama')!.allDayDate).toBe('2026-12-02');
    expect(store.all('notes')).toHaveLength(0);
    expect(store.all('goals')).toHaveLength(0);
    const open = openItems(store.all('inbox'));
    expect(open.map((i) => i.text).sort()).toEqual(['Cărți de finanțe', 'Să învăț engleză']);
    expect(store.get('inbox', item.id)!.status).toBe('organized');
  });

  it('se poate anula dintr-o singură mișcare', async () => {
    const item = await capture(store, DUMP);
    const segs = parseOrganizeResponse(fakeResponse(item.id), new Set([item.id])).get(item.id)!;
    const { entry } = await applySelections(store, segs.map((segment) => ({ itemId: item.id, segment, selected: true })), TZ, TODAY);
    await store.undo(entry.id);
    expect(store.all('tasks').filter((t) => !t.deletedAt)).toHaveLength(0);
    expect(store.get('inbox', item.id)!.status).toBe('open');
  });

  it('răspuns invalid → eroare clară, nimic modificat', () => {
    expect(() => parseOrganizeResponse('nu știu', new Set())).toThrow(/propunere validă/);
  });
});

describe('notițe', () => {
  it('formatare simplă și export', async () => {
    const n = await createNote(store, { title: 'Lecturi', body: '# Finanțe\n- **Psihologia banilor**\n- Rich Dad', tags: ['#Cărți', 'cărți'] });
    expect(n.tags).toEqual(['cărți']);
    const blocks = parseBody(n.body);
    expect(blocks.map((b) => b.kind)).toEqual(['h', 'li', 'li']);
    expect(blocks[1].spans[0]).toEqual({ text: 'Psihologia banilor', bold: true });
    await updateNote(store, store.get('notes', n.id)!, { checklist: [{ id: 'a', text: 'Cumpără', done: true }] });
    expect(noteToMarkdown(store.get('notes', n.id)!)).toMatch(/- \[x\] Cumpără/);
  });
});

describe('căutare globală', () => {
  it('găsește fără diacritice, spune sursa și nu expune date sensibile', async () => {
    await createNote(store, { title: 'Idei pentru concurs', body: 'Recapitulare legislație audit public intern' });
    await capture(store, 'caut cărți de finanțe');
    await store.commit({ actor: 'user', kind: 'x', description: 'x', ops: [
      { type: 'put', collection: 'memory', record: { ...store.base('manual'), content: 'Audit: îi place să învețe dimineața', kind: 'permanent', provenance: 'x', basis: 'declared', sensitive: false, enabled: true } as never },
      { type: 'put', collection: 'memory', record: { ...store.base('manual'), content: 'Audit medical privat', kind: 'permanent', provenance: 'x', basis: 'declared', sensitive: true, enabled: true } as never },
    ] });
    const r = searchAll(store, 'legislatie audit', { tz: TZ });
    expect(r).toHaveLength(1);
    expect(r[0].source).toBe('note');
    expect(r[0].href).toMatch(/^\/notes\//);
    expect(searchAll(store, 'carti finante', { tz: TZ })[0].source).toBe('inbox');
    const audit = searchAll(store, 'audit', { tz: TZ });
    expect(audit.some((x) => x.title.includes('medical'))).toBe(false);
    expect(searchAll(store, 'audit', { tz: TZ, access: { notes: false } }).some((x) => x.source === 'note')).toBe(false);
  });
});
