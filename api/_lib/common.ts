/** Utilitare comune funcțiilor serverless (fișierele din `_lib` nu devin rute). */

export function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Verifică codul de acces; întoarce un răspuns de eroare sau null dacă e în regulă. */
export function checkAccess(request: Request): Response | null {
  const code = process.env.ORA_ACCESS_CODE;
  if (!code) return json(503, { error: 'not_configured', message: 'Serverul nu are codul de acces configurat.' });
  const given = request.headers.get('x-ora-code') ?? '';
  if (!safeEqual(given.trim(), code.trim())) return json(401, { error: 'unauthorized', message: 'Cod de acces greșit.' });
  return null;
}

export function supabaseConfigured() {
  return !!process.env.SUPABASE_URL && !!process.env.SUPABASE_SECRET_KEY;
}

/** Apel REST către Supabase cu cheia secretă (doar în header-ul apikey). */
export async function sb(path: string, init: RequestInit & { prefer?: string } = {}) {
  const url = `${process.env.SUPABASE_URL!.replace(/\/$/, '')}/rest/v1/${path}`;
  const headers: Record<string, string> = { apikey: process.env.SUPABASE_SECRET_KEY!, 'content-type': 'application/json' };
  if (init.prefer) headers.prefer = init.prefer;
  let r: Response;
  try {
    r = await fetch(url, { ...init, headers });
  } catch (e) {
    const host = (() => { try { return new URL(url).host; } catch { return 'URL invalid'; } })();
    throw new Error(`nu pot contacta ${host}: ${(e as Error).message}`);
  }
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

export async function readJson<T>(request: Request, max = 200_000): Promise<T | null> {
  const raw = await request.text();
  if (raw.length > max) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
