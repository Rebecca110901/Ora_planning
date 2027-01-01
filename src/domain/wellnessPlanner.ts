/**
 * Wellness ↔ Planner: suplimentele programate, consultațiile medicale și rutina de seară apar în
 * timeline ca activități reale (cheie `wellnessKey`, create/șterse idempotent, fără dubluri).
 * Bifările se sincronizează în ambele sensuri:
 *  - suplimente: bifa din Planner creează/șterge administrarea (cu stocul); bifa din Wellness bifează activitatea;
 *  - mișcare: bifa din Planner înregistrează activitatea planificată; un antrenament făcut în Wellness bifează activitatea.
 * Notificările rămân cele din Wellness (activitățile acestea nu au memento-uri proprii).
 */
import type { Op, Store } from '@/data/store';
import { ritualSources, syncRitualHabits } from './dailyRituals';
import { doseData, doseText, dosesOn, toggleTaken } from './dose';
import { effectiveDate } from './health';
import { logActivity, movementData, plannedOn } from './movement';
import { draftToFields } from './tasks';
import { addDays } from './time';
import type { LocalDate, Task } from './types';
import { defaultIntensity, syncHydrationHabit } from './wellnessDaily';

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

interface Want { key: string; date: LocalDate; title: string; time: string | null; minutes: number; kind: 'task' | 'event'; description: string }

export function wellnessWanted(store: Store, today: LocalDate, days = 14): Map<string, Want> {
  const st = live(store.all('wellnessSettings'))[0];
  const tl = { doses: true, evening: false, eveningTime: '22:00', ...(st?.timeline ?? {}) }; // Evening Review nu mai apare în program (doar vitaminele)
  const d = doseData((k) => store.all(k));
  const want = new Map<string, Want>();
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    if (tl.doses) for (const it of dosesOn(d, date)) {
      if (it.supplement.status !== 'active') continue;
      want.set(`dose|${it.key}`, { key: `dose|${it.key}`, date, title: `${it.supplement.category ?? it.supplement.name} · ${doseText(it.supplement.dose, it.supplement.doseUnit)}`, time: it.slot.time, minutes: 5, kind: 'task', description: it.supplement.instructions ?? 'Wellness › Treatment' });
    }
    if (tl.evening) want.set(`evening|${date}`, { key: `evening|${date}`, date, title: 'Evening Review', time: tl.eveningTime, minutes: 30, kind: 'event', description: 'Skincare, lectură, relaxare — apoi somn' });
  }
  const sups = store.all('supplements'), logs = store.all('doseLogs');
  for (const h of live(store.all('healthItems'))) {
    if (h.done || (h.kind !== 'consult' && h.kind !== 'investigation' && h.kind !== 'tests')) continue;
    const { date, estimated } = effectiveDate(h, sups, logs, today);
    if (!date || estimated || date < today || date > addDays(today, 60)) continue;
    want.set(`appt|${h.id}|${date}|${h.time ?? ''}`, { key: `appt|${h.id}|${date}|${h.time ?? ''}`, date, title: h.title, time: h.time ?? null, minutes: 60, kind: 'event', description: [h.location, h.doctor].filter(Boolean).join(' · ') || 'Health Journey' });
  }
  return want;
}

export function wellnessPlannerOps(store: Store, today: LocalDate, tz: string): Op[] {
  const want = wellnessWanted(store, today);
  const ops: Op[] = [];
  const have = new Set<string>();
  for (const t of live(store.all('tasks')).filter((x) => x.wellnessKey)) {
    const date = t.wellnessKey!.split('|')[1]?.slice(0, 10) ?? '';
    const k = t.wellnessKey!;
    if (want.has(k)) {
      if (have.has(k)) { ops.push({ type: 'delete', collection: 'tasks', id: t.id }); continue; }
      have.add(k);
      const w = want.get(k)!;
      const f = draftToFields({ kind: w.kind, title: w.title, isPriority: false, fixed: true, date: w.date, startTime: w.time, durationMinutes: w.time ? w.minutes : null, description: w.description }, tz);
      if (t.status !== 'done' && (t.start !== f.start || t.title !== f.title)) ops.push({ type: 'patch', collection: 'tasks', id: t.id, changes: { title: f.title, start: f.start, end: f.end, allDay: f.allDay, allDayDate: f.allDayDate } });
      continue;
    }
    if (k.startsWith('appt|') || date >= today) { if (t.status !== 'done' || k.startsWith('appt|')) ops.push({ type: 'delete', collection: 'tasks', id: t.id }); }
  }
  for (const [key, w] of want) {
    if (have.has(key)) continue;
    const fields = draftToFields({ kind: w.kind, title: w.title, isPriority: false, fixed: true, date: w.date, startTime: w.time, durationMinutes: w.time ? w.minutes : null, description: w.description }, tz);
    const task = { ...store.base('system'), status: w.time ? 'planned' : 'unscheduled', postponeCount: 0, estimatedMinutes: w.minutes, ...fields, wellnessKey: key } as Task;
    ops.push({ type: 'put', collection: 'tasks', record: task });
  }
  return ops;
}

/** Bifări în ambele sensuri (suplimente și mișcare). Rulează după fiecare schimbare relevantă. */
export async function reconcileChecks(store: Store, today: LocalDate) {
  const tasks = live(store.all('tasks'));
  const d = doseData((k) => store.all(k));
  // Suplimente
  for (const t of tasks.filter((x) => x.wellnessKey?.startsWith('dose|'))) {
    const key = t.wellnessKey!.slice(5);
    const [date] = key.split('|');
    const it = dosesOn(d, date).find((x) => x.key === key);
    if (!it) continue;
    const taken = it.log?.status === 'taken';
    const done = t.status === 'done';
    if (done === taken) continue;
    const taskNewer = !it.log || Date.parse(t.updatedAt) > Date.parse(it.log.updatedAt ?? it.log.at);
    if (taskNewer) await toggleTaken(store, it);
    else await store.commit({ actor: 'system', kind: 'wellness.sync', description: `${t.title}: ${taken ? 'bifat' : 'debifat'} din Wellness`, ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { status: taken ? 'done' : 'planned' } }] });
  }
  // Mișcare
  const md = movementData((k) => store.all(k));
  for (const t of tasks.filter((x) => x.workoutKey)) {
    const key = t.workoutKey!;
    const ws = md.workouts.filter((w) => w.status === 'done' && w.planKey === key);
    const done = t.status === 'done';
    if (done && !ws.length) {
      const p = plannedOn(md, key.slice(0, 10)).find((x) => x.key === key);
      if (p) await logActivity(store, { type: p.routine.type, date: p.date, minutes: p.routine.estMinutes ?? 30, intensity: p.routine.intensity ?? defaultIntensity(p.routine.type), planKey: key, name: p.routine.name, fromTask: true });
    } else if (!done && ws.length) {
      if (ws.every((w) => w.fromTask)) await store.commit({ actor: 'system', kind: 'wellness.sync', description: 'Activitate debifată din Planner', ops: ws.map((w) => ({ type: 'delete' as const, collection: 'workouts' as const, id: w.id })) });
      else await store.commit({ actor: 'system', kind: 'wellness.sync', description: `${t.title}: făcut în Wellness`, ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { status: 'done' } }] });
    }
  }
  void today;
}

export async function syncWellnessPlanner(store: Store, today: LocalDate, tz: string) {
  const ops = wellnessPlannerOps(store, today, tz);
  if (ops.length) await store.commit({ actor: 'system', kind: 'wellness.planner', description: 'Wellness în Planner', ops });
  await reconcileChecks(store, today);
  await syncHydrationHabit(store, today);
  await syncRitualHabits(store, ritualSources((k) => store.all(k)), today);
}
