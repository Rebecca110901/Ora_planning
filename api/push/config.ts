/** Returnează cheia publică pentru abonarea la notificări. */
import { checkAccess, json, supabaseConfigured } from '../_lib/common';
import { getVapid } from '../_lib/vapid';

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  if (!supabaseConfigured()) return json(503, { error: 'not_configured', message: 'Notificările nu sunt configurate încă (lipsește Supabase).' });
  try {
    const { publicKey } = await getVapid();
    return json(200, { publicKey });
  } catch (e) {
    return json(502, { error: 'supabase', message: 'Nu am putut citi configurarea din Supabase. Ai rulat scriptul setup.sql?', detail: (e as Error).message.slice(0, 200) });
  }
}
