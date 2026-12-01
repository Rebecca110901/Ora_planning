/** Salvează (sau șterge) abonamentul de notificări al unui dispozitiv. */
import { checkAccess, json, readJson, sb, supabaseConfigured } from '../_lib/common';

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  if (!supabaseConfigured()) return json(503, { error: 'not_configured', message: 'Notificările nu sunt configurate încă.' });
  const body = await readJson<{ subscription?: { endpoint?: string }; unsubscribe?: string }>(request, 10_000);
  try {
    if (body?.unsubscribe) {
      await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(body.unsubscribe)}`, { method: 'DELETE' });
      return json(200, { ok: true });
    }
    const endpoint = body?.subscription?.endpoint;
    if (!endpoint || !/^https:\/\//.test(endpoint)) return json(400, { error: 'bad_request', message: 'Abonament invalid.' });
    await sb('push_subscriptions?on_conflict=endpoint', {
      method: 'POST', prefer: 'resolution=merge-duplicates',
      body: JSON.stringify([{ endpoint, subscription: body!.subscription }]),
    });
    return json(200, { ok: true });
  } catch (e) {
    return json(502, { error: 'supabase', message: 'Nu am putut salva abonamentul.', detail: (e as Error).message.slice(0, 200) });
  }
}
