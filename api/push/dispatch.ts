/**
 * Apelat în fiecare minut de Supabase (pg_cron): trimite notificările ajunse la scadență.
 * Le marchează întâi ca trimise, ca un apel suprapus să nu le dubleze.
 */
import webpush from 'web-push';
import { checkAccess, json, sb, supabaseConfigured } from '../_lib/common';
import { getVapid } from '../_lib/vapid';

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  if (!supabaseConfigured()) return json(503, { error: 'not_configured' });
  const now = new Date();
  const stale = new Date(now.getTime() - 2 * 3600_000).toISOString(); // nu trimitem notificări vechi de peste 2 ore
  try {
    const due = (await sb(
      `scheduled_notifications?sent_at=is.null&fire_at=lte.${now.toISOString()}&fire_at=gte.${stale}&select=key,title,body,url&order=fire_at.asc&limit=20`,
    )) as { key: string; title: string; body: string; url: string | null }[];
    if (!due.length) return json(200, { sent: 0 });
    const keys = due.map((d) => `"${d.key.replace(/"/g, '')}"`).join(',');
    await sb(`scheduled_notifications?key=in.(${encodeURIComponent(keys)})`, { method: 'PATCH', body: JSON.stringify({ sent_at: now.toISOString() }) });

    await getVapid();
    const subs = (await sb('push_subscriptions?select=endpoint,subscription')) as { endpoint: string; subscription: webpush.PushSubscription }[];
    let sent = 0;
    for (const d of due) {
      const payload = JSON.stringify({ title: d.title, body: d.body, url: d.url ?? '/', tag: d.key });
      for (const s of subs) {
        try {
          await webpush.sendNotification(s.subscription, payload, { TTL: 3600, urgency: 'normal' });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE' });
        }
      }
    }
    return json(200, { sent });
  } catch (e) {
    return json(502, { error: 'dispatch', detail: (e as Error).message.slice(0, 200) });
  }
}
