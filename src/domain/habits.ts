/**
 * Obiceiuri și rutine (spec cap. 10).
 * Reguli de bază:
 *  - lipsa unei înregistrări NU e presupusă nici eșec, nici succes („neînregistrat”);
 *  - zilele neprogramate și pauzele nu intră în numitor și nu rup seria;
 *  - un obicei „de N ori pe săptămână” se judecă pe săptămână, nu zilnic;
 *  - la limitare/renunțare, succesul trebuie confirmat;
 *  - finalizarea unei rutine actualizează obiceiurile legate o singură dată (fără dublare).
 */
import { habitIllustration } from './habitArt';
import { newId } from '@/data/ids';
import { ritualOf } from './dailyRituals';
import { logActivity } from './movement';
import { addWater, isHydrationHabit, setWaterTotal, waterOn } from './wellnessDaily';
import type { Actor, Op, Store } from '@/data/store';
import { storeCalendar } from './dayType';
import { materializeOps, occurrenceTask, recursOn } from './recurrence';
import { addDays, weekday } from './time';
import type { Habit, HabitLog, HabitType, ID, LocalDate, LocalTime, Routine, RoutineLog } from './types';

export const HABIT_TYPE_LABEL: Record<HabitType, string> = {
  check: 'Bifare simplă',
  quantity: 'Cantitate',
  duration: 'Durată',
  frequency: 'De N ori pe săptămână',
  limit: 'Limitare (maxim)',
  quit: 'Renunțare',
  routine: 'Rutină',
};

export const HABIT_TYPE_HINT: Record<HabitType, string> = {
  check: 'Îl bifezi când l-ai făcut. Ex. skincare.',
  quantity: 'Aduni până la o țintă. Ex. 2000 ml apă, 20 pagini.',
  duration: 'Minute până la o țintă. Ex. 30 min lectură.',
  frequency: 'Contează săptămâna, nu fiecare zi. Ex. sală de 3 ori.',
  limit: 'Rămâi sub un maxim. Ex. cel mult 2 cafele.',
  quit: 'Confirmi zilele fără. Ex. fără zahăr.',
  routine: 'Reușit când finalizezi rutina legată.',
};

export type DayState = 'done' | 'partial' | 'missed' | 'unlogged' | 'pending' | 'paused' | 'not_scheduled' | 'future' | 'before_start';

export const DAY_STATE_LABEL: Record<DayState, string> = {
  done: 'realizat', partial: 'parțial', missed: 'nerealizat', unlogged: 'neînregistrat', pending: 'azi, în curs',
  paused: 'pauză', not_scheduled: 'neprogramat', future: 'viitor', before_start: 'înainte de început',
};

/* ---------- Programare ---------- */

export function habitStart(h: Habit): LocalDate {
  return h.startDate ?? h.createdAt.slice(0, 10);
}

export function isPaused(h: Habit, date: LocalDate) {
  return h.pauses.some((p) => date >= p.from && date <= p.to);
}

/** Obiceiul e „datorat” în ziua respectivă? (cele săptămânale sunt flexibile: orice zi contează) */
export function isScheduled(h: Habit, date: LocalDate) {
  if (h.frequency.kind === 'weekdays') return h.frequency.days.includes(weekday(date));
  return true;
}

export function logFor(logs: HabitLog[], habitId: ID, date: LocalDate) {
  return logs.find((l) => l.habitId === habitId && l.date === date && !l.deletedAt);
}

/** Starea unei zile pentru un obicei. */
export function dayState(h: Habit, date: LocalDate, logs: HabitLog[], today: LocalDate): DayState {
  if (date < habitStart(h)) return 'before_start';
  if (date > today) return 'future';
  if (isPaused(h, date)) return 'paused';
  const log = logFor(logs, h.id, date);
  if (h.type === 'frequency') {
    if (log && log.value > 0) return 'done';
    if (log?.status === 'missed') return 'missed';
    return date === today ? 'pending' : 'not_scheduled'; // o zi fără sală nu e eșec
  }
  if (!isScheduled(h, date)) return log && log.value > 0 ? 'done' : 'not_scheduled';
  if (!log) return date === today ? 'pending' : h.type === 'check' && h.uncheckedFrom && date >= h.uncheckedFrom ? 'missed' : 'unlogged';
  if (log.status === 'missed') return 'missed';
  switch (h.type) {
    case 'quantity':
    case 'duration':
      if (h.target && log.value >= h.target) return 'done';
      return log.value > 0 ? (date === today ? 'pending' : 'partial') : date === today ? 'pending' : 'missed';
    case 'limit':
      if (h.target != null && log.value > h.target) return 'missed';
      return log.status === 'success_confirmed' || date < today ? 'done' : 'pending';
    case 'quit':
      return log.status === 'success_confirmed' ? 'done' : log.value > 0 ? 'missed' : date === today ? 'pending' : 'unlogged';
    default:
      return log.value > 0 ? 'done' : 'missed';
  }
}

/* ---------- Statistici ---------- */

function weekStart(date: LocalDate, weekStartsOn: 0 | 1) {
  const wd = weekday(date);
  return addDays(date, -((wd - weekStartsOn + 7) % 7));
}

export interface HabitStats {
  /** consecvența, 0–1; null = nu există încă date */
  consistency: number | null;
  streak: number;
  streakUnit: 'zile' | 'săptămâni';
  best: number;
  total: number;
  totalLabel: string;
  counted: number;
  unlogged: number;
  paused: number;
  explanation: string;
}

/**
 * Consecvența = zile reușite ÷ zile cu rezultat cunoscut (realizat, parțial, nerealizat).
 * Zilele neînregistrate, pauzele și zilele neprogramate nu intră în numitor — sunt raportate separat.
 * Pentru „de N ori pe săptămână”: săptămâni încheiate cu ținta atinsă ÷ săptămâni încheiate (fără pauză completă).
 */
export function habitStats(h: Habit, logs: HabitLog[], today: LocalDate, weekStartsOn: 0 | 1 = 1, days = 90): HabitStats {
  const from = [habitStart(h), addDays(today, -(days - 1))].sort().reverse()[0];
  const own = logs.filter((l) => l.habitId === h.id && !l.deletedAt);
  const total = own.reduce((s, l) => s + (h.type === 'quantity' || h.type === 'duration' ? l.value : l.value > 0 && l.status !== 'missed' ? 1 : 0), 0);
  const totalLabel = h.type === 'quantity' || h.type === 'duration' ? `${fmt(total)} ${h.unit ?? (h.type === 'duration' ? 'min' : '')}`.trim() : `${total} ${total === 1 ? 'dată' : 'ori'}`;

  if (h.frequency.kind === 'per_week') {
    const times = h.frequency.times;
    const curWeek = weekStart(today, weekStartsOn);
    let ok = 0, counted = 0, paused = 0, streak = 0, best = 0, run = 0;
    const weeks: { ok: boolean; skip: boolean }[] = [];
    for (let w = weekStart(from, weekStartsOn); w < curWeek; w = addDays(w, 7)) {
      const ds = Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((d) => d >= habitStart(h));
      const allPaused = ds.every((d) => isPaused(h, d));
      const n = ds.filter((d) => (logFor(own, h.id, d)?.value ?? 0) > 0).length;
      if (allPaused) { paused++; weeks.push({ ok: false, skip: true }); continue; }
      counted++;
      if (n >= times) ok++;
      weeks.push({ ok: n >= times, skip: false });
    }
    for (const w of weeks) { if (w.skip) continue; run = w.ok ? run + 1 : 0; best = Math.max(best, run); }
    for (let i = weeks.length - 1; i >= 0; i--) { if (weeks[i].skip) continue; if (!weeks[i].ok) break; streak++; }
    const thisWeek = Array.from({ length: 7 }, (_, i) => addDays(curWeek, i)).filter((d) => d <= today && (logFor(own, h.id, d)?.value ?? 0) > 0).length;
    if (thisWeek >= times) streak++;
    return {
      consistency: counted ? ok / counted : null, streak, streakUnit: 'săptămâni', best: Math.max(best, streak), total, totalLabel, counted, unlogged: 0, paused,
      explanation: `Se judecă pe săptămână: ${times} ${times === 1 ? 'dată' : 'ori'}. Săptămâna curentă (${thisWeek}/${times}) nu intră încă în calcul${paused ? `; ${paused} săptămâni în pauză nu contează` : ''}.`,
    };
  }

  let ok = 0, counted = 0, unlogged = 0, paused = 0;
  const seq: DayState[] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const st = dayState(h, d, own, today);
    seq.push(st);
    if (st === 'paused') paused++;
    else if (st === 'unlogged') unlogged++;
    else if (st === 'done') { ok++; counted++; }
    else if (st === 'partial' || st === 'missed') counted++;
  }
  // Seria: de azi înapoi; azi în curs, pauzele și zilele neprogramate nu o rup.
  let streak = 0;
  for (let i = seq.length - 1; i >= 0; i--) {
    const st = seq[i];
    if (st === 'done') streak++;
    else if (st === 'pending' || st === 'paused' || st === 'not_scheduled') continue;
    else break;
  }
  let best = 0, run = 0;
  for (const st of seq) {
    if (st === 'done') { run++; best = Math.max(best, run); }
    else if (st === 'pending' || st === 'paused' || st === 'not_scheduled' || st === 'before_start') continue;
    else run = 0;
  }
  return {
    consistency: counted ? ok / counted : null, streak, streakUnit: 'zile', best, total, totalLabel, counted, unlogged, paused,
    explanation: `Consecvența = zile reușite ÷ zile cu rezultat cunoscut (ultimele ${days} de zile). ${unlogged ? `${unlogged} ${unlogged === 1 ? 'zi neînregistrată nu intră' : 'zile neînregistrate nu intră'} în calcul — nu le presupun nici reușite, nici ratate. ` : ''}${paused ? `Pauzele (${paused} zile) nu rup seria. ` : ''}Zilele neprogramate nu contează.`,
  };
}

/** Inelul zilei: obiceiuri realizate ÷ obiceiuri datorate azi. */
export function todayRing(habits: Habit[], logs: HabitLog[], today: LocalDate, weekStartsOn: 0 | 1 = 1) {
  let due = 0, done = 0;
  for (const h of habits) {
    if (h.archived || h.deletedAt || today < habitStart(h) || isPaused(h, today)) continue;
    if (h.frequency.kind === 'per_week') {
      const ws = weekStart(today, weekStartsOn);
      const n = Array.from({ length: 7 }, (_, i) => addDays(ws, i)).filter((d) => d <= today && (logFor(logs, h.id, d)?.value ?? 0) > 0).length;
      const doneToday = (logFor(logs, h.id, today)?.value ?? 0) > 0;
      if (n >= h.frequency.times && !doneToday) continue; // ținta săptămânii atinsă: nu mai e datorat
      due++;
      if (doneToday) done++;
      continue;
    }
    if (!isScheduled(h, today)) continue;
    due++;
    if (dayState(h, today, logs, today) === 'done') done++;
  }
  return { due, done };
}

/** Progresul de azi pentru afișare (ex. „1250 / 2000 ml”). */
export function todayValue(h: Habit, logs: HabitLog[], today: LocalDate) {
  const v = logFor(logs, h.id, today)?.value ?? 0;
  if (h.type === 'quantity' || h.type === 'duration') return { value: v, target: h.target ?? null, label: `${fmt(v)}${h.target ? ` / ${fmt(h.target)}` : ''} ${h.unit ?? (h.type === 'duration' ? 'min' : '')}`.trim() };
  if (h.type === 'limit') return { value: v, target: h.target ?? null, label: `${fmt(v)} din maxim ${fmt(h.target ?? 0)}${h.unit ? ' ' + h.unit : ''}` };
  return { value: v, target: null, label: '' };
}

function fmt(n: number) {
  return new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 1 }).format(n);
}

/* ---------- Operații ---------- */

export interface HabitDraft {
  title: string;
  description?: string;
  type: HabitType;
  color: string;
  icon: string;
  illustration?: string | null;
  target?: number | null;
  unit?: string | null;
  quickAdd?: number | null;
  frequency: Habit['frequency'];
  reminderTimes?: LocalTime[];
  goalId?: ID | null;
  routineId?: ID | null;
}

export function validateHabit(d: HabitDraft): string | null {
  if (!d.title.trim()) return 'Scrie numele obiceiului.';
  if (d.title.length > 80) return 'Numele e prea lung (max. 80 caractere).';
  if ((d.type === 'quantity' || d.type === 'duration') && (!d.target || d.target <= 0)) return 'Pune o țintă zilnică.';
  if (d.type === 'limit' && (d.target == null || d.target < 0)) return 'Pune maximul permis.';
  if (d.type === 'routine' && !d.routineId) return 'Alege rutina legată.';
  if (d.frequency.kind === 'weekdays' && !d.frequency.days.length) return 'Alege cel puțin o zi.';
  if (d.frequency.kind === 'per_week' && (d.frequency.times < 1 || d.frequency.times > 7)) return 'De 1 până la 7 ori pe săptămână.';
  if (d.quickAdd != null && d.quickAdd <= 0) return 'Pasul rapid trebuie să fie pozitiv.';
  return null;
}

export async function createHabit(store: Store, d: HabitDraft, today: LocalDate, actor: Actor = 'user') {
  const err = validateHabit(d);
  if (err) throw new Error(err);
  const h: Habit = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    title: d.title.trim(), description: d.description?.trim() || undefined, type: d.type, color: d.color, icon: d.icon, illustration: d.illustration ?? null,
    target: d.target ?? null, unit: d.unit ?? null, quickAdd: d.quickAdd ?? null,
    frequency: d.type === 'frequency' && d.frequency.kind !== 'per_week' ? { kind: 'per_week', times: 3 } : d.frequency,
    reminderTimes: [...new Set(d.reminderTimes ?? [])].sort(), goalId: d.goalId ?? null, routineId: d.routineId ?? null,
    pauses: [], archived: false, startDate: today, order: store.all('habits').filter((x) => !x.deletedAt).length,
  };
  await store.commit({ actor, kind: 'habit.create', description: `Obicei nou: ${h.title}`, ops: [{ type: 'put', collection: 'habits', record: h }] });
  return h;
}

export async function updateHabit(store: Store, h: Habit, changes: Partial<Habit>, actor: Actor = 'user', description = `Obicei modificat: ${h.title}`) {
  const merged = { ...h, ...changes } as Habit;
  const err = validateHabit({ ...merged, title: merged.title });
  if (err) throw new Error(err);
  // la redenumire, ilustrația implicită rămâne a obiceiului
  if (merged.title !== h.title && merged.illustration === undefined) changes = { ...changes, illustration: habitIllustration(h) };
  return store.commit({ actor, kind: 'habit.update', description, ops: [{ type: 'patch', collection: 'habits', id: h.id, changes, expectedVersion: h.version }] });
}

export async function deleteHabit(store: Store, h: Habit) {
  const ops: Op[] = [{ type: 'delete', collection: 'habits', id: h.id, expectedVersion: h.version }];
  for (const l of store.all('habitLogs').filter((x) => x.habitId === h.id && !x.deletedAt)) ops.push({ type: 'delete', collection: 'habitLogs', id: l.id });
  for (const r of store.all('routines').filter((x) => x.steps.some((s) => s.habitId === h.id))) {
    ops.push({ type: 'patch', collection: 'routines', id: r.id, changes: { steps: r.steps.map((s) => (s.habitId === h.id ? { ...s, habitId: null } : s)) } });
  }
  return store.commit({ actor: 'user', kind: 'habit.delete', description: `Obicei șters: ${h.title}`, ops });
}

function logOps(store: Store, h: Habit, date: LocalDate, next: { value: number; status: HabitLog['status']; sources?: string[] }, actor: Actor): Op[] {
  const existing = logFor(store.all('habitLogs'), h.id, date);
  if (existing) return [{ type: 'patch', collection: 'habitLogs', id: existing.id, changes: next, expectedVersion: existing.version }];
  const log: HabitLog = { ...store.base(actor === 'milo' ? 'milo' : 'manual'), habitId: h.id, date, ...next };
  return [{ type: 'put', collection: 'habitLogs', record: log }];
}

function statusFor(h: Habit, value: number): HabitLog['status'] {
  if (h.type === 'quantity' || h.type === 'duration') return h.target && value >= h.target ? 'done' : value > 0 ? 'partial' : 'missed';
  if (h.type === 'limit') return h.target != null && value > h.target ? 'missed' : 'done';
  return value > 0 ? 'done' : 'missed';
}

/** Minutele de mers au o singură sursă: Movement. De acolo ajung și în obicei. */
async function walkIntoMovement(store: Store, date: LocalDate, delta: number) {
  if (delta < 0) throw new Error('Minutele de mers vin din Movement. Corectează activitatea acolo.');
  if (delta > 0) await logActivity(store, { type: 'walking', date, minutes: Math.round(delta), intensity: 'light' });
  return store.history(1)[0];
}

/** Adaugă la valoarea zilei (cantitate/durată/limitare), ex. +250 ml. Corecțiile negative sunt permise, fără a coborî sub 0. */
export async function addToHabit(store: Store, h: Habit, date: LocalDate, delta: number, actor: Actor = 'user') {
  if (!Number.isFinite(delta) || delta === 0) throw new Error('Valoare invalidă.');
  if (isHydrationHabit(h) && (h.type === 'quantity' || h.type === 'duration')) {
    // Hidratarea are o singură sursă: trackerul din Wellness.
    if (delta > 0) return addWater(store, date, delta);
    await setWaterTotal(store, date, Math.max(0, waterOn(store.all('hydrationLogs'), date) + delta));
    return store.history(1)[0];
  }
  if (h.type === 'duration' && ritualOf(h) === 'walk') return walkIntoMovement(store, date, delta);
  const cur = logFor(store.all('habitLogs'), h.id, date);
  const value = Math.max(0, (cur?.value ?? 0) + delta);
  return store.commit({ actor, kind: 'habit.log', description: `${h.title}: ${delta > 0 ? '+' : ''}${fmt(delta)}${h.unit ? ' ' + h.unit : ''}`, ops: logOps(store, h, date, { value, status: statusFor(h, value), sources: cur?.sources }, actor) });
}

/** Setează exact valoarea zilei (corecție). */
export async function setHabitValue(store: Store, h: Habit, date: LocalDate, value: number, actor: Actor = 'user') {
  if (!Number.isFinite(value) || value < 0) throw new Error('Valoarea nu poate fi negativă.');
  if (isHydrationHabit(h) && (h.type === 'quantity' || h.type === 'duration')) {
    await setWaterTotal(store, date, value);
    return store.history(1)[0];
  }
  if (h.type === 'duration' && ritualOf(h) === 'walk') return walkIntoMovement(store, date, value - (logFor(store.all('habitLogs'), h.id, date)?.value ?? 0));
  const cur = logFor(store.all('habitLogs'), h.id, date);
  return store.commit({ actor, kind: 'habit.log', description: `${h.title}: ${fmt(value)}${h.unit ? ' ' + h.unit : ''}`, ops: logOps(store, h, date, { value, status: statusFor(h, value), sources: cur?.sources }, actor) });
}

/** Bifează / debifează (bifare simplă, frecvență, rutină). */
export async function toggleHabit(store: Store, h: Habit, date: LocalDate, actor: Actor = 'user') {
  const cur = logFor(store.all('habitLogs'), h.id, date);
  if (cur && cur.value > 0) return store.commit({ actor, kind: 'habit.unlog', description: `${h.title}: debifat`, ops: [{ type: 'delete', collection: 'habitLogs', id: cur.id, expectedVersion: cur.version }] });
  return store.commit({ actor, kind: 'habit.log', description: `${h.title}: realizat`, ops: logOps(store, h, date, { value: 1, status: 'done', sources: cur?.sources }, actor) });
}

/**
 * „No sugar” devine bifă simplă (o singură dată). Zilele confirmate rămân realizate, cele notate ca alunecare rămân nerealizate,
 * cele fără înregistrare rămân neatinse. Valorile vechi se găsesc în jurnalul de acțiuni.
 */
export async function migrateNoSugar(store: Store, today: LocalDate) {
  for (const h of store.all('habits').filter((x) => !x.deletedAt && x.type === 'quit' && !x.uncheckedFrom && x.title.trim().toLowerCase() === 'no sugar')) {
    const ops: Op[] = [{ type: 'patch', collection: 'habits', id: h.id, changes: { type: 'check', uncheckedFrom: today } }];
    for (const l of store.all('habitLogs').filter((x) => x.habitId === h.id && !x.deletedAt)) {
      const next = l.status === 'success_confirmed' ? { value: 1, status: 'done' as const } : l.status === 'missed' || l.value > 0 ? { value: 0, status: 'missed' as const } : null;
      if (next) ops.push({ type: 'patch', collection: 'habitLogs', id: l.id, changes: next });
    }
    await store.commit({ actor: 'system', kind: 'migrate.habit', description: `${h.title}: bifare simplă`, ops });
  }
}

/** Confirmă explicit o zi reușită la renunțare/limitare (lipsa datelor nu e succes). */
export async function confirmSuccess(store: Store, h: Habit, date: LocalDate, actor: Actor = 'user') {
  const cur = logFor(store.all('habitLogs'), h.id, date);
  const value = h.type === 'limit' ? (cur?.value ?? 0) : h.type === 'check' ? 1 : 0;
  if (h.type === 'limit' && h.target != null && value > h.target) throw new Error('Ziua a depășit maximul — nu poate fi confirmată ca reușită.');
  return store.commit({ actor, kind: 'habit.log', description: `${h.title}: zi reușită`, ops: logOps(store, h, date, { value, status: h.type === 'check' ? 'done' : 'success_confirmed', sources: cur?.sources }, actor) });
}

/** Marchează explicit „nu am reușit azi” (alunecare la renunțare, nerealizat la celelalte). */
export async function markMissed(store: Store, h: Habit, date: LocalDate, actor: Actor = 'user') {
  const cur = logFor(store.all('habitLogs'), h.id, date);
  return store.commit({ actor, kind: 'habit.log', description: `${h.title}: nerealizat`, ops: logOps(store, h, date, { value: h.type === 'quit' ? 1 : (cur?.value ?? 0), status: 'missed', sources: cur?.sources }, actor) });
}

export async function clearLog(store: Store, h: Habit, date: LocalDate) {
  const cur = logFor(store.all('habitLogs'), h.id, date);
  if (!cur) return null;
  return store.commit({ actor: 'user', kind: 'habit.unlog', description: `${h.title}: înregistrare ștearsă`, ops: [{ type: 'delete', collection: 'habitLogs', id: cur.id, expectedVersion: cur.version }] });
}

export async function addPause(store: Store, h: Habit, from: LocalDate, to: LocalDate, reason?: string) {
  if (to < from) throw new Error('Sfârșitul pauzei e înaintea începutului.');
  return updateHabit(store, h, { pauses: [...h.pauses, { from, to, reason: reason?.trim() || undefined }] }, 'user', `Pauză: ${h.title} (${from} – ${to})`);
}

/** Pauzele care acoperă `today` (pentru butonul „Reia de azi”). */
export function resumePauses(pauses: Habit['pauses'], today: LocalDate): Habit['pauses'] {
  return pauses.flatMap((p) => {
    if (today < p.from || today > p.to) return [p]; // pauze trecute sau viitoare rămân neatinse
    if (p.from >= today) return []; // a început azi: nu rămâne nimic de păstrat
    return [{ ...p, to: addDays(today, -1) }]; // zilele de pauză de până ieri rămân în istoric
  });
}

/** Reia obiceiul de azi: pauza curentă se încheie ieri. */
export async function resumeFromToday(store: Store, h: Habit, today: LocalDate) {
  if (!isPaused(h, today)) throw new Error('Obiceiul nu e pe pauză azi.');
  return updateHabit(store, h, { pauses: resumePauses(h.pauses, today) }, 'user', `Reluat de azi: ${h.title}`);
}

export async function removePause(store: Store, h: Habit, index: number) {
  return updateHabit(store, h, { pauses: h.pauses.filter((_, i) => i !== index) }, 'user', `Pauză ștearsă: ${h.title}`);
}

/* ---------- Rutine ---------- */

export interface RoutineDraft {
  title: string;
  steps: { id?: ID; title: string; minutes: number; habitId?: ID | null }[];
  timeOfDay: Routine['timeOfDay'];
  startTime?: LocalTime | null;
  weekdays?: number[];
  reminderTime?: LocalTime | null;
}

export function routineMinutes(r: Pick<Routine, 'steps'>) {
  return r.steps.reduce((s, x) => s + (x.minutes || 0), 0);
}

export function validateRoutine(d: RoutineDraft): string | null {
  if (!d.title.trim()) return 'Scrie numele rutinei.';
  if (!d.steps.length) return 'Adaugă cel puțin un pas.';
  if (d.steps.some((s) => !s.title.trim())) return 'Fiecare pas are nevoie de un nume.';
  if (d.steps.some((s) => !Number.isFinite(s.minutes) || s.minutes < 0 || s.minutes > 600)) return 'Durata unui pas trebuie să fie între 0 și 600 de minute.';
  if (d.startTime && d.weekdays && !d.weekdays.length) return 'Alege zilele în care apare în planner.';
  return null;
}

function routineRecurrenceTemplate(title: string, d: RoutineDraft, routineId: ID) {
  return { kind: 'task' as const, title, isPriority: false, fixed: false, startTime: d.startTime ?? null, durationMinutes: Math.max(5, routineMinutes(d as Routine)), routineId };
}

/** Creează rutina; dacă are oră, apare în Planner ca un singur bloc recurent. */
export async function createRoutine(store: Store, d: RoutineDraft, today: LocalDate, tz: string, actor: Actor = 'user') {
  const err = validateRoutine(d);
  if (err) throw new Error(err);
  const r: Routine = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'), title: d.title.trim(), timeOfDay: d.timeOfDay,
    steps: d.steps.map((s) => ({ id: s.id ?? newId(), title: s.title.trim(), minutes: s.minutes, habitId: s.habitId ?? null })),
    reminderTime: d.reminderTime ?? null, startTime: d.startTime ?? null, weekdays: d.weekdays ?? [0, 1, 2, 3, 4, 5, 6], recurrenceId: null, archived: false,
  };
  const ops: Op[] = [];
  if (r.startTime) {
    const rec = { ...store.base('routine'), rule: { freq: 'weekly' as const, interval: 1, weekdays: r.weekdays! }, startDate: today, until: null, timezone: tz, template: routineRecurrenceTemplate(r.title, d, r.id), exceptions: [] };
    r.recurrenceId = rec.id;
    ops.push({ type: 'put', collection: 'recurrences', record: rec });
  }
  ops.unshift({ type: 'put', collection: 'routines', record: r });
  await store.commit({ actor, kind: 'routine.create', description: `Rutină nouă: ${r.title}`, ops });
  return r;
}

export async function updateRoutine(store: Store, r: Routine, d: RoutineDraft, today: LocalDate, tz: string, actor: Actor = 'user') {
  const err = validateRoutine(d);
  if (err) throw new Error(err);
  const steps = d.steps.map((s) => ({ id: s.id ?? newId(), title: s.title.trim(), minutes: s.minutes, habitId: s.habitId ?? null }));
  const changes: Partial<Routine> = { title: d.title.trim(), timeOfDay: d.timeOfDay, steps, reminderTime: d.reminderTime ?? null, startTime: d.startTime ?? null, weekdays: d.weekdays ?? r.weekdays };
  const ops: Op[] = [];
  const rec = r.recurrenceId ? store.get('recurrences', r.recurrenceId) : undefined;
  if (d.startTime) {
    const rule = { freq: 'weekly' as const, interval: 1, weekdays: d.weekdays ?? r.weekdays ?? [0, 1, 2, 3, 4, 5, 6] };
    if (rec && !rec.deletedAt) {
      ops.push({ type: 'patch', collection: 'recurrences', id: rec.id, changes: { rule, template: routineRecurrenceTemplate(changes.title!, d, r.id) } });
    } else {
      const nr = { ...store.base('routine'), rule, startDate: today, until: null, timezone: tz, template: routineRecurrenceTemplate(changes.title!, d, r.id), exceptions: [] };
      changes.recurrenceId = nr.id;
      ops.push({ type: 'put', collection: 'recurrences', record: nr });
    }
  } else if (rec && !rec.deletedAt) {
    // Scoasă din planner: seria se oprește de azi; ce s-a făcut rămâne.
    ops.push({ type: 'patch', collection: 'recurrences', id: rec.id, changes: { until: addDays(today, -1) } });
    changes.recurrenceId = null;
  }
  ops.unshift({ type: 'patch', collection: 'routines', id: r.id, changes, expectedVersion: r.version });
  return store.commit({ actor, kind: 'routine.update', description: `Rutină modificată: ${changes.title}`, ops });
}

export async function deleteRoutine(store: Store, r: Routine, today: LocalDate) {
  const ops: Op[] = [{ type: 'delete', collection: 'routines', id: r.id, expectedVersion: r.version }];
  const rec = r.recurrenceId ? store.get('recurrences', r.recurrenceId) : undefined;
  if (rec && !rec.deletedAt) ops.push({ type: 'patch', collection: 'recurrences', id: rec.id, changes: { until: addDays(today, -1) } });
  for (const h of store.all('habits').filter((x) => x.routineId === r.id && !x.deletedAt)) ops.push({ type: 'patch', collection: 'habits', id: h.id, changes: { archived: true } });
  return store.commit({ actor: 'user', kind: 'routine.delete', description: `Rutină ștearsă: ${r.title}`, ops });
}

export function routineLog(store: Store, routineId: ID, date: LocalDate): RoutineLog | undefined {
  return store.all('routineLogs').find((l) => l.routineId === routineId && l.date === date && !l.deletedAt);
}

/**
 * Operațiile care marchează obiceiurile legate ca realizate pentru o rutină finalizată.
 * Fiecare contribuție are o sursă („routine:<id>”), deci repetarea nu dublează nimic.
 */
export function routineHabitOps(store: Store, r: Routine, date: LocalDate, actor: Actor): Op[] {
  const src = `routine:${r.id}`;
  const ops: Op[] = [];
  const touched = new Map<ID, number>();
  for (const s of r.steps) if (s.habitId) touched.set(s.habitId, (touched.get(s.habitId) ?? 0) + s.minutes);
  for (const h of store.all('habits')) if (h.routineId === r.id && !h.deletedAt) touched.set(h.id, touched.get(h.id) ?? 0);
  for (const [hid, minutes] of touched) {
    const h = store.get('habits', hid);
    if (!h || h.deletedAt) continue;
    const cur = logFor(store.all('habitLogs'), h.id, date);
    if (cur?.sources?.includes(src)) continue;
    const add = h.type === 'duration' ? minutes : h.type === 'quantity' ? 0 : 1;
    const value = h.type === 'duration' || h.type === 'quantity' ? (cur?.value ?? 0) + add : Math.max(cur?.value ?? 0, 1);
    if (h.type === 'quantity' && !add && cur) continue;
    ops.push(...logOps(store, h, date, { value, status: statusFor(h, value), sources: [...(cur?.sources ?? []), src] }, actor));
  }
  return ops;
}

/** Bifează/debifează un pas; când toți pașii sunt gata, rutina e finalizată și obiceiurile legate se actualizează. */
export async function toggleRoutineStep(store: Store, r: Routine, date: LocalDate, stepId: ID, actor: Actor = 'user') {
  const cur = routineLog(store, r.id, date);
  const done = new Set(cur?.doneStepIds ?? []);
  if (done.has(stepId)) done.delete(stepId); else done.add(stepId);
  const ids = r.steps.map((s) => s.id).filter((id) => done.has(id));
  const complete = r.steps.length > 0 && ids.length === r.steps.length;
  const ops: Op[] = [];
  if (cur) ops.push({ type: 'patch', collection: 'routineLogs', id: cur.id, changes: { doneStepIds: ids, completedAt: complete ? (cur.completedAt ?? store.tick()) : null } });
  else ops.push({ type: 'put', collection: 'routineLogs', record: { ...store.base('routine'), routineId: r.id, date, doneStepIds: ids, completedAt: complete ? store.tick() : null } as RoutineLog });
  if (complete && !cur?.completedAt) {
    ops.push(...routineHabitOps(store, r, date, actor));
    ops.push(...plannerDoneOps(store, r, date, true));
  } else if (!complete && cur?.completedAt) {
    ops.push(...routineHabitUndoOps(store, r, date));
    ops.push(...plannerDoneOps(store, r, date, false));
  }
  return store.commit({ actor, kind: complete ? 'routine.complete' : 'routine.step', description: complete ? `Rutină finalizată: ${r.title}` : `${r.title}: pas actualizat`, ops });
}

/** Marchează blocul din planner ca realizat / nerealizat (materializează apariția recurentă dacă e nevoie). */
function plannerDoneOps(store: Store, r: Routine, date: LocalDate, done: boolean): Op[] {
  if (!r.recurrenceId) return [];
  const rec = store.get('recurrences', r.recurrenceId);
  if (!rec || rec.deletedAt || date < rec.startDate || (rec.until && date > rec.until)) return [];
  if (!recursOn(rec, date, storeCalendar(store))) return [];
  const ex = rec.exceptions.find((e) => e.occurrenceKey === date);
  if (ex?.type === 'skip') return [];
  if (ex?.taskId) {
    const t = store.get('tasks', ex.taskId);
    if (!t || t.deletedAt || (t.status === 'done') === done) return [];
    return [{ type: 'patch', collection: 'tasks', id: t.id, changes: { status: done ? 'done' : t.start ? 'planned' : 'unscheduled' } }];
  }
  if (!done) return [];
  const { ops, real } = materializeOps(store, occurrenceTask(rec, date));
  real.status = 'done';
  return ops;
}

/** Retrage contribuțiile unei rutine din obiceiuri (la debifarea ei). */
export function routineHabitUndoOps(store: Store, r: Routine, date: LocalDate): Op[] {
  const src = `routine:${r.id}`;
  const ops: Op[] = [];
  for (const l of store.all('habitLogs').filter((x) => x.date === date && !x.deletedAt && x.sources?.includes(src))) {
    const h = store.get('habits', l.habitId);
    if (!h) continue;
    const sources = l.sources!.filter((x) => x !== src);
    const minutes = r.steps.filter((st) => st.habitId === h.id).reduce((a, st) => a + st.minutes, 0);
    const value = h.type === 'duration' ? Math.max(0, l.value - minutes) : sources.length ? l.value : 0;
    if (value === 0 && !sources.length) ops.push({ type: 'delete', collection: 'habitLogs', id: l.id });
    else ops.push({ type: 'patch', collection: 'habitLogs', id: l.id, changes: { value, sources, status: statusFor(h, value) } });
  }
  return ops;
}

/** Rutina e finalizată în acea zi? */
export function routineDone(store: Store, routineId: ID, date: LocalDate) {
  return !!routineLog(store, routineId, date)?.completedAt;
}

/** Folosit când blocul rutinei e bifat direct din Today/Planner: pașii se bifează toți și obiceiurile se actualizează. */
export function completeRoutineOps(store: Store, routineId: ID, date: LocalDate, actor: Actor): Op[] {
  const r = store.get('routines', routineId);
  if (!r || r.deletedAt) return [];
  const cur = routineLog(store, r.id, date);
  if (cur?.completedAt) return [];
  const ids = r.steps.map((s) => s.id);
  const ops: Op[] = cur
    ? [{ type: 'patch', collection: 'routineLogs', id: cur.id, changes: { doneStepIds: ids, completedAt: store.tick() } }]
    : [{ type: 'put', collection: 'routineLogs', record: { ...store.base('routine'), routineId: r.id, date, doneStepIds: ids, completedAt: store.tick() } as RoutineLog }];
  return [...ops, ...routineHabitOps(store, r, date, actor)];
}

/** Inversul lui completeRoutineOps — când blocul e redeschis din planner. */
export function reopenRoutineOps(store: Store, routineId: ID, date: LocalDate): Op[] {
  const r = store.get('routines', routineId);
  const cur = r ? routineLog(store, r.id, date) : undefined;
  if (!r || !cur?.completedAt) return [];
  return [{ type: 'patch', collection: 'routineLogs', id: cur.id, changes: { completedAt: null } }, ...routineHabitUndoOps(store, r, date)];
}

/* ---------- Remindere ---------- */

/**
 * Remindere simple pentru obiceiuri (ex. hidratare la intervale) — nu se trimit dacă obiceiul e deja realizat
 * azi, dacă e pe pauză sau neprogramat. Planul se recalculează la orice schimbare.
 */
export function habitReminderItems(habits: Habit[], logs: HabitLog[], routines: Routine[], dates: LocalDate[], today: LocalDate) {
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string }[] = [];
  for (const h of habits) {
    if (h.archived || h.deletedAt) continue;
    const times = [...new Set([...(h.reminderTimes ?? []), ...(h.reminderTime ? [h.reminderTime] : [])])];
    for (const date of dates) {
      if (date < habitStart(h) || isPaused(h, date) || !isScheduled(h, date)) continue;
      if (dayState(h, date, logs, today) === 'done') continue;
      if (h.frequency.kind === 'per_week' && todayRing([h], logs, date).due === 0) continue;
      const tv = todayValue(h, logs, date);
      for (const time of times) {
        out.push({ key: `habit:${h.id}:${date}:${time}`, date, time, title: h.title, body: tv.label || 'Un memento blând.', url: '/habits' });
      }
    }
  }
  for (const r of routines) {
    if (r.deletedAt || r.archived || !r.reminderTime || r.recurrenceId) continue; // cele din planner au deja notificare
    for (const date of dates) {
      if (r.weekdays && !r.weekdays.includes(weekday(date))) continue;
      out.push({ key: `routine:${r.id}:${date}:${r.reminderTime}`, date, time: r.reminderTime, title: r.title, body: `${r.steps.length} pași · ${routineMinutes(r)} min`, url: '/habits' });
    }
  }
  return out;
}
