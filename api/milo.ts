/**
 * Funcția serverless care face legătura dintre aplicație și Claude.
 * - Cheia ANTHROPIC_API_KEY stă DOAR aici (variabilă de mediu Vercel), niciodată în aplicație.
 * - Acces permis doar cu ORA_ACCESS_CODE (codul ales de utilizatoare).
 * - Nu salvează și nu loghează conținutul conversațiilor.
 * - Limita de cost e impusă și în Anthropic Console (10 USD/lună).
 */
import { MILO_PERSONA } from '../src/domain/milo/persona';

const MODELS: Record<string, { id: string; effort: string; maxTokens: number }> = {
  sonnet: { id: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 4000 },
  haiku: { id: 'claude-haiku-5-5', effort: 'low', maxTokens: 2000 },
};
const MAX_BODY = 400_000;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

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

  const given = request.headers.get('x-ora-code') ?? '';
  if (!safeEqual(given.trim(), code.trim())) return json(401, { error: 'unauthorized', message: 'Cod de acces greșit.' });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'too_large', message: 'Conversația e prea lungă.' });

  let body: { model?: string; context?: string; messages?: unknown[]; tools?: unknown[] };
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'bad_json', message: 'Cerere invalidă.' });
  }
  const model = MODELS[body.model ?? 'sonnet'];
  if (!model || !Array.isArray(body.messages) || body.messages.length === 0) return json(400, { error: 'bad_request', message: 'Cerere invalidă.' });

  const payload = JSON.stringify({
    model: model.id,
    max_tokens: model.maxTokens,
    output_config: { effort: model.effort },
    system: [
      { type: 'text', text: MILO_PERSONA, cache_control: { type: 'ephemeral' } },
      ...(body.context ? [{ type: 'text', text: String(body.context).slice(0, 60_000) }] : []),
    ],
    tools: Array.isArray(body.tools) && body.tools.length ? body.tools : undefined,
    messages: body.messages,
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
