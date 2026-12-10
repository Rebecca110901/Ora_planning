/**
 * Wellness · hidratare, somn, check-in săptămânal și mișcare pe obiective (30 min/zi ușor-mediu,
 * 120 min/săptămână mediu-intens, fără dublarea minutelor).
 * Fără presiune: obiectivele sunt orientative, nimic nu „se pierde”.
 */
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { ensureWellnessSettings, saveWellnessSettings } from './movement';
import { addDays, weekday } from './time';
import type {
  CheckinKey, HydrationLog, Intensity, LocalDate, LocalTime, MovementType, PlanEntry, SleepLog, WellnessCheckin, WellnessSettings, Workout, WorkoutRoutine,
} from './types';

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);
const mins = (t: LocalTime) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const weekStartOf = (d: LocalDate, ws: 0 | 1 = 1) => addDays(d, -((weekday(d) - ws + 7) % 7));

/* ---------- Hidratare ---------- */

export const HYDRATION_DEFAULT = { goalMl: 2000, glassMl: 250, ramp: [] as { from: LocalDate; ml: number }[], reminders: [] as LocalTime[] };

/** Obiectivul progresiv: 1000 → 1250 → 1500 → 2000 ml, câte o săptămână (editabil). */
export function rampFrom(start: LocalDate) {
  return [{ from: start, ml: 1000 }, { from: addDays(start, 7), ml: 1250 }, { from: addDays(start, 14), ml: 1500 }, { from: addDays(start, 21), ml: 2000 }];
}

export function hydrationSettings(st: WellnessSettings | null | undefined) {
  return { ...HYDRATION_DEFAULT, ...(st?.hydration ?? {}) };
}

export function hydrationGoal(st: WellnessSettings | null | undefined, date: LocalDate) {
  const h = hydrationSettings(st);
  const step = [...h.ramp].sort((a, b) => a.from.localeCompare(b.from)).filter((r) => r.from <= date).pop();
  return step ? step.ml : h.goalMl;
}

export function waterOn(logs: HydrationLog[], date: LocalDate) {
  return live(logs).filter((l) => l.date === date).reduce((s, l) => s + l.ml, 0);
}

export async function addWater(store: Store, date: LocalDate, ml: number, now = new Date()) {
  if (!(ml > 0) || ml > 3000) throw new Error('Cantitatea e între 1 și 3000 ml.');
  const rec: HydrationLog = { ...store.base('manual'), date, ml: Math.round(ml), at: now.toISOString() };
  await store.commit({ actor: 'user', kind: 'water.add', description: `Apă +${rec.ml} ml`, ops: [{ type: 'put', collection: 'hydrationLogs', record: rec }] });
}

/** Scoate ultima înregistrare a zilei (paharul atins din greșeală). */
export async function undoWater(store: Store, date: LocalDate) {
  const last = live(store.all('hydrationLogs')).filter((l) => l.date === date).sort((a, b) => b.at.localeCompare(a.at))[0];
  if (!last) return;
  await store.commit({ actor: 'user', kind: 'water.undo', description: `Apă −${last.ml} ml`, ops: [{ type: 'delete', collection: 'hydrationLogs', id: last.id, hard: true }] });
}

/** Paharul i (0-based) e plin? — umplere vizuală din cantitatea totală. */
export function glassesFilled(total: number, glassMl: number) {
  return Math.floor(total / glassMl);
}

export function waterStats(logs: HydrationLog[], from: LocalDate, to: LocalDate, today: LocalDate) {
  let sum = 0, days = 0;
  // media pornește din prima zi în care ai notat apă (zilele dinainte nu trag media în jos)
  const first = live(logs).map((l) => l.date).sort()[0];
  if (!first) return { avg: 0, days: 0, total: 0 };
  for (let d = from < first ? first : from; d <= to && d <= today; d = addDays(d, 1)) { sum += waterOn(logs, d); days++; }
  return { avg: days ? Math.round(sum / days) : 0, days, total: sum };
}

export const WATER_MESSAGES = ['Fiecare pahar contează.', 'Un pahar acum, încă unul mai târziu.', 'Corpul tău îți mulțumește.', 'Încet și constant.', 'Bine lucrat — ține-o tot așa.'];
export function waterMessage(total: number, goal: number, date: LocalDate) {
  if (total >= goal) return 'Obiectivul de azi e atins. Bravo.';
  if (total === 0) return 'Începe cu un pahar. Atât.';
  const i = (Number(date.slice(8)) + Math.floor(total / 250)) % WATER_MESSAGES.length;
  return WATER_MESSAGES[i];
}

export function hydrationReminderItems(st: WellnessSettings | null, logs: HydrationLog[], dates: LocalDate[]) {
  const h = hydrationSettings(st);
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string }[] = [];
  for (const date of dates) for (const t of h.reminders.slice(0, 2)) {
    const goal = hydrationGoal(st, date);
    if (waterOn(logs, date) >= goal) continue;
    out.push({ key: `water:${date}:${t}`, date, time: t, title: 'A glass of water?', body: `Obiectivul de azi: ${goal} ml.`, url: '/wellness?tab=today' });
  }
  return out;
}

/* ---------- Mișcare: obiective fără dublare ---------- */

export const MOVE_GOALS = { dailyMin: 30, weeklyIntenseMin: 120 };

export function defaultIntensity(type: MovementType): Intensity {
  if (type === 'strength' || type === 'running' || type === 'cardio') return 'vigorous';
  if (type === 'cycling') return 'moderate';
  return 'light';
}

export const INTENSITY_LABEL: Record<Intensity, string> = { light: 'ușoară', moderate: 'medie', vigorous: 'intensă' };

export function workoutMinutes(w: Workout) {
  if (w.minutes != null) return w.minutes;
  if (w.startedAt && w.endedAt) return Math.max(0, Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt) - (w.pausedMs ?? 0)) / 60000));
  return 0;
}

/**
 * Împarte minutele unei zile: activitatea ușoară/medie umple întâi obiectivul zilnic (30 min);
 * ce e mediu peste el și tot ce e intens merge la obiectivul săptămânal. Un minut contează o singură dată.
 */
export function splitDay(workouts: Workout[], date: LocalDate, dailyMin = MOVE_GOALS.dailyMin) {
  const done = workouts.filter((w) => !w.deletedAt && w.status === 'done' && w.date === date);
  const by = (i: Intensity) => done.filter((w) => (w.intensity ?? defaultIntensity(w.type)) === i).reduce((s, w) => s + workoutMinutes(w), 0);
  const light = by('light'), moderate = by('moderate'), vigorous = by('vigorous');
  const daily = Math.min(dailyMin, light + moderate);
  const usedModerate = Math.max(0, daily - light);
  return { total: light + moderate + vigorous, daily, intense: (moderate - usedModerate) + vigorous, light, moderate, vigorous };
}

export function moveWeek(workouts: Workout[], weekStart: LocalDate, goals = MOVE_GOALS) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((date) => ({ date, ...splitDay(workouts, date, goals.dailyMin) }));
  return { days, intense: days.reduce((s, d) => s + d.intense, 0), activeDays: days.filter((d) => d.daily >= goals.dailyMin).length, total: days.reduce((s, d) => s + d.total, 0) };
}

/** Planul din consult: decembrie „Building the habit”, din ianuarie „Strength & Energy” (editabil). */
export async function setupMovementPlan(store: Store, today: LocalDate) {
  const st = await ensureWellnessSettings(store);
  const routines = live(store.all('workoutRoutines'));
  const ops: Op[] = [];
  const ensure = (name: string, type: MovementType, est: number, intensity: Intensity) => {
    const ex = routines.find((r) => r.name.toLowerCase() === name.toLowerCase() && !r.archived);
    if (ex) return ex.id;
    const r: WorkoutRoutine = { ...store.base('manual'), name, type, estMinutes: est, intensity, exercises: [], notes: null };
    ops.push({ type: 'put', collection: 'workoutRoutines', record: r });
    return r.id;
  };
  const walk = ensure('Plimbare', 'walking', 30, 'light');
  const outdoor = ensure('Activitate în aer liber', 'walking', 45, 'moderate');
  const recovery = ensure('Recuperare activă', 'stretching', 20, 'light');
  const gym = ensure('Sală', 'strength', 45, 'vigorous');
  const e = (wd: number, routineId: string, time: LocalTime | null, show = true): PlanEntry => ({ id: newId(), weekday: wd, routineId, time, showInPlanner: show && !!time });
  const december = [1, 2, 3, 4, 5].map((wd) => e(wd, walk, '18:15')).concat([e(6, outdoor, null), e(0, recovery, null)]);
  const january = [
    e(1, gym, '18:15'), e(1, walk, null, false), e(2, walk, '18:15'), e(3, gym, '18:15'), e(3, walk, null, false),
    e(4, walk, '18:15'), e(5, gym, '18:15'), e(5, walk, null, false), e(6, outdoor, null), e(0, recovery, null),
  ];
  const janStart = today < '2027-01-01' ? '2027-01-01' : today;
  const phases = [
    { id: newId(), from: today < '2027-01-01' ? today : '2026-12-01', label: 'Building the habit', plan: december },
    { id: newId(), from: janStart, label: 'Strength & Energy', plan: january },
  ];
  ops.push({ type: 'patch', collection: 'wellnessSettings', id: st.id, changes: { planPhases: phases, plan: today < '2027-01-01' ? december : january, moveGoals: MOVE_GOALS } });
  await store.commit({ actor: 'user', kind: 'movement.setup', description: 'Planul de mișcare din consult', ops });
}

/** Planul activ la o dată: ultima etapă începută, altfel planul săptămânal obișnuit. */
export function planFor(st: WellnessSettings | null | undefined, date: LocalDate): PlanEntry[] {
  const ph = [...(st?.planPhases ?? [])].sort((a, b) => a.from.localeCompare(b.from)).filter((p) => p.from <= date).pop();
  return ph ? ph.plan : st?.plan ?? [];
}
export function phaseFor(st: WellnessSettings | null | undefined, date: LocalDate) {
  return [...(st?.planPhases ?? [])].sort((a, b) => a.from.localeCompare(b.from)).filter((p) => p.from <= date).pop() ?? null;
}

/* ---------- Somn ---------- */

export const SLEEP_DEFAULT = { targetHours: 8, bedtime: '22:30', wake: '06:45', windDown: null as LocalTime | null };
export const sleepSettings = (st: WellnessSettings | null | undefined) => ({ ...SLEEP_DEFAULT, ...(st?.sleep ?? {}) });

/** Durata între culcare și trezire (peste miezul nopții), în minute. */
export function sleepMinutes(bed: LocalTime, wake: LocalTime) {
  let d = mins(wake) - mins(bed);
  if (d <= 0) d += 24 * 60;
  return d;
}

/** O singură notificare discretă pentru începutul rutinei de seară, dacă e activată. */
export function windDownItems(st: WellnessSettings | null, dates: LocalDate[]) {
  const w = st?.sleep?.windDown;
  if (!w) return [];
  return dates.map((date) => ({ key: `winddown:${date}`, date, time: w, title: 'Time to slow down.', body: 'Skincare, o carte, ecranele deoparte.', url: '/' }));
}

export const fmtHours = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`;

export async function saveSleep(store: Store, d: { date: LocalDate; bed: LocalTime; wake: LocalTime; quality?: number | null; screensOff?: boolean | null }) {
  if (!/^\d{2}:\d{2}$/.test(d.bed) || !/^\d{2}:\d{2}$/.test(d.wake)) throw new Error('Ora nu e validă.');
  if (d.quality != null && (d.quality < 1 || d.quality > 5)) throw new Error('Calitatea e între 1 și 5.');
  const cur = live(store.all('sleepLogs')).find((x) => x.date === d.date);
  if (cur) return store.commit({ actor: 'user', kind: 'sleep.log', description: `Somn ${d.date}`, ops: [{ type: 'patch', collection: 'sleepLogs', id: cur.id, changes: d }] });
  const rec: SleepLog = { ...store.base('manual'), ...d };
  return store.commit({ actor: 'user', kind: 'sleep.log', description: `Somn ${d.date}`, ops: [{ type: 'put', collection: 'sleepLogs', record: rec }] });
}

export function sleepStats(logs: SleepLog[], from: LocalDate, to: LocalDate) {
  const xs = live(logs).filter((l) => l.date >= from && l.date <= to);
  const durs = xs.map((l) => sleepMinutes(l.bed, l.wake));
  const q = xs.map((l) => l.quality).filter((x): x is number => x != null);
  return { nights: xs.length, avgMin: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null, avgQuality: q.length ? q.reduce((a, b) => a + b, 0) / q.length : null, atLeast7: durs.filter((x) => x >= 420).length };
}

/* ---------- Check-in săptămânal ---------- */

export const CHECKIN: { key: CheckinKey; label: string; low: string; high: string }[] = [
  { key: 'energy', label: 'Energie', low: 'scăzută', high: 'multă' },
  { key: 'sleep', label: 'Somn', low: 'agitat', high: 'odihnitor' },
  { key: 'focus', label: 'Concentrare', low: 'greu', high: 'ușor' },
  { key: 'mood', label: 'Stare de spirit', low: 'jos', high: 'bună' },
  { key: 'stress', label: 'Stres', low: 'puțin', high: 'mult' },
  { key: 'effort', label: 'Toleranța la efort', low: 'scăzută', high: 'bună' },
  { key: 'digestion', label: 'Disconfort digestiv', low: 'deloc', high: 'mult' },
  { key: 'bloating', label: 'Balonare', low: 'deloc', high: 'mult' },
  { key: 'transit', label: 'Tranzit regulat', low: 'neregulat', high: 'regulat' },
];

/** Duminica săptămânii (check-in-ul apare duminică seara). */
export const checkinDate = (date: LocalDate) => addDays(date, (7 - weekday(date)) % 7);

export async function saveCheckin(store: Store, date: LocalDate, scores: WellnessCheckin['scores'], note: string | null) {
  for (const v of Object.values(scores)) if (v != null && (v < 1 || v > 5)) throw new Error('Scorurile sunt între 1 și 5.');
  const cur = live(store.all('wellnessCheckins')).find((c) => c.date === date);
  const changes = { scores, note: note?.trim() || null };
  if (cur) return store.commit({ actor: 'user', kind: 'checkin', description: `Check-in ${date}`, ops: [{ type: 'patch', collection: 'wellnessCheckins', id: cur.id, changes }] });
  return store.commit({ actor: 'user', kind: 'checkin', description: `Check-in ${date}`, ops: [{ type: 'put', collection: 'wellnessCheckins', record: { ...store.base('manual'), date, ...changes } as WellnessCheckin }] });
}

export function checkinSeries(list: WellnessCheckin[], key: CheckinKey, from: LocalDate, to: LocalDate) {
  return live(list).filter((c) => c.date >= from && c.date <= to && c.scores[key] != null).sort((a, b) => a.date.localeCompare(b.date)).map((c) => ({ date: c.date, v: c.scores[key]! }));
}

export { saveWellnessSettings };
