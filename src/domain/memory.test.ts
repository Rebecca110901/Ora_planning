import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { activeMemories, forget, memoryContext, remember, updateMemory } from './memory';
import { ensureMainConversation, runTurn, type ModelClient, type ModelResponse } from './milo/agent';
import { runTool } from './milo/tools';

const NOW = new Date('2026-12-01T09:00:00Z');
let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
});
const profile = () => store.all('profile')[0];

describe('memorie', () => {
  it('o preferință nouă o înlocuiește pe cea veche; faptul temporar expiră', async () => {
    const a = await remember(store, { content: 'Preferă să studieze dimineața.', kind: 'permanent', provenance: 'test' });
    await remember(store, { content: 'Preferă să studieze seara.', kind: 'permanent', provenance: 'test', replacesId: a.item.id });
    await remember(store, { content: 'Săptămâna asta e în concediu.', kind: 'temporary', provenance: 'test', expiresAt: '2026-12-05T21:59:00Z' });
    expect(activeMemories(store.all('memory'), NOW).map((m) => m.content)).toEqual(['Preferă să studieze seara.', 'Săptămâna asta e în concediu.']);
    expect(activeMemories(store.all('memory'), new Date('2026-12-06T10:00:00Z'))).toHaveLength(1);
    await expect(remember(store, { content: 'X', kind: 'temporary', provenance: 'test' })).rejects.toThrow();
  });

  it('inferențele sunt etichetate; corecția utilizatoarei devine declarată; dezactivarea exclude din context', async () => {
    const r = await remember(store, { content: 'Amână des studiul după-amiaza.', kind: 'learned', basis: 'inferred', confidence: 0.6, provenance: 'observat' });
    expect(memoryContext(store.all('memory'), NOW)).toContain('inferred, încredere 60%');
    await updateMemory(store, store.get('memory', r.item.id)!, { content: 'Studiază mai bine dimineața.' });
    expect(store.get('memory', r.item.id)).toMatchObject({ basis: 'declared', confidence: null });
    await updateMemory(store, store.get('memory', r.item.id)!, { enabled: false });
    expect(memoryContext(store.all('memory'), NOW)).not.toContain('dimineața');
  });

  it('„uită asta” șterge amintirea și taie istoricul trimis lui Milo', async () => {
    const conv = await ensureMainConversation(store);
    const r = await remember(store, { content: 'Are un câine pe nume Max.', kind: 'permanent', provenance: 'test' });
    await forget(store, store.get('memory', r.item.id)!, 'user', NOW);
    expect(store.get('memory', r.item.id)).toBeUndefined();
    expect(store.get('conversations', conv.id)?.historyFrom! >= NOW.toISOString()).toBe(true);
  });

  it('instrumentul remember: datele sensibile cer acord, duplicatele nu se repetă', async () => {
    const env = { store, profile: profile(), now: NOW };
    expect(await runTool('remember', { content: 'Lucrează L–V 08:45–17:20.', kind: 'dynamic' }, env)).toMatchObject({ status: 'done' });
    expect(await runTool('remember', { content: 'lucrează L–V 08:45–17:20.', kind: 'dynamic' }, env)).toMatchObject({ status: 'done', summary: '' });
    expect(await runTool('remember', { content: 'Are migrene frecvente.', kind: 'permanent', sensitive: true }, env)).toMatchObject({ status: 'needs_confirmation' });
    expect(store.all('memory')).toHaveLength(1);
    expect(await runTool('remember', { content: 'Concediu', kind: 'temporary' }, env)).toMatchObject({ status: 'error' });
  });

  it('istoricul de dinainte de „uită asta” nu mai ajunge la model', async () => {
    const conv = await ensureMainConversation(store);
    const calls: unknown[][] = [];
    const reply = (t: string): ModelResponse => ({ stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: t }] });
    const script = [reply('Notat.'), reply('Bine.')];
    const client: ModelClient = { send: async (req) => { calls.push(req.messages); return script.shift()!; } };
    await runTurn({ store, profile: profile(), client, conversationId: conv.id, text: 'Am un câine, Max.', now: NOW });
    const r = await remember(store, { content: 'Are un câine, Max.', kind: 'permanent', provenance: 'test' });
    await forget(store, store.get('memory', r.item.id)!, 'user', new Date());
    await runTurn({ store, profile: profile(), client, conversationId: conv.id, text: 'Salut', now: NOW });
    expect(JSON.stringify(calls[1])).not.toContain('Max');
  });
});
