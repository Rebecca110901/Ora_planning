/**
 * Backup în cloud (Supabase). Copia completă a datelor, comprimată de aplicație și trimisă în bucăți.
 * Tabelele sunt accesibile doar serverului (cheia secretă). Datele despre ciclu nu ajung aici.
 *   { op: 'status' }                               → meta sau null
 *   { op: 'put', rev, part, total, data }          → salvează o bucată
 *   { op: 'commit', rev, total, meta }             → face revizia activă, șterge cele vechi
 *   { op: 'get', rev, part }                       → o bucată
 *   { op: 'clear' }                                → șterge backup-ul (la „Șterge toate datele”)
 */
import { checkAccess, json, readJson, sb, supabaseConfigured } from './_lib/common';

interface Body { op?: string; rev?: string; part?: number; total?: number; data?: string; meta?: Record<string, unknown> }

const REV = /^[a-z0-9-]{8,60}$/;

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  if (!supabaseConfigured()) return json(503, { error: 'not_configured', message: 'Backup-ul nu e configurat pe server.' });
  const b = await readJson<Body>(request, 4_000_000);
  if (!b?.op) return json(400, { error: 'bad_request', message: 'Cerere invalidă.' });
  const okRev = typeof b.rev === 'string' && REV.test(b.rev);
  const okPart = Number.isInteger(b.part) && b.part! >= 0 && b.part! < 200;
  try {
    if (b.op === 'status') {
      const rows = await sb('backup_meta?id=eq.1&select=rev,total,updated_at,meta');
      return json(200, { meta: rows?.[0] ?? null });
    }
    if (b.op === 'put') {
      if (!okRev || !okPart || typeof b.data !== 'string') return json(400, { error: 'bad_request', message: 'Bucată invalidă.' });
      await sb('backup_parts?on_conflict=rev,part', { method: 'POST', prefer: 'resolution=merge-duplicates', body: JSON.stringify([{ rev: b.rev, part: b.part, data: b.data }]) });
      return json(200, { ok: true });
    }
    if (b.op === 'commit') {
      if (!okRev || !Number.isInteger(b.total) || b.total! < 1 || b.total! > 200) return json(400, { error: 'bad_request', message: 'Revizie invalidă.' });
      const parts = await sb(`backup_parts?rev=eq.${b.rev}&select=part`);
      if ((parts ?? []).length !== b.total) return json(409, { error: 'incomplete', message: 'Backup incomplet; reîncerc.' });
      const meta = JSON.stringify(b.meta ?? {}).length < 5000 ? b.meta ?? {} : {};
      await sb('backup_meta?on_conflict=id', { method: 'POST', prefer: 'resolution=merge-duplicates', body: JSON.stringify([{ id: 1, rev: b.rev, total: b.total, updated_at: new Date().toISOString(), meta }]) });
      await sb(`backup_parts?rev=neq.${b.rev}`, { method: 'DELETE' });
      return json(200, { ok: true });
    }
    if (b.op === 'clear') {
      await sb('backup_meta?id=eq.1', { method: 'DELETE' });
      await sb('backup_parts?part=gte.0', { method: 'DELETE' });
      return json(200, { ok: true });
    }
    if (b.op === 'get') {
      if (!okRev || !okPart) return json(400, { error: 'bad_request', message: 'Cerere invalidă.' });
      const rows = await sb(`backup_parts?rev=eq.${b.rev}&part=eq.${b.part}&select=data`);
      if (!rows?.[0]) return json(404, { error: 'not_found', message: 'Bucata lipsește.' });
      return json(200, { data: rows[0].data });
    }
    return json(400, { error: 'bad_request', message: 'Operație necunoscută.' });
  } catch (e) {
    const msg = (e as Error).message;
    const missing = /42P01|does not exist|PGRST205/.test(msg);
    return json(502, { error: missing ? 'not_configured' : 'supabase', message: missing ? 'Tabelele de backup nu există încă în Supabase (rulează SQL-ul de backup).' : 'Backup-ul nu a reușit.', detail: msg.slice(0, 200) });
  }
}
