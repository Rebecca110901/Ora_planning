/**
 * Movement · provocări. Progresul se calculează de fiecare dată din activități unice (nu se adună la un contor),
 * deci nimic nu se numără de două ori. Fără penalizări: zilele libere și pauzele prelungesc perioada, nu o strică.
 */
import type { Store } from '@/data/store';
import { addDays, toLocalDate, weekday } from './time';
import type { ChallengeMetric, LocalDate, MovementChallenge, MovementSettings, Workout } from './types';

export const METRIC_LABEL: Record<ChallengeMetric, string> = {
  strength_sessions: 'Antrenamente', walking_minutes: 'Minute de mers', cardio_minutes: 'Minute de cardio', machines_learned: 'Aparate învățate', check_ins: 'Bifare proprie',
};

export type ChallengeDraft = Pick<MovementChallenge, 'title' | 'metric' | 'target' | 'dailyMinutes' | 'cadence' | 'perWeek' | 'startDate' | 'durationDays' | 'restWeekdays'> & { templateId?: string | null };

/** Modele; rămân inactive până le confirmi. */
export const CHALLENGE_TEMPLATES: { id: string; title: string; note: string; draft: Omit<ChallengeDraft, 'startDate'> }[] = [
  { id: '12-workouts-4-weeks', title: '12 Workouts in 4 Weeks', note: '12 antrenamente în 28 de zile', draft: { title: '12 Workouts in 4 Weeks', metric: 'strength_sessions', target: 12, dailyMinutes: null, cadence: null, perWeek: null, durationDays: 28, restWeekdays: [] } },
  { id: 'walking-30-days', title: '30 Days of Walking', note: 'Minutele pe zi le alegi tu', draft: { title: '30 Days of Walking', metric: 'walking_minutes', target: 30, dailyMinutes: 20, cadence: null, perWeek: null, durationDays: 30, restWeekdays: [] } },
  { id: 'gym-confidence', title: 'Learn My Gym Machines', note: '6 aparate folosite cu încredere', draft: { title: 'Learn My Gym Machines', metric: 'machines_learned', target: 6, dailyMinutes: null, cadence: null, perWeek: null, durationDays: 42, restWeekdays: [] } },
];

const perDay = (m: ChallengeMetric) => m === 'walking_minutes' || m === 'cardio_minutes';

export function validateChallenge(c: ChallengeDraft): string | null {
  const whole = (x: unknown, a: number, b: number) => Number.isInteger(x) && (x as number) >= a && (x as number) <= b;
  if (!c.title.trim()) return 'Dă un nume provocării.';
  if (!whole(c.durationDays, 1, 366)) return 'Durata e între 1 și 366 de zile.';
  if (!whole(c.target, 1, 1000)) return 'Ținta e un număr întreg, cel puțin 1.';
  if (perDay(c.metric) && !whole(c.dailyMinutes, 1, 600)) return 'Alege câte minute pe zi.';
  if (c.cadence === 'weekly' && !whole(c.perWeek, 1, 7)) return 'Alege de câte ori pe săptămână.';
  if (c.restWeekdays.length > 6) return 'Lasă cel puțin o zi activă.';
  return null;
}

/* ---------- Minutele, din surse unice ---------- */

const CARDIO_TYPES = ['walking', 'running', 'cycling', 'cardio'];
/**
 * Minutele de mers (sau cardio) ale unei zile. Un antrenament contribuie doar cu minutele bifate la bandă/bicicletă,
 * o activitate notată separat cu durata ei; fiecare înregistrare contează o singură dată, după id.
 */
export function minutesOn(workouts: Workout[], date: LocalDate, metric: 'walking_minutes' | 'cardio_minutes'): number {
  const seen = new Map<string, number>();
  for (const w of workouts) {
    if (w.deletedAt || w.date !== date) continue;
    if (w.exercises.length) {
      for (const e of w.exercises) if (!e.skipped && e.loadMode === 'cardio_time' && (metric === 'cardio_minutes' || e.exerciseId === 'treadmill')) for (const s of e.sets) if (s.done && s.minutes) seen.set(`${w.id}/${s.id}`, s.minutes);
    } else if (w.status === 'done' && w.minutes && (metric === 'walking_minutes' ? w.type === 'walking' : CARDIO_TYPES.includes(w.type))) seen.set(w.id, w.minutes);
  }
  return [...seen.values()].reduce((a, b) => a + b, 0);
}

/* ---------- Progres ---------- */

export type DayMark = 'done' | 'some' | 'rest' | 'paused' | 'none' | 'future';
export interface ChallengeProgress { value: number; target: number; fraction: number; end: LocalDate; days: { date: LocalDate; mark: DayMark; minutes?: number }[]; state: 'upcoming' | 'active' | 'paused' | 'complete' | 'finished' | 'ended'; unit: string; today: string | null }

const inPause = (c: MovementChallenge, d: LocalDate) => c.pauses.some((p) => d >= p.from && (!p.to || d < p.to));

export function challengeProgress(c: MovementChallenge, workouts: Workout[], mset: MovementSettings | null, today: LocalDate, tz = 'Europe/Bucharest'): ChallengeProgress {
  const stop = c.status === 'ended' && c.endedOn ? c.endedOn : null;
  // zilele de pauză se adaugă la final
  const dates: LocalDate[] = [];
  for (let d = c.startDate, n = 0; n < c.durationDays && dates.length < 800; d = addDays(d, 1)) { dates.push(d); if (!(inPause(c, d) && d <= today)) n++; }
  const end = dates.at(-1) ?? c.startDate;
  const counts = (d: LocalDate) => d >= c.startDate && d <= end && d <= today && (!stop || d <= stop);
  const strength = new Map<LocalDate, number>();
  if (c.metric === 'strength_sessions') for (const w of workouts) if (!w.deletedAt && w.status === 'done' && w.type === 'strength' && !w.partial && counts(w.date)) strength.set(w.date, (strength.get(w.date) ?? 0) + 1);
  const learned = new Map<LocalDate, number>();
  if (c.metric === 'machines_learned') for (const v of Object.values(mset?.confidence ?? {})) { const d = toLocalDate(v.at, tz); if (v.level === 'confident' && counts(d)) learned.set(d, (learned.get(d) ?? 0) + 1); }
  const checks = new Set(c.checkIns);
  const days = dates.map((date) => {
    let hit: DayMark = 'none', minutes: number | undefined;
    if (perDay(c.metric)) { minutes = counts(date) ? minutesOn(workouts, date, c.metric as 'walking_minutes') : 0; hit = minutes >= (c.dailyMinutes ?? 1) ? 'done' : minutes > 0 ? 'some' : 'none'; }
    else if (c.metric === 'strength_sessions') hit = strength.has(date) ? 'done' : 'none';
    else if (c.metric === 'machines_learned') hit = learned.has(date) ? 'done' : 'none';
    else if (counts(date) && checks.has(date)) hit = 'done';
    const mark: DayMark = hit === 'done' || hit === 'some' ? hit : date > today ? 'future' : inPause(c, date) ? 'paused' : c.restWeekdays.includes(weekday(date)) ? 'rest' : 'none';
    return { date, mark, ...(minutes !== undefined ? { minutes } : {}) };
  });
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  let value = days.filter((d) => d.mark === 'done').length, unit = 'zile';
  if (c.metric === 'strength_sessions') { value = sum(strength); unit = 'antrenamente'; }
  else if (c.metric === 'machines_learned') { value = sum(learned); unit = 'aparate'; }
  else if (c.metric === 'check_ins' && c.cadence === 'weekly') {
    unit = 'săptămâni'; value = 0;
    for (let i = 0; i < days.length; i += 7) if (days.slice(i, i + 7).filter((d) => d.mark === 'done').length >= (c.perWeek ?? 1)) value++;
  }
  const minToday = perDay(c.metric) && counts(today) ? minutesOn(workouts, today, c.metric as 'walking_minutes') : null;
  const state = c.status === 'ended' ? 'ended' : value >= c.target ? 'complete' : today < c.startDate ? 'upcoming' : inPause(c, today) ? 'paused' : today > end ? 'finished' : 'active';
  return { value, target: c.target, fraction: Math.min(1, value / Math.max(1, c.target)), end, days, state, unit, today: minToday != null ? `azi ${minToday}/${c.dailyMinutes} min` : null };
}

/* ---------- Acțiuni ---------- */

export async function saveChallenge(store: Store, d: ChallengeDraft, id?: string) {
  const err = validateChallenge(d);
  if (err) throw new Error(err);
  const clean = { ...d, title: d.title.trim(), dailyMinutes: perDay(d.metric) ? d.dailyMinutes : null, cadence: d.metric === 'check_ins' ? (d.cadence ?? 'daily') : null, perWeek: d.metric === 'check_ins' && d.cadence === 'weekly' ? d.perWeek : null };
  if (id) { await store.commit({ actor: 'user', kind: 'movement.challenge', description: `Provocare modificată: ${clean.title}`, ops: [{ type: 'patch', collection: 'movementChallenges', id, changes: clean }] }); return id; }
  const rec: MovementChallenge = { ...store.base('manual'), ...clean, pauses: [], status: 'active', endedOn: null, checkIns: [] };
  await store.commit({ actor: 'user', kind: 'movement.challenge', description: `Provocare nouă: ${clean.title}`, ops: [{ type: 'put', collection: 'movementChallenges', record: rec }] });
  return rec.id;
}
const patch = (store: Store, c: MovementChallenge, changes: Partial<MovementChallenge>, description: string) => store.commit({ actor: 'user', kind: 'movement.challenge', description, ops: [{ type: 'patch', collection: 'movementChallenges', id: c.id, changes }] });
export function setPaused(store: Store, c: MovementChallenge, paused: boolean, today: LocalDate) {
  const open = c.pauses.find((p) => !p.to);
  if (paused === !!open) return Promise.resolve(null);
  const pauses = paused ? [...c.pauses, { from: today, to: null }] : c.pauses.map((p) => (p === open ? { ...p, to: today } : p)).filter((p) => p.to !== p.from);
  return patch(store, c, { pauses }, `${c.title}: ${paused ? 'pe pauză' : 'reluată'}`);
}
export const endChallenge = (store: Store, c: MovementChallenge, today: LocalDate) => patch(store, c, { status: 'ended', endedOn: today }, `${c.title}: încheiată`);
export const reopenChallenge = (store: Store, c: MovementChallenge) => patch(store, c, { status: 'active', endedOn: null }, `${c.title}: redeschisă`);
export const toggleCheckIn = (store: Store, c: MovementChallenge, date: LocalDate) => patch(store, c, { checkIns: c.checkIns.includes(date) ? c.checkIns.filter((d) => d !== date) : [...c.checkIns, date].sort() }, `${c.title}: ${date}`);
export const deleteChallenge = (store: Store, c: MovementChallenge) => store.commit({ actor: 'user', kind: 'movement.challenge', description: `Provocare ștearsă: ${c.title}`, ops: [{ type: 'delete', collection: 'movementChallenges', id: c.id }] });
