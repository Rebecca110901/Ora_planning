/**
 * Înlocuiește planul de notificări netrimise cu cel calculat de aplicație.
 * Astfel o sarcină finalizată/mutată/ștearsă nu mai primește notificări vechi (invalidare).
 */
import { checkAccess, json, readJson, sb, supabaseConfigured } from '../_lib/common';

interface Item { key: string; fire_at: string; title: string; body: string; url?: string }

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  if (!supabaseConfigured()) return json(503, { error: 'not_configured', message: 'Notificările nu sunt configurate încă.' });
  const body = await readJson<{ items?: Item[] }>(request);
  const items = Array.isArray(body?.items) ? body!.items : null;
  if (!items || items.length > 500) return json(400, { error: 'bad_request', message: 'Plan invalid.' });
  const now = Date.now();
  const clean = items
    .filter((i) => typeof i.key === 'string' && i.key.length <= 200 && !Number.isNaN(Date.parse(i.fire_at)) && Date.parse(i.fire_at) > now - 60_000)
    .map((i) => ({ key: i.key, fire_at: new Date(i.fire_at).toISOString(), title: String(i.title).slice(0, 120), body: String(i.body).slice(0, 300), url: i.url ? String(i.url).slice(0, 300) : null }));
  try {
    await sb('scheduled_notifications?sent_at=is.null', { method: 'DELETE' });
    if (clean.length) {
      // cheile deja trimise nu se retrimit (ignore-duplicates)
      await sb('scheduled_notifications?on_conflict=key', { method: 'POST', prefer: 'resolution=ignore-duplicates', body: JSON.stringify(clean) });
    }
    return json(200, { ok: true, scheduled: clean.length });
  } catch (e) {
    return json(502, { error: 'supabase', message: 'Nu am putut salva planul de notificări.', detail: (e as Error).message.slice(0, 200) });
  }
}
