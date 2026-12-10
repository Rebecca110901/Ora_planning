/**
 * Funcția serverless care face legătura dintre aplicație și Claude.
 * - Cheia ANTHROPIC_API_KEY stă DOAR aici (variabilă de mediu Vercel), niciodată în aplicație.
 * - Acces permis doar cu ORA_ACCESS_CODE (codul ales de utilizatoare).
 * - Nu salvează și nu loghează conținutul conversațiilor.
 * - Limita de cost e impusă și în Anthropic Console (10 USD/lună).
 */
import { MILO_PERSONA } from '../src/domain/milo/persona';
import { ALL_TOOL_NAMES } from '../src/domain/milo/toolNames';

// Identificatori verificați în documentația Anthropic (decembrie 2026). Doar aceste modele sunt acceptate.
const MODELS: Record<string, { id: string; effort: string; maxTokens: number }> = {
  sonnet: { id: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 4000 },
  haiku: { id: 'claude-haiku-5-5', effort: 'low', maxTokens: 3000 },
};
const EFFORTS = new Set(['low', 'medium']);
const MAX_MESSAGES = 60;
const MAX_TOOLS = 40;

/**
 * Limitarea ratei, în memoria instanței serverless (fără bază de date): oprește rafalele și
 * încercările repetate de cod greșit. O instanță nouă pornește de la zero — o limită strictă,
 * persistentă, vine odată cu registrul de cost pe server (etapa „Buget pe server”).
 */
const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const xs = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  xs.push(now);
  hits.set(key, xs);
  if (hits.size > 500) for (const [k, v] of hits) if (!v.some((t) => now - t < 86_400_000)) hits.delete(k);
  return xs.length > max;
}

function validTools(tools: unknown): tools is { name: string; description: string; input_schema: object }[] {
  if (!Array.isArray(tools) || tools.length > MAX_TOOLS) return false;
  return tools.every((t) => t && typeof t === 'object' && typeof (t as { name?: unknown }).name === 'string' && ALL_TOOL_NAMES.has((t as { name: string }).name)
    && typeof (t as { description?: unknown }).description === 'string' && typeof (t as { input_schema?: unknown }).input_schema === 'object');
}

function validMessages(ms: unknown): ms is { role: string; content: unknown }[] {
  return Array.isArray(ms) && ms.length > 0 && ms.length <= MAX_MESSAGES
    && ms.every((m) => m && typeof m === 'object' && ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'assistant') && (typeof (m as { content?: unknown }).content === 'string' || Array.isArray((m as { content?: unknown }).content)));
}

/** Punct de cache pe ultimul mesaj: pașii următori ai aceluiași răspuns (după instrumente) citesc din cache. */
function withMessageCache(ms: { role: string; content: unknown }[]) {
  const out = ms.map((m) => ({ ...m }));
  const last = out[out.length - 1];
  const blocks = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : (last.content as Record<string, unknown>[]).map((b) => ({ ...b }));
  if (blocks.length) blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: 'ephemeral' } };
  last.content = blocks;
  return out;
}
const MAX_BODY = 3_500_000; // permite o fotografie de bon (max. ~2,5 MB în base64)

import { json } from './_lib/common';

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function POST(request: Request): Promise<Response> {
  const key = process.env.ANTHROPIC_API_KEY;
  const code = process.env.ORA_ACCESS_CODE;
  if (!key || !code) return json(503, { error: 'not_configured', message: 'Milo nu e configurat încă pe server (lipsește cheia sau codul de acces).' });

  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'necunoscut';
  const badKey = `bad:${ip}`;
  const recentBad = (hits.get(badKey) ?? []).filter((t) => Date.now() - t < 600_000).length;
  if (recentBad >= 8) return json(429, { error: 'rate_limited', message: 'Prea multe încercări cu un cod greșit. Încearcă peste 10 minute.' });
  const given = request.headers.get('x-ora-code') ?? '';
  if (!safeEqual(given.trim(), code.trim())) {
    limited(badKey, 8, 600_000);
    return json(401, { error: 'unauthorized', message: 'Cod de acces greșit.' });
  }
  if (limited('ok:minute', 20, 60_000) || limited('ok:day', 400, 86_400_000)) return json(429, { error: 'rate_limited', message: 'Prea multe cereri într-un timp scurt. Încearcă din nou peste un minut.' });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'too_large', message: 'Conversația e prea lungă.' });

  let body: { model?: string; context?: string; contextVolatile?: string; effort?: string; messages?: unknown[]; tools?: unknown[] };
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'bad_json', message: 'Cerere invalidă.' });
  }
  const model = MODELS[body.model ?? 'sonnet'];
  if (!model || !validMessages(body.messages)) return json(400, { error: 'bad_request', message: 'Cerere invalidă.' });
  if (body.tools !== undefined && !validTools(body.tools)) return json(400, { error: 'bad_tools', message: 'Instrumente neacceptate.' });
  const effort = body.effort && EFFORTS.has(body.effort) ? body.effort : model.effort;

  const payload = JSON.stringify({
    model: model.id,
    max_tokens: model.maxTokens,
    output_config: { effort },
    // Ordinea contează pentru cache: instrumente + persona (stabile) → contextul zilei (cache) → ora (volatil).
    system: [
      { type: 'text', text: MILO_PERSONA, cache_control: { type: 'ephemeral' } },
      ...(body.context ? [{ type: 'text', text: String(body.context).slice(0, 60_000), cache_control: { type: 'ephemeral' } }] : []),
      ...(body.contextVolatile ? [{ type: 'text', text: String(body.contextVolatile).slice(0, 500) }] : []),
    ],
    tools: Array.isArray(body.tools) && body.tools.length ? body.tools : undefined,
    messages: withMessageCache(body.messages),
  });

  // O reîncercare la supraîncărcare/erori temporare (429, 500, 529).
  let upstream: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: payload,
    }).catch(() => null);
    if (upstream && ![429, 500, 502, 503, 529].includes(upstream.status)) break;
    await new Promise((r) => setTimeout(r, 1500));
  }

  if (!upstream) return json(502, { error: 'network', message: 'Nu am putut contacta serviciul AI.' });
  const data = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
  if (!upstream.ok || !data) {
    const err = (data?.error as { type?: string; message?: string } | undefined) ?? {};
    const status = upstream.status;
    const message =
      status === 429 ? 'Prea multe cereri deodată. Încearcă din nou peste un minut.'
        : status === 529 || status >= 500 ? 'Serviciul AI e supraîncărcat momentan. Încearcă din nou peste puțin timp.'
          : status === 401 || status === 403 ? 'Cheia AI de pe server nu e validă.'
            : err.type === 'billing_error' || /credit|billing/i.test(err.message ?? '') ? 'Creditul AI s-a epuizat sau limita a fost atinsă. Funcțiile manuale merg în continuare.'
              : 'Serviciul AI a respins cererea.';
    // Detaliul tehnic (fără date personale) ajută la diagnostic.
    return json(status >= 400 && status < 600 ? status : 502, { error: err.type ?? 'upstream', message, detail: `${status} ${err.type ?? ''}: ${(err.message ?? '').slice(0, 300)}` });
  }
  return json(200, { content: data.content, stop_reason: data.stop_reason, usage: data.usage, model: data.model });
}

export function GET(): Response {
  return json(200, { ok: true, configured: !!process.env.ANTHROPIC_API_KEY && !!process.env.ORA_ACCESS_CODE });
}
