import webpush from 'web-push';
import { sb } from './common';

let cached: { publicKey: string; privateKey: string } | null = null;

/** Cheile VAPID: generate o singură dată și păstrate în Supabase (tabel accesibil doar serverului). */
export async function getVapid() {
  if (cached) return cached;
  const rows = (await sb('app_secrets?name=in.(vapid_public,vapid_private)&select=name,value')) as { name: string; value: string }[];
  let pub = rows.find((r) => r.name === 'vapid_public')?.value;
  let priv = rows.find((r) => r.name === 'vapid_private')?.value;
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys();
    // ignore-duplicates: dacă două cereri generează simultan, câștigă prima
    await sb('app_secrets?on_conflict=name', {
      method: 'POST', prefer: 'resolution=ignore-duplicates',
      body: JSON.stringify([{ name: 'vapid_public', value: k.publicKey }, { name: 'vapid_private', value: k.privateKey }]),
    });
    const again = (await sb('app_secrets?name=in.(vapid_public,vapid_private)&select=name,value')) as { name: string; value: string }[];
    pub = again.find((r) => r.name === 'vapid_public')!.value;
    priv = again.find((r) => r.name === 'vapid_private')!.value;
  }
  cached = { publicKey: pub, privateKey: priv };
  webpush.setVapidDetails('mailto:ora-planning@users.noreply.github.com', pub, priv);
  return cached;
}
