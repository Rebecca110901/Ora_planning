import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { selectMemories } from '../memory';
import type { MemoryItem } from '../types';
import { ensureMainConversation, resolveAll, runTurn, type ApiTurn, type ModelClient, type ModelRequest, type ModelResponse } from './agent';
import { route } from './router';
import { toolsFor } from './tools';
import { ESCALATE_TOOL, TOOL_GROUPS } from './toolNames';

const R = (text: string, previous?: Parameters<typeof route>[0]['previous']) => route({ text, previous, access: { cycle: false } });

describe('router: modelul potrivit pentru fiecare cerere', () => {
  it.each([
    ['Bună, Milo! Ce mai faci?', 'haiku', 'casual'],
    ['Ce am de făcut mâine?', 'haiku', 'practical'],
    ['Nu am energie astăzi.', 'haiku', 'support'],
    ['Organizează-mi seara.', 'sonnet', 'planning'],
    ['Ce gătim mâine?', 'haiku', 'practical'],
    ['Cred că mi-am pus prea multe lucruri în program.', 'sonnet', 'planning'],
    ['Am terminat de învățat.', 'haiku', 'practical'],
    ['Adaugă lapte pe lista de cumpărături.', 'haiku', 'practical'],
    ['Ajută-mă să îmi organizez următoarea săptămână.', 'sonnet', 'planning'],
  ])('%s → %s (%s)', (text, tier, intent) => {
    const r = R(text);
    expect(r.tier).toBe(tier);
    expect(r.intent).toBe(intent);
  });

  it('instrumentele urmează cererea, nu toate 37', () => {
    expect(R('Adaugă lapte pe lista de cumpărături.').groups).toEqual(expect.arrayContaining(['kitchen', 'memory']));
    expect(R('Adaugă lapte pe lista de cumpărături.').groups).not.toContain('finance');
    expect(R('Ce gătim mâine?').groups).toEqual(expect.arrayContaining(['kitchen', 'planner']));
    const n = toolsFor(R('Adaugă lapte pe lista de cumpărături.').groups, true).length;
    expect(n).toBeLessThan(15);
    expect(toolsFor(['memory'], true).map((t) => (t as { name: string }).name)).toContain(ESCALATE_TOOL);
    // ciclul doar cu acces
    expect(route({ text: 'am ciclu azi', access: { cycle: false } }).groups).not.toContain('cycle');
    expect(route({ text: 'am ciclu azi', access: { cycle: true } }).groups).toContain('cycle');
  });

  it('continuările scurte păstrează ruta conversației', () => {
    const prev = R('Ajută-mă să îmi organizez următoarea săptămână.');
    for (const t of ['da', 'mai târziu', 'nu asta voiam', 'mută-le pe mâine']) {
      const r = R(t, { tier: prev.tier, intent: prev.intent, groups: prev.groups });
      expect(r.tier).toBe('sonnet');
      expect(r.groups).toContain('planner');
    }
    const shop = R('Adaugă lapte pe lista de cumpărături.');
    expect(R('și ouă', { tier: shop.tier, intent: shop.intent, groups: shop.groups }).groups).toContain('kitchen');
  });

  it('contextul: azi pentru conversații, azi + mâine pentru cereri practice, săptămâna pentru planificare', () => {
    expect(R('Bună, Milo!').days).toBe(1);
    expect(R('Ce am de făcut mâine?').days).toBe(2);
    expect(R('Organizează-mi săptămâna viitoare').days).toBe(7);
  });

  it('toate grupurile acoperă cele 37 de instrumente', () => {
    expect(Object.values(TOOL_GROUPS).flat()).toHaveLength(37);
  });
});

/* ---------- Bucla cu router, escaladare și confirmare ---------- */

const TZ = 'Europe/Bucharest';
const NOW = new Date('2026-12-01T09:00:00Z');
function fake(script: ModelResponse[]): ModelClient & { calls: ModelRequest[] } {
  const calls: ModelRequest[] = [];
  return { calls, async send(req) { calls.push(req); const r = script.shift(); if (!r) throw new Error('script epuizat'); return r; } };
}
const usage = { input_tokens: 1000, output_tokens: 100 };
let store: Store; let conv: string;
beforeEach(async () => {
  store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store);
  const p = store.all('profile')[0];
  await store.commit({ actor: 'system', kind: 'x', description: 'x', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { timezone: TZ } }] });
  conv = (await ensureMainConversation(store)).id;
});
const profile = () => store.all('profile')[0];

describe('Milo 2.0 în buclă', () => {
  it('„Adaugă lapte” merge pe Haiku, cu puține instrumente, și devine o propunere de o atingere', async () => {
    const c = fake([
      { stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'a', name: 'add_to_shopping', input: { items: [{ name: 'lapte' }] } }] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Îți propun laptele pe listă.' }] },
    ]);
    const m = await runTurn({ store, profile: profile(), client: c, conversationId: conv, text: 'Adaugă lapte pe lista de cumpărături.', now: NOW });
    expect(c.calls[0].model).toBe('haiku');
    expect(c.calls[0].tools.length).toBeLessThan(15);
    expect(c.calls[0].contextVolatile).toMatch(/^ACUM: ora 11:00/);
    expect(c.calls[0].context).not.toContain('ora 11:00'); // ora nu strică cache-ul contextului
    expect(store.all('shoppingItems').filter((i) => !i.deletedAt)).toHaveLength(0);
    expect(m.proposals).toHaveLength(1);
    expect(m.route).toMatchObject({ tier: 'haiku', intent: 'practical' });
    await resolveAll(store, profile(), m.id, true, NOW);
    expect(store.all('shoppingItems').filter((i) => !i.deletedAt).map((i) => i.name)).toEqual(['lapte']);
  });

  it('Haiku poate escalada la Sonnet, care primește tot setul de instrumente', async () => {
    const c = fake([
      { stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'x', name: ESCALATE_TOOL, input: { reason: 'mai multe zile' } }] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Hai să le luăm pe rând.' }] },
    ]);
    const m = await runTurn({ store, profile: profile(), client: c, conversationId: conv, text: 'Ce am de făcut mâine?', now: NOW });
    expect(c.calls.map((x) => x.model)).toEqual(['haiku', 'sonnet']);
    expect(c.calls[1].tools.length).toBeGreaterThanOrEqual(35);
    expect(m.route).toMatchObject({ tier: 'sonnet', escalated: true });
    expect(m.usage!.map((u) => u.model)).toEqual(['haiku', 'sonnet']);
  });

  it('propunerile dependente se confirmă împreună exact cum au fost previzualizate', async () => {
    const c = fake([
      { stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'a', name: 'create_task', input: { title: 'Sală', date: '2026-12-02', start_time: '18:15', duration_minutes: 45 } }] },
      { stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'b', name: 'get_day', input: { date: '2026-12-02' } }] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Propun sala mâine la 18:15.' }] },
    ]);
    const m = await runTurn({ store, profile: profile(), client: c, conversationId: conv, text: 'Pune sala mâine la 18:15', now: NOW });
    // citirea din aceeași tură vede propunerea (previzualizare), dar nimic nu e salvat
    expect(JSON.stringify(c.calls[2].messages.at(-1))).toContain('Sală');
    expect(store.all('tasks')).toHaveLength(0);
    const before = m.proposals![0].commits![0].ops as { record: { id: string } }[];
    await resolveAll(store, profile(), m.id, true, NOW);
    expect(store.all('tasks').map((t) => t.id)).toEqual([before[0].record.id]);
    const p = store.get('messages', m.id)!.proposals![0];
    expect(p.status).toBe('confirmed');
    await store.undo(p.actionIds![0]);
    expect(store.all('tasks')).toHaveLength(0);
  });

  it('„da” după o planificare rămâne pe Sonnet', async () => {
    const c = fake([
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Îți propun trei schimbări. Le fac?' }] },
      { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Bine.' }] },
    ]);
    await runTurn({ store, profile: profile(), client: c, conversationId: conv, text: 'Cred că mi-am pus prea multe lucruri în program.', now: NOW });
    await runTurn({ store, profile: profile(), client: c, conversationId: conv, text: 'da', now: new Date(NOW.getTime() + 60_000) });
    expect(c.calls.map((x) => x.model)).toEqual(['sonnet', 'sonnet']);
    expect((c.calls[1].messages as ApiTurn[]).length).toBeGreaterThan(1); // are istoricul
  });
});

describe('memoria: pregătit pentru 2.0, fără să modifice nimic', () => {
  it('sub 20 de elemente le trimite pe toate; peste, alege ce ține de cerere', () => {
    const mk = (i: number, content: string, extra: Partial<MemoryItem> = {}): MemoryItem => ({ id: `m${i}`, createdAt: `2026-11-${String(10 + (i % 18)).padStart(2, '0')}T10:00:00Z`, updatedAt: '', version: 1, deletedAt: null, source: 'milo', content, kind: 'dynamic', provenance: 'chat', basis: 'declared', sensitive: false, enabled: true, ...extra });
    const few = Array.from({ length: 5 }, (_, i) => mk(i, `fapt ${i}`));
    expect(selectMemories(few, 'orice', NOW)).toHaveLength(5);
    const many = [...Array.from({ length: 30 }, (_, i) => mk(i, `detaliu fără legătură ${i}`)), mk(99, 'Gătesc pentru două persoane, prefer paste'), mk(98, 'Nu vreau sarcini după 21:00', { section: 'rules' })];
    const sel = selectMemories(many, 'ce gătesc mâine? paste?', NOW);
    expect(sel).toHaveLength(20);
    expect(sel.map((m) => m.id)).toEqual(expect.arrayContaining(['m99', 'm98']));
  });
});
