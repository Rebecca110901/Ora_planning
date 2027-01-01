/**
 * „Daily rituals.” de pe Today: o vedere peste datele secțiunilor, nu un tracker separat.
 * Apa vine din Wellness, suplimentele din Treatment, lectura din Reading Room, pielea din Skin Ritual,
 * mersul și antrenamentele din Movement, restul din My habits. Aici se salvează doar ordinea și ce e ascuns.
 */
import type { Op, Store } from '@/data/store';
import { dayProgress as doseProgress, doseData, type DoseData } from './dose';
import { dayState, logFor, todayRing, todayValue } from './habits';
import { activeWorkout, doneWorkouts, isPlanDone, movementData, nextSession, plannedOn, sessionLog, sessionsOn, sessionState, type MovementData, type PlannedItem } from './movement';
import { minutesOn } from './movementChallenges';
import { dayDetail, readingData, type ReadingData } from './reading';
import { dayProgress as skinProgress, skinData, type SkinData } from './skin';
import { addDays } from './time';
import type { Habit, HabitLog, HydrationLog, ID, LocalDate, LocalTime, MovementType, ReadingSettings, UserProfile, WellnessSettings } from './types';
import { hydrationGoal, isHydrationHabit, MOVE_GOALS, waterOn, workoutMinutes } from './wellnessDaily';

export type BuiltIn = 'hydration' | 'supplements' | 'reading' | 'skin' | 'walk';
export const BUILT_IN: BuiltIn[] = ['hydration', 'supplements', 'reading', 'skin', 'walk'];
export const RITUAL_TITLE: Record<BuiltIn, string> = { hydration: 'Hydration', supplements: 'Supplements', reading: 'Reading', skin: 'Skin ritual', walk: 'Walk' };

/* ---------- Obiceiuri care înseamnă același lucru cu un ritual ---------- */

/** Doar nume fără echivoc; orice altceva se unește manual din configurare. */
const NAMES: [BuiltIn, RegExp][] = [
  ['supplements', /^(suplimente(le)?|vitamine(le)?|supplements|vitamins)$/],
  ['skin', /^(skin ?care|skin ritual|ingrijirea? (tenului|pielii)|rutina de skin ?care)$/],
  ['walk', /^(plimbare|plimbari|mers|mers pe jos|walk|walking|daily walk)$/],
  ['reading', /^(citit|citesc|lectura|lectura zilnica|reading|read)$/],
];
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Poate obiceiul să fie ținut la zi din sursa asta? (minutele doar la mers și lectură, paginile doar la lectură) */
export function canLink(h: Pick<Habit, 'type' | 'unit'>, to: BuiltIn) {
  if (h.type === 'check' || h.type === 'frequency') return true;
  if (h.type === 'duration') return to === 'walk' || to === 'reading';
  return h.type === 'quantity' && to === 'reading' && /pag/i.test(h.unit ?? '');
}

export function ritualOf(h: Habit, settings?: Pick<ReadingSettings, 'habitId'> | null): BuiltIn | null {
  if (h.deletedAt || h.archived) return null;
  if (settings?.habitId && settings.habitId === h.id) return 'reading';
  if (isHydrationHabit(h)) return 'hydration';
  if (h.linkedTo) return h.linkedTo === 'none' ? null : h.linkedTo;
  const found = NAMES.find(([, re]) => re.test(plain(h.title)))?.[0] ?? null;
  // lectura are un singur obicei legat: cel ales în Reading Room are prioritate
  if (!found || !canLink(h, found) || (found === 'reading' && settings?.habitId)) return null;
  return found;
}

/* ---------- Progresul de azi ---------- */

export interface RitualSources {
  habits: Habit[];
  habitLogs: HabitLog[];
  water: HydrationLog[];
  wellness: WellnessSettings | null;
  doses: DoseData;
  reading: ReadingData;
  skin: SkinData;
  movement: MovementData;
}

export interface RitualItem {
  /** `hydration`… sau `h:<id obicei>` */
  id: string;
  builtIn: BuiltIn | null;
  habit: Habit | null;
  title: string;
  fraction: number;
  /** două arce: dimineața și seara (Skin ritual) */
  segments?: number[];
  label: string;
  done: boolean;
}

/** Strânge datele din colecții (aceeași formă pentru ecran, sincronizare și teste). */
export function ritualSources(get: (k: 'habits' | 'habitLogs' | 'hydrationLogs' | 'wellnessSettings' | Parameters<Parameters<typeof doseData>[0]>[0] | Parameters<Parameters<typeof readingData>[0]>[0] | Parameters<Parameters<typeof movementData>[0]>[0] | 'skinProducts' | 'skinSchedules' | 'skinRoutines' | 'skinDayLogs' | 'skinSettings' | 'skinDiary') => unknown[]): RitualSources {
  const live = <T extends { deletedAt?: string | null }>(xs: unknown[]) => (xs as T[]).filter((x) => !x.deletedAt);
  return {
    habits: live<Habit>(get('habits')).filter((h) => !h.archived), habitLogs: live<HabitLog>(get('habitLogs')), water: live<HydrationLog>(get('hydrationLogs')),
    wellness: live<WellnessSettings>(get('wellnessSettings'))[0] ?? null, doses: doseData(get), reading: readingData(get), skin: skinData(get), movement: movementData(get),
  };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const linked = (s: Pick<RitualSources, 'habits' | 'reading'>, to: BuiltIn) => s.habits.find((h) => ritualOf(h, s.reading.settings) === to) ?? null;
const habitValue = (h: Habit | null, logs: HabitLog[], date: LocalDate) => (h ? logFor(logs, h.id, date)?.value ?? 0 : 0);
const isTick = (h: Habit | null) => h?.type === 'check' || h?.type === 'frequency';

export function walkToday(s: RitualSources, date: LocalDate) {
  const h = linked(s, 'walk');
  const goal = (h?.type === 'duration' ? h.target : null) ?? s.wellness?.moveGoals?.dailyMin ?? MOVE_GOALS.dailyMin;
  const walked = minutesOn(s.movement.workouts, date, 'walking_minutes');
  const minutes = h?.type === 'duration' ? Math.max(walked, habitValue(h, s.habitLogs, date)) : walked;
  const ticked = isTick(h) && habitValue(h, s.habitLogs, date) > 0;
  return { goal, minutes, done: ticked || minutes >= goal };
}

export function readingToday(s: RitualSources, date: LocalDate) {
  const h = linked(s, 'reading');
  const day = dayDetail(s.reading, date);
  const v = habitValue(h, s.habitLogs, date);
  const own = h && (h.type === 'duration' || h.type === 'quantity') && h.target ? { unit: h.type === 'duration' ? 'minutes' as const : 'pages' as const, value: h.target } : null;
  const goal = own ?? s.reading.settings?.dailyGoal ?? null;
  const read = day.pages > 0 || day.minutes > 0;
  if (!goal) {
    const done = read || v > 0;
    return { goal, habit: h, done, fraction: done ? 1 : 0, label: day.pages ? `${day.pages} pag` : day.minutes ? `${day.minutes} min` : done ? 'făcut' : 'azi' };
  }
  const value = Math.max(goal.unit === 'minutes' ? day.minutes : day.pages, own ? v : 0);
  const done = value >= goal.value || (!own && !read && v > 0);
  return { goal, habit: h, done, fraction: done ? 1 : clamp(value / goal.value), label: `${value}/${goal.value} ${goal.unit === 'minutes' ? 'min' : 'pag'}` };
}

/** Toate ritualurile care au sens azi, în ordinea implicită. */
export function ritualItems(s: RitualSources, date: LocalDate, weekStartsOn: 0 | 1 = 1): RitualItem[] {
  const out: RitualItem[] = [];
  const add = (id: BuiltIn, x: Pick<RitualItem, 'fraction' | 'label' | 'done' | 'segments'>) => out.push({ id, builtIn: id, habit: linked(s, id), title: RITUAL_TITLE[id], ...x });

  const ml = waterOn(s.water, date);
  const goal = hydrationGoal(s.wellness, date);
  add('hydration', { fraction: clamp(ml / goal), label: `${ml}/${goal} ml`, done: ml >= goal });

  const dose = doseProgress(s.doses, date);
  if (dose.total) add('supplements', { fraction: dose.taken / dose.total, label: `${dose.taken}/${dose.total}`, done: dose.taken === dose.total });

  const r = readingToday(s, date);
  add('reading', { fraction: r.fraction, label: r.label, done: r.done });

  if (s.skin.schedules.length) {
    const p = skinProgress(s.skin, date);
    const slots = ([['AM', p.resolved.morning.steps.length, p.morning], ['PM', p.resolved.evening.steps.length, p.evening]] as const).filter((x) => x[1] > 0);
    if (slots.length) add('skin', {
      segments: slots.map((x) => x[2].value), fraction: slots.reduce((n, x) => n + x[2].value, 0) / slots.length,
      label: slots.map((x) => `${x[0]}${x[2].complete ? ' ✓' : ''}`).join(' · '), done: slots.every((x) => x[2].complete),
    });
  }

  const w = walkToday(s, date);
  add('walk', { fraction: w.done ? 1 : clamp(w.minutes / w.goal), label: `${w.minutes}/${w.goal} min`, done: w.done });

  for (const h of [...s.habits].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    if (ritualOf(h, s.reading.settings) || todayRing([h], s.habitLogs, date, weekStartsOn).due === 0) continue;
    const done = dayState(h, date, s.habitLogs, date) === 'done';
    const v = todayValue(h, s.habitLogs, date);
    const unit = h.unit ?? (h.type === 'duration' ? 'min' : '');
    out.push({
      id: `h:${h.id}`, builtIn: null, habit: h, title: h.title, done,
      fraction: done ? 1 : v.target && h.type !== 'limit' ? clamp(v.value / v.target) : 0,
      label: v.target != null ? `${v.value}/${v.target}${unit ? ` ${unit}` : ''}` : done ? 'făcut' : 'azi',
    });
  }
  return out;
}

/* ---------- Ce apare pe Today ---------- */

type Prefs = UserProfile['todayRituals'];

/** Ordinea aleasă; ce e nou (ex. un obicei abia creat) se adaugă la final. */
export function orderIds(ids: string[], prefs: Prefs) {
  const order = prefs?.order ?? [];
  return [...order.filter((x) => ids.includes(x)), ...ids.filter((x) => !order.includes(x))];
}
export const isHidden = (id: string, prefs: Prefs, reading: Pick<ReadingSettings, 'showOnToday'> | null) =>
  (id === 'reading' ? reading?.showOnToday === false : !!prefs?.hidden.includes(id));

export function visibleRituals(items: RitualItem[], prefs: Prefs, reading: Pick<ReadingSettings, 'showOnToday'> | null) {
  const by = new Map(items.map((x) => [x.id, x]));
  return orderIds([...by.keys()], prefs).filter((id) => !isHidden(id, prefs, reading)).map((id) => by.get(id)!);
}

export function savePrefs(store: Store, profile: UserProfile, prefs: NonNullable<Prefs>) {
  return store.commit({ actor: 'user', kind: 'profile.rituals', description: 'Daily rituals: afișare pe Today', ops: [{ type: 'patch', collection: 'profile', id: profile.id, changes: { todayRituals: prefs } }] });
}

/** Unește un obicei cu un ritual sau îl separă (`null`). Istoricul obiceiului nu se schimbă. */
export async function linkHabit(store: Store, h: Habit, to: BuiltIn | null) {
  if (to && !canLink(h, to)) throw new Error('Obiceiul ăsta se măsoară altfel, deci rămâne separat.');
  const ops: Op[] = [];
  const set = store.all('readingSettings').find((x) => !x.deletedAt);
  if (to) {
    // un singur obicei pe ritual: cel vechi redevine separat
    for (const o of store.all('habits')) if (o.id !== h.id && ritualOf(o, set) === to) ops.push({ type: 'patch', collection: 'habits', id: o.id, changes: { linkedTo: 'none' } });
  }
  ops.push({ type: 'patch', collection: 'habits', id: h.id, changes: { linkedTo: to ?? 'none' } });
  if (set && ((to === 'reading' && set.habitId !== h.id) || (to !== 'reading' && set.habitId === h.id))) ops.push({ type: 'patch', collection: 'readingSettings', id: set.id, changes: { habitId: to === 'reading' ? h.id : null } });
  return store.commit({ actor: 'user', kind: 'habit.link', description: to ? `${h.title}: unit cu ${RITUAL_TITLE[to]}` : `${h.title}: obicei separat`, ops });
}

/* ---------- Obiceiurile unite se țin singure la zi ---------- */

/**
 * Oglindește sursa în obiceiul legat (ca la apă): bifa apare când ritualul e complet și dispare dacă nu mai e;
 * la mers pe minute, valoarea = minutele din Movement. Ce ai notat tu de mână nu se șterge.
 * Lectura se scrie la salvarea sesiunii (`readingHabit.ts`).
 */
export function ritualHabitOps(store: Store, s: RitualSources, date: LocalDate): Op[] {
  const ops: Op[] = [];
  const dose = doseProgress(s.doses, date);
  const skin = s.skin.schedules.length ? skinProgress(s.skin, date) : null;
  const slots = skin ? (['morning', 'evening'] as const).filter((x) => skin.resolved[x].steps.length) : [];
  const walked = minutesOn(s.movement.workouts, date, 'walking_minutes');
  const walkGoal = s.wellness?.moveGoals?.dailyMin ?? MOVE_GOALS.dailyMin;
  const complete: Partial<Record<BuiltIn, boolean>> = {
    supplements: dose.total > 0 && dose.taken === dose.total,
    skin: slots.length > 0 && slots.every((x) => skin![x].complete),
    walk: walked >= walkGoal,
  };
  for (const h of s.habits) {
    const r = ritualOf(h, s.reading.settings);
    if (!r || complete[r] === undefined) continue;
    const log = logFor(s.habitLogs, h.id, date);
    const ours = !!log?.sources?.includes(r);
    const value = h.type === 'duration' ? walked : complete[r] ? 1 : 0;
    const status: HabitLog['status'] = h.type === 'duration' && h.target && value < h.target ? 'partial' : 'done';
    if (!value) { if (log && ours && log.sources!.length === 1) ops.push({ type: 'delete', collection: 'habitLogs', id: log.id }); continue; }
    if (!log) ops.push({ type: 'put', collection: 'habitLogs', record: { ...store.base('system'), habitId: h.id, date, value, status, sources: [r] } as HabitLog });
    else if (h.type === 'duration' && log.value !== value && (ours || log.value < value)) ops.push({ type: 'patch', collection: 'habitLogs', id: log.id, changes: { value, status, sources: [...new Set([...(log.sources ?? []), r])] } });
  }
  return ops;
}

export async function syncRitualHabits(store: Store, s: RitualSources, date: LocalDate) {
  const ops = ritualHabitOps(store, s, date);
  if (ops.length) await store.commit({ actor: 'system', kind: 'ritual.habits', description: 'Obiceiuri aliniate cu ritualurile zilei', ops });
}

/* ---------- Today’s Movement ---------- */

export interface MovementCard {
  state: 'active' | 'planned' | 'partial' | 'done' | 'rest';
  title: string;
  type: MovementType | null;
  time: LocalTime | null;
  /** durata estimată sau, după finalizare, cea reală */
  minutes: [number, number] | null;
  locationId: ID | null;
  /** ce mai e pe azi pe lângă cardul principal */
  also: { title: string; time: LocalTime | null } | null;
  next: { title: string; date: LocalDate; time: LocalTime | null } | null;
}

const ofItem = (p: PlannedItem) => ({ title: p.routine.name, type: p.routine.type, time: p.time, minutes: p.routine.estMinutes ? [p.routine.estMinutes, p.routine.estMinutes] as [number, number] : null, locationId: null });

/** Antrenamentul (nu plimbarea) are întâietate; după finalizare, cardul arată ce ai făcut. */
export function movementCard(d: MovementData, date: LocalDate, defaultLocation: ID | null = null): MovementCard {
  const base = { also: null, next: null };
  const active = activeWorkout(d);
  if (active) return { ...base, state: 'active', title: active.name, type: active.type, time: null, minutes: null, locationId: active.locationId ?? null };

  const sessions = sessionsOn(d, date).map((s) => ({ s, st: sessionState(d, s) })).filter((x) => x.st !== 'skipped');
  const items = plannedOn(d, date);
  type Entry = Omit<MovementCard, 'also' | 'next'>;
  const entries: Entry[] = [
    ...sessions.map(({ s, st }): Entry => {
      const log = sessionLog(d, s);
      const real = log ? workoutMinutes(log) : 0;
      const ended = st === 'done' || st === 'partial';
      return { state: ended ? st : 'planned', title: s.title, type: s.kind === 'recovery' ? 'stretching' : 'strength', time: s.time, minutes: ended ? (real ? [real, real] : null) : s.estimatedMinutes, locationId: log?.locationId ?? s.locationId ?? defaultLocation };
    }),
    ...items.map((p): Entry => {
      const done = isPlanDone(d, p);
      const w = done ? d.workouts.find((x) => x.status === 'done' && (x.planKey === p.key || (x.date === p.date && x.routineId === p.routine.id))) : undefined;
      const real = w ? workoutMinutes(w) : 0;
      return { state: done ? 'done' : 'planned', ...ofItem(p), ...(done ? { minutes: real ? [real, real] as [number, number] : null } : {}) };
    }),
  ];
  const isTraining = (e: Entry) => e.type !== 'walking' && e.type !== 'stretching';
  const open = entries.filter((e) => e.state === 'planned');
  const main = open.find(isTraining) ?? entries.find((e) => isTraining(e)) ?? open[0] ?? entries[0];
  if (main) {
    const other = open.find((e) => e !== main);
    return { ...main, also: other ? { title: other.title, time: other.time } : null, next: null };
  }
  const extra = doneWorkouts(d, date).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (extra) { const m = workoutMinutes(extra); return { ...base, state: 'done', title: extra.name, type: extra.type, time: null, minutes: m ? [m, m] : null, locationId: extra.locationId ?? null }; }

  // zi liberă: următorul antrenament, din program sau din planul săptămânal
  const ns = nextSession(d, date);
  let next: MovementCard['next'] = ns ? { title: ns.title, date: ns.date, time: ns.time } : null;
  for (let i = 1; i <= 14; i++) {
    const day = addDays(date, i);
    if (next && next.date <= day) break;
    const xs = plannedOn(d, day);
    const p = xs.find((x) => x.routine.type !== 'walking') ?? xs[0];
    if (p) { next = { title: p.routine.name, date: day, time: p.time }; break; }
  }
  return { ...base, state: 'rest', title: 'Rest day.', type: null, time: null, minutes: null, locationId: null, next };
}
