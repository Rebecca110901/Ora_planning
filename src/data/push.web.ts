/**
 * Notificări pe web (iPhone: doar din aplicația adăugată pe ecranul principal, iOS 16.4+).
 * Planul se calculează în aplicație și se trimite serverului; serverul le livrează la timp.
 */
import type { PlannedNotification } from '@/domain/notifications';
import { getAccessCode } from './secret';

export type PushStatus = 'unsupported' | 'needs_install' | 'denied' | 'off' | 'on' | 'not_configured';
const ENABLED = 'ora.push.enabled';
const LAST_HASH = 'ora.push.lastHash';
const BASE = process.env.EXPO_PUBLIC_API_BASE ?? '';

function ls(k: string, v?: string | null) {
  try {
    if (v === undefined) return window.localStorage.getItem(k);
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    // stocare indisponibilă
  }
  return null;
}

function supported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function standalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}
function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function pushEnabledLocally() {
  return ls(ENABLED) === '1';
}

export function pushStatus(): PushStatus {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIOS() && !standalone()) return 'needs_install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && pushEnabledLocally() ? 'on' : 'off';
}

export async function registerServiceWorker() {
  if (!supported()) return;
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    // fără service worker: aplicația merge, doar fără notificări
  }
}

async function api(path: string, body: unknown) {
  const code = getAccessCode();
  if (!code) throw new Error('Conectează-l întâi pe Milo (codul de acces).');
  const r = await fetch(`${BASE}/api/push/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ora-code': code }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as { message?: string; detail?: string; publicKey?: string };
  if (r.status === 503) throw Object.assign(new Error(j.message ?? 'Notificările nu sunt configurate pe server.'), { code: 'not_configured' });
  if (!r.ok) throw new Error(j.message ? (j.detail ? `${j.message} (${j.detail})` : j.message) : `Eroare ${r.status}`);
  return j;
}

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Trebuie apelată dintr-o atingere (cerință iOS pentru permisiune). */
export async function enablePush(): Promise<PushStatus> {
  const st = pushStatus();
  if (st === 'needs_install' || st === 'unsupported' || st === 'denied') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  await registerServiceWorker();
  const reg = await navigator.serviceWorker.ready;
  try {
    const { publicKey } = await api('config', {});
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey!) }));
    await api('subscribe', { subscription: sub.toJSON() });
  } catch (e) {
    if ((e as { code?: string }).code === 'not_configured') return 'not_configured';
    throw e;
  }
  ls(ENABLED, '1');
  ls(LAST_HASH, null);
  return 'on';
}

export async function disablePush() {
  ls(ENABLED, null);
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await api('subscribe', { unsubscribe: sub.endpoint }).catch(() => undefined);
      await sub.unsubscribe();
    }
  } catch {
    // ignorăm
  }
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return String(h);
}

/** Trimite planul doar dacă s-a schimbat. */
export async function syncSchedule(items: PlannedNotification[]): Promise<boolean> {
  if (!pushEnabledLocally() || !getAccessCode()) return false;
  const payload = items.map((i) => ({ key: i.key, fire_at: i.fireAt, title: i.title, body: i.body, url: i.url }));
  const h = hash(JSON.stringify(payload));
  if (ls(LAST_HASH) === h) return true;
  await api('schedule', { items: payload });
  ls(LAST_HASH, h);
  return true;
}
