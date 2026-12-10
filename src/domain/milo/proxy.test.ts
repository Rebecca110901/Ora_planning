import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../api/milo';

const req = (body: unknown, code = 'cod-bun', ip = '1.1.1.1') => new Request('https://x/api/milo', { method: 'POST', headers: { 'x-ora-code': code, 'x-forwarded-for': ip, 'content-type': 'application/json' }, body: JSON.stringify(body) });
let sent: Record<string, unknown> | null = null;
beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.ORA_ACCESS_CODE = 'cod-bun';
  sent = null;
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init: { body: string }) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200 }); }));
});
afterEach(() => vi.unstubAllGlobals());

describe('proxy-ul /api/milo', () => {
  it('acceptă doar modelele și instrumentele lui Milo', async () => {
    expect((await POST(req({ model: 'opus', messages: [{ role: 'user', content: 'hei' }] }))).status).toBe(400);
    expect((await POST(req({ model: 'haiku', messages: [{ role: 'user', content: 'hei' }], tools: [{ name: 'rm_rf', description: 'x', input_schema: {} }] }))).status).toBe(400);
    expect((await POST(req({ model: 'haiku', messages: [{ role: 'system', content: 'x' }] }))).status).toBe(400);
    expect(sent).toBeNull();
  });

  it('cache: persona și contextul stabil au punct de cache, ora nu; ultimul mesaj e cache-uit', async () => {
    const r = await POST(req({ model: 'haiku', effort: 'low', context: 'PROGRAM AZI…', contextVolatile: 'ACUM: ora 10:00.', messages: [{ role: 'user', content: 'Bună!' }], tools: [{ name: 'get_day', description: 'x', input_schema: { type: 'object' } }] }));
    expect(r.status).toBe(200);
    const sys = sent!.system as { text: string; cache_control?: unknown }[];
    expect(sys.map((b) => !!b.cache_control)).toEqual([true, true, false]);
    expect(sent!.model).toBe('claude-haiku-5-5');
    expect(sent!.output_config).toEqual({ effort: 'low' });
    const msgs = sent!.messages as { content: { cache_control?: unknown }[] }[];
    expect(msgs[0].content[0].cache_control).toEqual({ type: 'ephemeral' });
  });

  it('codul greșit de prea multe ori blochează temporar, chiar și ghicirea corectă', async () => {
    for (let i = 0; i < 8; i++) expect((await POST(req({ messages: [] }, 'gresit', '9.9.9.9'))).status).toBe(401);
    expect((await POST(req({ model: 'haiku', messages: [{ role: 'user', content: 'x' }] }, 'cod-bun', '9.9.9.9'))).status).toBe(429);
    expect((await POST(req({ model: 'haiku', messages: [{ role: 'user', content: 'x' }] }, 'cod-bun', '2.2.2.2'))).status).toBe(200);
  });
});
