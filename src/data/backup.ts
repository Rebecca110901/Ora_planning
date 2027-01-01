/**
 * Backup automat în cloud (Supabase, prin serverul Ora).
 * - după fiecare modificare (cu întârziere) și când aplicația trece în fundal;
 * - la o instalare nouă (date locale goale) restaurează automat cel mai recent backup;
 * - nu suprascrie niciodată un backup cu date goale;
 * - datele despre ciclu și fotografiile/măsurătorile corporale NU pleacă de pe telefon.
 */
import { SENSITIVE_COLLECTIONS, type BaseEntity, type CollectionName } from '@/domain/types';
import { getAccessCode } from './secret';
import type { Store } from './store';

const BASE = process.env.EXPO_PUBLIC_API_BASE ?? '';
const CHUNK = 2_500_000;
const LAST_KEY = 'ora.backup.last';

/** Colecții care înseamnă „date introduse de tine” (pentru a recunoaște o instalare goală). */
const USER_COLLECTIONS: CollectionName[] = [
  'tasks', 'recurrences', 'projects', 'goals', 'accounts', 'transactions', 'obligations', 'savingGoals', 'recipes', 'mealPlans',
  'shoppingItems', 'habits', 'habitLogs', 'routines', 'notes', 'inbox', 'memory', 'conversations', 'workouts', 'plannedSessions',
];

export function userRecordCount(store: Store) {
  return store.exportRecords().filter((r) => USER_COLLECTIONS.includes(r.collection) && !r.record.isDemo && !r.record.deletedAt).length;
}

export interface BackupMeta { rev: string; total: number; updated_at: string; meta: { records?: number; userRecords?: number; device?: string } }

export type BackupState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string }
  | { kind: 'restored'; at: string; records: number }
  | { kind: 'error'; message: string; notConfigured?: boolean }
  | { kind: 'no_code' };

let state: BackupState = { kind: 'idle' };
const listeners = new Set<(s: BackupState) => void>();
function set(s: BackupState) {
  state = s;
  for (const l of listeners) l(s);
}
export function backupState() {
  return state;
}
export function onBackupState(fn: (s: BackupState) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function lastBackupAt(): string | null {
  try {
    return globalThis.localStorage?.getItem(LAST_KEY) ?? null;
  } catch {
    return null;
  }
}
function rememberBackup(at: string) {
  try {
    globalThis.localStorage?.setItem(LAST_KEY, at);
  } catch {
    /* nimic */
  }
}

class BackupError extends Error {
  constructor(message: string, public notConfigured = false) {
    super(message);
  }
}

async function call<T>(body: unknown): Promise<T> {
  const code = getAccessCode();
  if (!code) throw new BackupError('no_code');
  let r: Response;
  try {
    r = await fetch(`${BASE}/api/backup`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ora-code': code }, body: JSON.stringify(body) });
  } catch {
    throw new BackupError('Fără internet — backup-ul se face când revii online.');
  }
  const j = (await r.json().catch(() => null)) as { message?: string; detail?: string; error?: string } | null;
  if (!r.ok) throw new BackupError(j?.detail ? `${j.message} [${j.detail}]` : (j?.message ?? `Eroare ${r.status}.`), j?.error === 'not_configured');
  return j as T;
}

/* ---------- Codare: gzip + base64 când browserul o permite ---------- */

function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function encode(text: string): Promise<string> {
  if (typeof CompressionStream === 'undefined') return `js:${text}`;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return `gz:${toBase64(new Uint8Array(await new Response(stream).arrayBuffer()))}`;
}
export async function decode(payload: string): Promise<string> {
  if (payload.startsWith('js:')) return payload.slice(3);
  const stream = new Blob([fromBase64(payload.slice(3)) as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

/* ---------- Operații ---------- */

interface Snapshot { v: 1; at: string; records: { collection: CollectionName; record: BaseEntity }[] }

export async function remoteStatus() {
  return (await call<{ meta: BackupMeta | null }>({ op: 'status' })).meta;
}

export async function uploadBackup(store: Store, remote?: BackupMeta | null) {
  const records = store.exportRecords(SENSITIVE_COLLECTIONS);
  const userRecords = userRecordCount(store);
  // Protecție: o instalare goală nu înlocuiește un backup cu date.
  if (userRecords === 0 && (remote?.meta.userRecords ?? 0) > 0) return false;
  const at = new Date().toISOString();
  const snap: Snapshot = { v: 1, at, records };
  const payload = await encode(JSON.stringify(snap));
  const parts: string[] = [];
  for (let i = 0; i < payload.length; i += CHUNK) parts.push(payload.slice(i, i + CHUNK));
  const rev = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  for (let i = 0; i < parts.length; i++) await call({ op: 'put', rev, part: i, total: parts.length, data: parts[i] });
  await call({ op: 'commit', rev, total: parts.length, meta: { records: records.length, userRecords, device: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : '' } });
  rememberBackup(at);
  return true;
}

export async function downloadBackup(meta: BackupMeta): Promise<Snapshot> {
  let payload = '';
  for (let i = 0; i < meta.total; i++) payload += (await call<{ data: string }>({ op: 'get', rev: meta.rev, part: i })).data;
  const snap = JSON.parse(await decode(payload)) as Snapshot;
  if (snap.v !== 1 || !Array.isArray(snap.records)) throw new BackupError('Backup-ul are un format necunoscut.');
  return snap;
}

export async function restoreFrom(store: Store, meta: BackupMeta) {
  const snap = await downloadBackup(meta);
  // datele despre ciclu de pe acest telefon rămân neatinse
  await store.restoreRecords(snap.records, SENSITIVE_COLLECTIONS);
  rememberBackup(meta.updated_at);
  return snap.records.length;
}

let controller: { saveNow: () => Promise<void>; forget: () => void } | null = null;
export function backupNow() {
  return controller?.saveNow() ?? Promise.resolve();
}

/** Șterge backup-ul din cloud (folosit când utilizatoarea alege „Șterge toate datele”). */
export async function clearCloudBackup() {
  await call({ op: 'clear' });
  controller?.forget();
  try { globalThis.localStorage?.removeItem(LAST_KEY); } catch { /* nimic */ }
}

/** Restaurare manuală din Setări. */
export async function restoreLatest(store: Store) {
  const meta = await remoteStatus();
  if (!meta) throw new Error('Nu există încă un backup în cloud.');
  return restoreFrom(store, meta);
}

/** Pornire: dacă telefonul e gol și există backup → restaurează. Apoi programează backup-urile. */
export function startCloudBackup(store: Store, onRestored?: () => Promise<void>) {
  let ready = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let again = false;
  let remote: BackupMeta | null = null;

  const fail = (e: unknown) => {
    if (e instanceof BackupError && e.message === 'no_code') set({ kind: 'no_code' });
    else set({ kind: 'error', message: e instanceof Error ? e.message : 'Backup-ul nu a reușit.', notConfigured: e instanceof BackupError && e.notConfigured });
  };

  const boot = async () => {
    try {
      remote = await remoteStatus();
      if (remote && userRecordCount(store) === 0) {
        const n = await restoreFrom(store, remote);
        await onRestored?.();
        set({ kind: 'restored', at: remote.updated_at, records: n });
      }
      ready = true;
      if (state.kind !== 'restored') await save();
    } catch (e) {
      fail(e);
    }
  };

  const save = async () => {
    if (!ready) return boot();
    if (running) { again = true; return; }
    running = true;
    set({ kind: 'saving' });
    try {
      const done = await uploadBackup(store, remote);
      if (done) {
        remote = { ...(remote ?? { rev: '', total: 1, updated_at: '' }), meta: { ...(remote?.meta ?? {}), userRecords: userRecordCount(store) } } as BackupMeta;
        set({ kind: 'saved', at: lastBackupAt() ?? new Date().toISOString() });
      } else set({ kind: 'idle' });
    } catch (e) {
      fail(e);
    } finally {
      running = false;
      if (again) { again = false; schedule(); }
    }
  };

  const schedule = (ms = 8000) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { void save(); }, ms);
  };

  void boot();
  controller = { saveNow: () => save(), forget: () => { remote = null; } };
  const unsub = store.subscribe((changed) => {
    if (changed.size === 1 && changed.has('notifications')) return;
    schedule();
  });
  const onHide = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && timer) { clearTimeout(timer); timer = null; void save(); }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onHide);
  const retry = setInterval(() => { if (state.kind === 'error' || state.kind === 'no_code') void save(); }, 120_000);
  return {
    saveNow: () => save(),
    stop: () => {
      unsub();
      clearInterval(retry);
      if (timer) clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onHide);
    },
  };
}

/** Cere browserului să nu șteargă datele locale când e puțin spațiu (nu protejează la ștergerea aplicației). */
export async function requestPersistentStorage() {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) await navigator.storage.persist();
  } catch {
    /* nimic */
  }
}
