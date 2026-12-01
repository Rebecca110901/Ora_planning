import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import type { ModelClient } from './agent';
import { dueRitual, generateRitual } from './rituals';

const TZ = 'Europe/Bucharest';
const at = (iso: string) => new Date(iso);

describe('ritualuri', () => {
  it('Morning după 07:00, Evening după 22:00 (nu 21:30), nimic înainte de 07:00', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    await ensureDefaults(store);
    const r = store.all('rituals');
    expect(dueRitual(r, at('2026-12-01T04:30:00Z'), TZ)).toBeNull(); // 06:30
    expect(dueRitual(r, at('2026-12-01T05:00:00Z'), TZ)).toBe('morning'); // 07:00
    expect(dueRitual(r, at('2026-12-01T19:30:00Z'), TZ)).toBe('morning'); // 21:30
    expect(dueRitual(r, at('2026-12-01T20:00:00Z'), TZ)).toBe('evening'); // 22:00
  });

  it('se generează o singură dată pe zi, cu modelul economic, și contează la cost', async () => {
    const store = new Store(new MemoryAdapter());
    await store.init();
    await ensureDefaults(store);
    const p = { ...store.all('profile')[0], timezone: TZ };
    let calls = 0;
    const client: ModelClient = {
      send: async (req) => {
        calls++;
        expect(req.model).toBe('haiku');
        expect(req.tools).toHaveLength(0);
        return { stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 120 }, content: [{ type: 'text', text: 'Neața! Azi ai ziua liberă.' }] };
      },
    };
    const now = at('2026-12-01T06:00:00Z');
    const a = await generateRitual(store, p, client, 'morning', now);
    const b = await generateRitual(store, p, client, 'morning', now);
    expect(calls).toBe(1);
    expect(a?.text).toContain('Neața');
    expect(b?.id).toBe(a?.id);
    expect(a?.usage?.[0].model).toBe('haiku');
  });
});
