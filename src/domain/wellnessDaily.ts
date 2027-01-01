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
  CheckinKey, Habit, HabitLog, HydrationLog, Intensity, LocalDate, LocalTime, MovementType, PlanEntry, SleepLog, WellnessCheckin, WellnessSettings, Workout, WorkoutRoutine,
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

/** Înregistrările unei zile, cea mai recentă prima. */
export function waterEntries(logs: HydrationLog[], date: LocalDate) {
  return live(logs).filter((l) => l.date === date).sort((a, b) => b.at.localeCompare(a.at) || b.createdAt.localeCompare(a.createdAt));
}

// Operațiile pe apă se fac pe rând: fiecare își calculează totalul după ce s-a salvat cea dinainte.
const waterQueue = new WeakMap<Store, Promise<unknown>>();
function inOrder<R>(store: Store, fn: () => Promise<R>): Promise<R> {
  const next = (waterQueue.get(store) ?? Promise.resolve()).then(fn, fn);
  waterQueue.set(store, next.catch(() => undefined));
  return next;
}

const validMl = (ml: number) => { if (!(ml >= 1) || ml > 3000) throw new Error('Cantitatea e între 1 și 3000 ml.'); return Math.round(ml); };

export function addWater(store: Store, date: LocalDate, ml: number, now = new Date()) {
  return inOrder(store, async () => {
    const rec: HydrationLog = { ...store.base('manual'), date, ml: validMl(ml), at: now.toISOString() };
    const total = waterOn(store.all('hydrationLogs'), date) + rec.ml;
    return store.commit({ actor: 'user', kind: 'water.add', description: `Apă +${rec.ml} ml`, ops: [{ type: 'put', collection: 'hydrationLogs', record: rec }, ...hydrationHabitOps(store, date, total)] });
  });
}

/** Corectează o singură înregistrare; totalul zilei și obiceiul se recalculează în aceeași salvare. */
export function editWater(store: Store, id: string, changes: { ml: number; at?: string }) {
  return inOrder(store, async () => {
    const cur = live(store.all('hydrationLogs')).find((l) => l.id === id);
    if (!cur) throw new Error('Înregistrarea nu mai există.');
    const ml = validMl(changes.ml);
    const total = waterOn(store.all('hydrationLogs'), cur.date) - cur.ml + ml;
    return store.commit({ actor: 'user', kind: 'water.edit', description: `Apă: ${cur.ml} → ${ml} ml`, ops: [{ type: 'patch', collection: 'hydrationLogs', id, changes: { ml, at: changes.at ?? cur.at } }, ...hydrationHabitOps(store, cur.date, total)] });
  });
}

/** Șterge o singură înregistrare. A doua ștergere a aceleiași înregistrări nu mai scade nimic. */
export function deleteWater(store: Store, id: string) {
  return inOrder(store, async () => {
    const cur = live(store.all('hydrationLogs')).find((l) => l.id === id);
    if (!cur) return null;
    const total = Math.max(0, waterOn(store.all('hydrationLogs'), cur.date) - cur.ml);
    return store.commit({ actor: 'user', kind: 'water.undo', description: `Apă −${cur.ml} ml`, ops: [{ type: 'delete', collection: 'hydrationLogs', id, hard: true }, ...hydrationHabitOps(store, cur.date, total)] });
  });
}

/** Scoate ultima înregistrare a zilei. */
export async function undoWater(store: Store, date: LocalDate) {
  const last = waterEntries(store.all('hydrationLogs'), date)[0];
  return last ? deleteWater(store, last.id) : null;
}

/** „Anulează” de după o înregistrare. O adăugare se scoate după ID, chiar dacă între timp s-a mai notat apă. */
export function undoWaterAction(store: Store, actionId: string) {
  const entry = store.history(200).find((x) => x.id === actionId);
  const added = entry?.kind === 'water.add' ? entry.changes.find((c) => c.collection === 'hydrationLogs')?.id : undefined;
  return added ? deleteWater(store, added) : inOrder(store, () => store.undo(actionId));
}

let lastTap = { at: 0, key: '' };
/** Aceeași cantitate apăsată de două ori în mai puțin de jumătate de secundă = o atingere dublă, nu două pahare. */
export function isDoubleTap(date: LocalDate, ml: number, now = Date.now()) {
  const key = `${date}:${ml}`;
  const dup = lastTap.key === key && now - lastTap.at < 500;
  if (!dup) lastTap = { at: now, key };
  return dup;
}

/* ---------- Obiceiul „Hidratare” legat de tracker ---------- */

/** Obiceiul de hidratare: cel legat explicit sau, o dată, cel numit „Hidratare / Apă / Water”. */
export function isHydrationHabit(h: Habit) {
  if (h.deletedAt || h.archived) return false;
  if (h.linkedTo === 'hydration') return true;
  return h.linkedTo == null && /hidrat|\bap[aă]\b|water/i.test(h.title) && h.type !== 'limit' && h.type !== 'quit' && h.type !== 'routine';
}

/**
 * Oglindește apa zilei în obiceiul de hidratare (aceeași commit): la cantitate, valoarea = ml, ținta =
 * obiectivul zilei; la bifă, se bifează când obiectivul e atins. Trackerul de apă e singura sursă.
 */
export function hydrationHabitOps(store: Store, date: LocalDate, total: number): Op[] {
  const st = live(store.all('wellnessSettings'))[0];
  const goal = hydrationGoal(st, date);
  const ops: Op[] = [];
  for (const h of store.all('habits').filter(isHydrationHabit)) {
    const quantity = h.type === 'quantity' || h.type === 'duration';
    const changes: Partial<Habit> = {};
    if (h.linkedTo !== 'hydration') changes.linkedTo = 'hydration';
    if (quantity && (h.target !== goal || h.unit !== 'ml')) { changes.target = goal; changes.unit = 'ml'; }
    if (Object.keys(changes).length) ops.push({ type: 'patch', collection: 'habits', id: h.id, changes });
    const log = live(store.all('habitLogs')).find((l) => l.habitId === h.id && l.date === date);
    const value = quantity ? total : total >= goal ? 1 : 0;
    const status: HabitLog['status'] = quantity ? (total >= goal ? 'done' : total > 0 ? 'partial' : 'missed') : 'done';
    if (!quantity && value === 0) {
      // bifa pusă de tracker se scoate dacă apa scade sub obiectiv; o bifă pusă de mână rămâne
      if (log && log.sources?.includes('hydration')) ops.push({ type: 'delete', collection: 'habitLogs', id: log.id });
      continue;
    }
    if (quantity && total === 0) { if (log) ops.push({ type: 'delete', collection: 'habitLogs', id: log.id }); continue; }
    if (log) { if (log.value !== value || log.status !== status) ops.push({ type: 'patch', collection: 'habitLogs', id: log.id, changes: { value, status, sources: [...new Set([...(log.sources ?? []), 'hydration'])] } }); }
    else ops.push({ type: 'put', collection: 'habitLogs', record: { ...store.base('system'), habitId: h.id, date, value, status, sources: ['hydration'] } as HabitLog });
  }
  return ops;
}

/** Aliniază obiceiul cu trackerul (la pornire / după schimbarea obiectivului). */
export async function syncHydrationHabit(store: Store, date: LocalDate) {
  if (!store.all('habits').some(isHydrationHabit)) return;
  const ops = hydrationHabitOps(store, date, waterOn(store.all('hydrationLogs'), date));
  if (ops.length) await store.commit({ actor: 'system', kind: 'water.habit', description: 'Hidratare: obiceiul aliniat cu trackerul', ops });
}

/** Din obicei: +250 ml sau o valoare exactă se înregistrează în tracker (nu separat). */
export function setWaterTotal(store: Store, date: LocalDate, wanted: number) {
  return inOrder(store, async () => {
    const target = Math.max(0, Math.round(wanted));
    const logs = waterEntries(store.all('hydrationLogs'), date);
    let total = logs.reduce((s, l) => s + l.ml, 0);
    const ops: Op[] = [];
    for (const l of logs) { if (total <= target) break; ops.push({ type: 'delete', collection: 'hydrationLogs', id: l.id, hard: true }); total -= l.ml; }
    if (target > total) ops.push({ type: 'put', collection: 'hydrationLogs', record: { ...store.base('manual'), date, ml: target - total, at: new Date().toISOString() } as HydrationLog });
    if (!ops.length) return;
    await store.commit({ actor: 'user', kind: 'water.set', description: `Apă: ${target} ml`, ops: [...ops, ...hydrationHabitOps(store, date, target)] });
  });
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
