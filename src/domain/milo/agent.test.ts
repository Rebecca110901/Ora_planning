import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { createTask } from '../tasks';
import { toLocalTime } from '../time';
import { buildHistory, conversationMessages, ensureMainConversation, resolveAll, resolveProposal, runTurn, type ApiTurn, type ModelClient, type ModelResponse } from './agent';
import { buildContext, runTool } from './tools';

const TZ = 'Europe/Bucharest';
const NOW = new Date('2026-12-01T09:00:00Z'); // 11:00 local, marți

/** Model simulat: întoarce pe rând răspunsurile date și reține cererile. */
function fakeClient(script: ModelResponse[]): ModelClient & { calls: { messages: ApiTurn[]; context: string }[] } {
  const calls: { messages: ApiTurn[]; context: string }[] = [];
  return {
    calls,
    async send(req) {
      calls.push({ messages: req.messages, context: req.context });
      const r = script.shift();
      if (!r) throw new Error('script epuizat');
      return r;
    },
  };
}
const use = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id, name, input });
const usage = { input_tokens: 1000, output_tokens: 200 };

let store: Store;
let convId: string;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  const p = store.all('profile')[0];
  await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
  convId = (await ensureMainConversation(store)).id;
});
const profile = () => store.all('profile')[0];

describe('Milo — bucla agentului', () => {
  it('„Mâine cumpăr detergent, gătesc lasagna și învăț o oră” → 3 activități reale, fără dubluri, răspuns după rezultat', async () => {
    const client = fakeClient([
      { stop_reason: 'tool_use', usage, content: [{ type: 'text', text: 'Mă uit pe ziua de mâine.' }, use('a', 'get_day', { date: '2026-12-02' })] },
      {
        stop_reason: 'tool_use', usage, content: [
          use('b', 'create_task', { title: 'Cumpără detergent', date: '2026-12-02' }),
          use('c', 'create_task', { title: 'Gătit lasagna', date: '2026-12-02', start_time: '18:00', duration_minutes: 90 }),
          use('d', 'create_task', { title: 'Învățat', date: '2026-12-02', start_time: '10:00', duration_minutes: 60 }),
        ],
      },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Gata: detergentul e pe listă fără oră, lasagna la 18:00, învățatul la 10:00.' }] },
    ]);
    const m = await runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Mâine cumpăr detergent, gătesc lasagna și învăț o oră.', now: NOW });
    expect(m.error).toBeFalsy();
    // Milo 2.0: nimic nu se scrie fără confirmare; trei modificări = o singură propunere de confirmat
    expect(store.all('tasks')).toHaveLength(0);
    expect(m.proposals).toHaveLength(3);
    await resolveAll(store, profile(), m.id, true, NOW);
    expect(store.all('tasks').map((t) => t.title).sort()).toEqual(['Cumpără detergent', 'Gătit lasagna', 'Învățat']);
    expect(m.text).toContain('18:00');
    // tool_result trimis modelului conține rezultatul real
    const last = client.calls[2].messages.at(-1)!;
    expect(JSON.stringify(last.content)).toContain('\\"proposed\\":true');
    // contextul conține data curentă locală și rămâne identic pe toată durata răspunsului
    expect(client.calls[0].context).toContain('marți 2026-12-01');
    expect(new Set(client.calls.map((c) => c.context)).size).toBe(1);
  });

  it('suprapunerea nu se execută: devine propunere; confirmarea o execută, cu undo', async () => {
    await createTask(store, { kind: 'event', title: 'Ședință', isPriority: false, fixed: true, date: '2026-12-02', startTime: '10:00', durationMinutes: 60 }, TZ);
    const client = fakeClient([
      { stop_reason: 'tool_use', usage, content: [use('a', 'create_task', { title: 'Studiu', date: '2026-12-02', start_time: '10:30', duration_minutes: 60 })] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Se suprapune cu ședința — confirmi?' }] },
    ]);
    const m = await runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Pune studiul mâine la 10:30', now: NOW });
    expect(store.all('tasks')).toHaveLength(1);
    expect(m.proposals).toHaveLength(1);
    expect(m.proposals![0].summary).toContain('Ședință');
    const r = await resolveProposal(store, profile(), m.id, m.proposals![0].id, true, NOW);
    expect(r.proposal.status).toBe('confirmed');
    expect(store.all('tasks')).toHaveLength(2);
    await store.undo(r.actionId!);
    expect(store.all('tasks')).toHaveLength(1);
    await expect(resolveProposal(store, profile(), m.id, m.proposals![0].id, true, NOW)).rejects.toThrow();
  });

  it('refuzul păstrează datele; ștergerea cere mereu confirmare', async () => {
    const t = await createTask(store, { kind: 'task', title: 'X', isPriority: false, fixed: false, date: '2026-12-01', startTime: '15:00', durationMinutes: 30 }, TZ);
    const client = fakeClient([
      { stop_reason: 'tool_use', usage, content: [use('a', 'delete_task', { task_id: t.id })] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Confirmi ștergerea?' }] },
    ]);
    const m = await runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Șterge X', now: NOW });
    expect(store.all('tasks')).toHaveLength(1);
    await resolveProposal(store, profile(), m.id, m.proposals![0].id, false);
    expect(store.all('tasks')).toHaveLength(1);
    expect(store.get('messages', m.id)!.proposals![0].status).toBe('rejected');
  });

  it('valori inventate sau invalide sunt respinse de instrument, fără modificări', async () => {
    const env = { store, profile: profile(), now: NOW };
    expect(await runTool('create_task', { title: 'A', date: '2026-13-40' }, env)).toMatchObject({ status: 'error' });
    expect(await runTool('create_task', { title: 'A', date: '2026-11-20' }, env)).toMatchObject({ status: 'error' }); // trecut
    expect(await runTool('create_task', { title: 'A', date: '2026-12-02', category_id: 'inventat' }, env)).toMatchObject({ status: 'error' });
    expect(await runTool('move_task', { task_id: 'nu-exista', date: '2026-12-02', start_time: '10:00' }, env)).toMatchObject({ status: 'error' });
    expect(store.all('tasks')).toHaveLength(0);
  });

  it('mutarea unei activități fixe cere confirmare; a uneia flexibile se face direct', async () => {
    const f = await createTask(store, { kind: 'event', title: 'Dentist', isPriority: false, fixed: true, date: '2026-12-02', startTime: '09:00', durationMinutes: 60 }, TZ);
    const x = await createTask(store, { kind: 'task', title: 'Curățenie', isPriority: false, fixed: false, date: '2026-12-02', startTime: '12:00', durationMinutes: 60 }, TZ);
    const env = { store, profile: profile(), now: NOW };
    expect(await runTool('move_task', { task_id: f.id, date: '2026-12-03', start_time: '09:00' }, env)).toMatchObject({ status: 'needs_confirmation' });
    expect(await runTool('move_task', { task_id: x.id, date: '2026-12-03', start_time: '12:00' }, env)).toMatchObject({ status: 'done' });
    expect(toLocalTime(store.get('tasks', f.id)!.start!, TZ)).toBe('09:00');
  });

  it('termenul extern nu poate fi schimbat; amânarea repetată cere confirmare', async () => {
    const t = await createTask(store, { kind: 'task', title: 'Factură', isPriority: true, fixed: false, date: '2026-12-01', startTime: '15:00', durationMinutes: 15, deadline: '2026-12-02' }, TZ);
    await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { deadlineIsExternal: true, postponeCount: 2 } }] });
    const env = { store, profile: profile(), now: NOW };
    expect(await runTool('update_task', { task_id: t.id, deadline: '2026-12-09' }, env)).toMatchObject({ status: 'error' });
    expect(await runTool('postpone_task', { task_id: t.id }, env)).toMatchObject({ status: 'needs_confirmation' });
  });

  it('eroarea serviciului AI nu pretinde succes și nu strică istoricul', async () => {
    const client: ModelClient = { send: async () => { throw new Error('Serviciul AI nu răspunde.'); } };
    const m = await runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Salut', now: NOW });
    expect(m.error).toContain('nu răspunde');
    expect(store.all('tasks')).toHaveLength(0);
    expect(buildHistory(conversationMessages(store, convId))).toHaveLength(0);
  });

  it('limita lunară blochează cererile noi', async () => {
    const p = profile();
    await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { aiMonthlyBudgetUsd: 0.001 } }] });
    const client = fakeClient([{ stop_reason: 'end_turn', usage: { input_tokens: 10000, output_tokens: 1000 }, content: [{ type: 'text', text: 'Bună!' }] }]);
    await runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Salut', now: NOW });
    await expect(runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Din nou', now: NOW })).rejects.toThrow(/limita lunară/);
  });

  it('istoricul alternează corect, include turele cu instrumente și elimină blocurile de gândire vechi', async () => {
    const client = fakeClient([
      { stop_reason: 'tool_use', usage, content: [{ type: 'thinking', thinking: '…', signature: 'sig' }, use('a', 'get_day', { date: '2026-12-01' })] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Azi e liber.' }] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Cu plăcere.' }] },
    ]);
    await runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Ce am azi?', now: NOW });
    await runTurn({ store, profile: profile(), client, conversationId: convId, text: 'Mersi', now: NOW });
    const sent = client.calls[2].messages;
    expect(sent.map((t) => t.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(JSON.stringify(sent)).not.toContain('"thinking"');
    // în cadrul aceluiași răspuns, blocul de gândire se trimite înapoi neschimbat
    expect(JSON.stringify(client.calls[1].messages)).toContain('"signature":"sig"');
    expect(buildContext(store, profile(), NOW)).toContain('CATEGORII');
  });
});
