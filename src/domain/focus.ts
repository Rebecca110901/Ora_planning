/**
 * Cronometru de focus (spec cap. 4, 17): start / pauză / reluare / stop, salvat în store,
 * deci supraviețuiește închiderii aplicației. Timpul efectiv ajunge în `actualMinutes`.
 */
import type { Actor, Store } from '@/data/store';
import { materializeOps } from './recurrence';
import type { FocusSession, Task } from './types';

export function activeSession(sessions: FocusSession[]): FocusSession | undefined {
  return sessions.find((s) => !s.endedAt && !s.deletedAt);
}

export function elapsedMs(s: FocusSession, now: Date): number {
  const end = s.endedAt ? Date.parse(s.endedAt) : now.getTime();
  const pausedNow = s.pausedAt ? end - Date.parse(s.pausedAt) : 0;
  return Math.max(0, end - Date.parse(s.startedAt) - s.pausedMs - pausedNow);
}

export function formatClock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

export async function startFocus(store: Store, t: Task, now = new Date(), actor: Actor = 'user') {
  if (t.kind === 'event') throw new Error('Cronometrul e pentru sarcini, nu pentru evenimente.');
  if (activeSession(store.all('focusSessions'))) throw new Error('Ai deja un cronometru pornit. Oprește-l întâi.');
  const { ops, real } = materializeOps(store, t);
  const session: FocusSession = { ...store.base('manual'), taskId: real.id, startedAt: now.toISOString(), pausedMs: 0, pausedAt: null, endedAt: null };
  ops.push({ type: 'put', collection: 'focusSessions', record: session });
  if (real.status !== 'done') ops.push({ type: 'patch', collection: 'tasks', id: real.id, changes: { status: 'in_progress' } });
  return store.commit({ actor, kind: 'focus.start', description: `Cronometru pornit: ${t.title}`, ops });
}

export async function pauseFocus(store: Store, s: FocusSession, now = new Date()) {
  if (s.pausedAt || s.endedAt) return;
  return store.commit({ actor: 'user', kind: 'focus.pause', description: 'Cronometru pus pe pauză', ops: [{ type: 'patch', collection: 'focusSessions', id: s.id, changes: { pausedAt: now.toISOString() }, expectedVersion: s.version }] });
}

export async function resumeFocus(store: Store, s: FocusSession, now = new Date()) {
  if (!s.pausedAt || s.endedAt) return;
  const pausedMs = s.pausedMs + (now.getTime() - Date.parse(s.pausedAt));
  return store.commit({ actor: 'user', kind: 'focus.resume', description: 'Cronometru reluat', ops: [{ type: 'patch', collection: 'focusSessions', id: s.id, changes: { pausedAt: null, pausedMs }, expectedVersion: s.version }] });
}

/** Oprește cronometrul și adaugă timpul la durata efectivă. `finished` marchează sarcina ca realizată. */
export async function stopFocus(store: Store, s: FocusSession, finished: boolean, now = new Date()) {
  const t = store.get('tasks', s.taskId);
  const ms = elapsedMs(s, now);
  const minutes = Math.round(ms / 60000);
  const ops = [
    { type: 'patch' as const, collection: 'focusSessions' as const, id: s.id, changes: { endedAt: now.toISOString(), pausedAt: null, pausedMs: s.pausedMs + (s.pausedAt ? now.getTime() - Date.parse(s.pausedAt) : 0) }, expectedVersion: s.version },
  ];
  if (t) {
    const status: Task['status'] = finished ? 'done' : t.start ? 'planned' : 'unscheduled';
    ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { actualMinutes: (t.actualMinutes ?? 0) + minutes, status } } as never);
  }
  return store.commit({
    actor: 'user', kind: 'focus.stop',
    description: `${finished ? 'Finalizat' : 'Oprit'} după ${minutes} min: ${t?.title ?? 'activitate'}`,
    ops,
  });
}
