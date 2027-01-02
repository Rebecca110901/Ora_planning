/**
 * Movement · provocări. Progresul se calculează de fiecare dată din activități unice (nu se adună la un contor),
 * deci o activitate corectată sau ștearsă îl schimbă singură, iar același minut nu se numără de două ori într-o provocare.
 * Fără penalizări: pauzele prelungesc perioada, zilele libere nu rup o serie.
 */
import { newId } from '@/data/ids';
import type { Store } from '@/data/store';
import { cardioMinutes, effectiveMinutes } from './movementMinutes';
import { addDays, toLocalDate, weekday } from './time';
import type { ChallengeMetric, ID, LocalDate, MovementChallenge, MovementSettings, MovementType, Workout } from './types';

export const METRIC_LABEL: Record<ChallengeMetric, string> = {
  active_days: 'Zile active', workouts: 'Antrenamente', total_minutes: 'Total minute', streak: 'Zile la rând', machines_learned: 'Aparate învățate', custom: 'Altceva, notat de mine',
  strength_sessions: 'Antrenamente de forță', walking_minutes: 'Zile cu mers', cardio_minutes: 'Zile cu cardio', check_ins: 'Bifare proprie',
};
/** Tipurile pe care le poți alege la o provocare nouă; celelalte rămân pentru cele deja create. */
export const METRICS: ChallengeMetric[] = ['active_days', 'workouts', 'total_minutes', 'streak', 'machines_learned', 'custom'];

export type ChallengeDraft = Pick<MovementChallenge, 'title' | 'metric' | 'target' | 'dailyMinutes' | 'cadence' | 'perWeek' | 'startDate' | 'durationDays' | 'restWeekdays'> & Partial<Pick<MovementChallenge, 'templateId' | 'types' | 'manual' | 'unitLabel'>>;

const WALK: MovementType[] = ['walking'];
const CARDIO: MovementType[] = ['walking', 'running', 'cycling', 'cardio'];
const draft = (x: Partial<ChallengeDraft> & Pick<ChallengeDraft, 'title' | 'metric' | 'target' | 'durationDays'>): Omit<ChallengeDraft, 'startDate'> => ({ dailyMinutes: null, cadence: null, perWeek: null, restWeekdays: [], types: null, manual: false, unitLabel: null, ...x });
/** Modele; rămân inactive până le confirmi, iar fiecare valoare se poate schimba înainte. */
export const CHALLENGE_TEMPLATES: { id: string; title: string; note: string; draft: Omit<ChallengeDraft, 'startDate'> }[] = [
  { id: '12-workouts-4-weeks', title: '12 Workouts in 4 Weeks', note: '12 antrenamente în 28 de zile', draft: draft({ title: '12 Workouts in 4 Weeks', metric: 'workouts', target: 12, durationDays: 28, types: ['strength'] }) },
  { id: 'walking-30-days', title: '30 Days of Walking', note: 'Minutele pe zi le alegi tu', draft: draft({ title: '30 Days of Walking', metric: 'active_days', target: 30, dailyMinutes: 20, durationDays: 30, types: WALK }) },
  { id: 'gym-confidence', title: 'Learn My Gym Machines', note: '6 aparate folosite cu încredere', draft: draft({ title: 'Learn My Gym Machines', metric: 'machines_learned', target: 6, durationDays: 42 }) },
  { id: 'moment-to-stretch', title: 'A Moment to Stretch', note: '10 minute de stretching în 12 zile', draft: draft({ title: 'A Moment to Stretch', metric: 'active_days', target: 12, dailyMinutes: 10, durationDays: 28, types: ['stretching', 'mobility', 'yoga'] }) },
  { id: '30-minutes-for-me', title: '30 Minutes for Me', note: '30 de minute de mișcare în 15 zile', draft: draft({ title: '30 Minutes for Me', metric: 'active_days', target: 15, dailyMinutes: 30, durationDays: 30 }) },
  { id: 'build-your-routine', title: 'Build Your Routine', note: '7 zile la rând, cu puțină mișcare', draft: draft({ title: 'Build Your Routine', metric: 'streak', target: 7, dailyMinutes: 10, durationDays: 21 }) },
];

const DAYS: ChallengeMetric[] = ['active_days', 'streak', 'walking_minutes', 'cardio_minutes'];
/** Se judecă pe zile (cu un minim de minute)? */
export const byDay = (m: ChallengeMetric) => DAYS.includes(m);
/** Bifat de tine, zi cu zi. */
export const ticksDays = (c: Pick<ChallengeDraft, 'metric' | 'manual'>) => c.metric === 'check_ins' || (byDay(c.metric) && !!c.manual);
/** Notat de tine, cu o valoare. */
export const logsValues = (c: Pick<ChallengeDraft, 'metric' | 'manual'>) => c.metric === 'custom' || ((c.metric === 'workouts' || c.metric === 'total_minutes') && !!c.manual);
const typesOf = (c: Pick<ChallengeDraft, 'metric' | 'types'>): MovementType[] | null => (c.metric === 'walking_minutes' ? WALK : c.metric === 'cardio_minutes' ? CARDIO : c.metric === 'strength_sessions' ? ['strength'] : c.types?.length ? c.types : null);

export function validateChallenge(c: ChallengeDraft): string | null {
  const whole = (x: unknown, a: number, b: number) => Number.isInteger(x) && (x as number) >= a && (x as number) <= b;
  if (!c.title.trim()) return 'Dă un nume provocării.';
  if (!whole(c.durationDays, 1, 366)) return 'Alege o dată de final după cea de început (cel mult un an).';
  if (!whole(c.target, 1, 100000)) return 'Ținta e un număr întreg, cel puțin 1.';
  if (byDay(c.metric) && !c.manual && !whole(c.dailyMinutes, 1, 600)) return 'Alege câte minute pe zi.';
  if (byDay(c.metric) && c.target > c.durationDays) return `În perioada aleasă sunt doar ${c.durationDays} ${c.durationDays === 1 ? 'zi' : 'zile'}. Micșorează ținta sau prelungește perioada.`;
  if (c.cadence === 'weekly' && !whole(c.perWeek, 1, 7)) return 'Alege de câte ori pe săptămână.';
  if (c.restWeekdays.length > 6) return 'Lasă cel puțin o zi activă.';
  return null;
}

/* ---------- Minutele, din surse unice ---------- */

/**
 * Cât contribuie o înregistrare. Dacă tipul ei e eligibil, contează toată durata (fără partea suprapusă cu alta);
 * altfel, dintr-un antrenament intră doar minutele bifate la banda sau bicicleta eligibilă.
 */
function contribution(w: Workout, types: MovementType[] | null, eff: Map<ID, number>): number {
  const done = w.status === 'done';
  const sets = (ok: (id?: ID | null) => boolean) => w.exercises.reduce((n, e) => n + (ok(e.exerciseId) ? cardioMinutes(e) : 0), 0);
  const kind = (id?: ID | null): MovementType => (id === 'treadmill' ? 'walking' : id === 'stationary-bike' ? 'cycling' : 'cardio');
  if (!types) return done ? (eff.get(w.id) ?? 0) : sets(() => true);
  // sesiunile cu exerciții bifate la cardio: se citesc din ele, nu din durata totală
  const cardio = w.exercises.length && w.type !== 'strength' && CARDIO.includes(w.type) ? sets((id) => types.includes(kind(id))) : 0;
  if (cardio) return cardio;
  if (types.includes(w.type)) return done ? (eff.get(w.id) ?? 0) : 0;
  return sets((id) => types.includes(kind(id)) || (types === CARDIO));
}
function minutesFor(workouts: Workout[], date: LocalDate, types: MovementType[] | null) {
  const day = workouts.filter((w) => !w.deletedAt && w.date === date);
  const eff = effectiveMinutes(day);
  return day.reduce((n, w) => n + contribution(w, types, eff), 0);
}
export const minutesOn = (workouts: Workout[], date: LocalDate, metric: 'walking_minutes' | 'cardio_minutes') => minutesFor(workouts, date, metric === 'walking_minutes' ? WALK : CARDIO);

/* ---------- Progres ---------- */

export type DayMark = 'done' | 'some' | 'rest' | 'paused' | 'none' | 'future';
export interface ChallengeProgress {
  value: number; target: number; fraction: number; end: LocalDate; days: { date: LocalDate; mark: DayMark; minutes?: number; count?: number }[];
  state: 'upcoming' | 'active' | 'paused' | 'complete' | 'finished' | 'ended'; unit: string; today: string | null;
  /** cea mai lungă serie (doar la „zile la rând”) */
  best?: number;
  /** ce mai trebuie făcut */
  need: string;
  completedOn: LocalDate | null;
}

const inPause = (c: Pick<MovementChallenge, 'pauses'>, d: LocalDate) => c.pauses.some((p) => d >= p.from && (!p.to || d < p.to));
export const unitOf = (c: Pick<ChallengeDraft, 'metric' | 'cadence' | 'unitLabel'>, n = 2) => {
  const one = n === 1;
  if (c.metric === 'workouts' || c.metric === 'strength_sessions') return one ? 'antrenament' : 'antrenamente';
  if (c.metric === 'machines_learned') return one ? 'aparat' : 'aparate';
  if (c.metric === 'total_minutes') return one ? 'minut' : 'minute';
  if (c.metric === 'custom') return c.unitLabel?.trim() || (one ? 'dată' : 'ori');
  if (c.cadence === 'weekly') return one ? 'săptămână' : 'săptămâni';
  return one ? 'zi' : 'zile';
};

export function challengeProgress(c: MovementChallenge, workouts: Workout[], mset: MovementSettings | null, today: LocalDate, tz = 'Europe/Bucharest'): ChallengeProgress {
  const stop = c.status === 'ended' && c.endedOn ? c.endedOn : null;
  // zilele de pauză se adaugă la final
  const dates: LocalDate[] = [];
  for (let d = c.startDate, n = 0; n < c.durationDays && dates.length < 800; d = addDays(d, 1)) { dates.push(d); if (!(inPause(c, d) && d <= today)) n++; }
  const end = dates.at(-1) ?? c.startDate;
  const counts = (d: LocalDate) => d >= c.startDate && d <= end && d <= today && (!stop || d <= stop);
  const types = typesOf(c), ticks = ticksDays(c), values = logsValues(c);
  const byDate = new Map<LocalDate, Workout[]>();
  for (const w of workouts) if (!w.deletedAt && counts(w.date)) byDate.set(w.date, [...(byDate.get(w.date) ?? []), w]);
  const checks = new Set(c.checkIns);
  const sums = new Map<LocalDate, number>();
  const add = (d: LocalDate, n: number) => sums.set(d, (sums.get(d) ?? 0) + n);
  if (values) { for (const e of c.entries ?? []) if (counts(e.date)) add(e.date, e.value); }
  else if (c.metric === 'workouts' || c.metric === 'strength_sessions') {
    for (const [d, ws] of byDate) for (const w of ws) if (w.status === 'done' && !w.partial && (!types || types.includes(w.type)) && (c.metric === 'workouts' ? w.kind === 'workout' || !!types : true)) add(d, 1);
  } else if (c.metric === 'total_minutes') { for (const [d, ws] of byDate) { const m = minutesFor(ws, d, types); if (m) add(d, m); } }
  else if (c.metric === 'machines_learned') { for (const v of Object.values(mset?.confidence ?? {})) { const d = toLocalDate(v.at, tz); if (v.level === 'confident' && counts(d)) add(d, 1); } }
  const perDay = byDay(c.metric) && !ticks;
  const days = dates.map((date): ChallengeProgress['days'][number] => {
    let hit: DayMark = 'none', minutes: number | undefined, count: number | undefined;
    if (perDay) { minutes = minutesFor(byDate.get(date) ?? [], date, types); hit = minutes >= (c.dailyMinutes ?? 1) ? 'done' : minutes > 0 ? 'some' : 'none'; }
    else if (ticks) hit = counts(date) && checks.has(date) ? 'done' : 'none';
    else if (sums.get(date)) { hit = 'done'; count = sums.get(date); }
    const mark: DayMark = hit === 'done' || hit === 'some' ? hit : date > today ? 'future' : inPause(c, date) ? 'paused' : c.restWeekdays.includes(weekday(date)) ? 'rest' : 'none';
    return { date, mark, ...(minutes !== undefined ? { minutes } : {}), ...(count !== undefined ? { count } : {}) };
  });
  const isDays = perDay || ticks;
  let value = 0, best: number | undefined, completedOn: LocalDate | null = null;
  const reach = (v: number, d: LocalDate) => { if (!completedOn && v >= c.target) completedOn = d; };
  if (c.metric === 'streak') {
    let run = 0; best = 0;
    // azi neîmplinit încă, pauzele și zilele libere nu rup seria
    for (const d of days) { if (d.date > today || (stop && d.date > stop)) break; if (d.mark === 'done') { run++; best = Math.max(best, run); reach(run, d.date); } else if (d.mark !== 'rest' && d.mark !== 'paused' && d.date !== today) run = 0; }
    value = best >= c.target ? best : run;
  } else if (c.metric === 'check_ins' && c.cadence === 'weekly') {
    for (let i = 0; i < days.length; i += 7) { const wk = days.slice(i, i + 7).filter((d) => d.mark === 'done'); if (wk.length >= (c.perWeek ?? 1)) { value++; reach(value, wk[(c.perWeek ?? 1) - 1].date); } }
  } else for (const d of days) { const n = isDays ? Number(d.mark === 'done') : (d.count ?? 0); if (n) { value += n; reach(value, d.date); } }
  const unit = unitOf(c, c.target);
  const minToday = perDay && counts(today) ? (days.find((d) => d.date === today)?.minutes ?? 0) : null;
  const complete = value >= c.target;
  const state = complete ? 'complete' : c.status === 'ended' ? 'ended' : today < c.startDate ? 'upcoming' : inPause(c, today) ? 'paused' : today > end ? 'finished' : 'active';
  const left = Math.max(0, c.target - value);
  const need = complete ? 'Ai împlinit-o.' : state === 'finished' || state === 'ended' ? `Ai ajuns la ${value} din ${c.target}.`
    : c.metric === 'streak' ? `Mai ai nevoie de ${left} ${left === 1 ? 'zi' : 'zile'} la rând.`
    : `Mai ai nevoie de ${left} ${isDays && c.cadence !== 'weekly' ? (left === 1 ? 'zi activă' : 'zile active') : unitOf(c, left)}.`;
  return { value, target: c.target, fraction: Math.min(1, value / Math.max(1, c.target)), end, days, state, unit, today: minToday != null ? `Azi: ${minToday}/${c.dailyMinutes} minute` : null, ...(best !== undefined ? { best } : {}), need, completedOn };
}

/* ---------- Regula, în cuvinte ---------- */

export const TYPE_RO: Record<MovementType, string> = { strength: 'forță', pilates: 'pilates', cardio: 'cardio', stretching: 'stretching', mobility: 'mobilitate', yoga: 'yoga', walking: 'mers', running: 'alergare', cycling: 'bicicletă', other: 'altele' };
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} sau ${xs.at(-1)}`);
/** Obiectivul exact, într-o propoziție. */
export function goalText(c: Omit<ChallengeDraft, 'title' | 'startDate'>): string {
  const types = typesOf(c), what = types ? list(types.map((t) => TYPE_RO[t])) : 'mișcare';
  const de = (n: number) => (n >= 20 || (n > 0 && n % 100 === 0) ? `${n} de` : String(n));
  const mins = c.manual ? 'O bifă pusă de tine' : `${de(c.dailyMinutes ?? 0)} ${c.dailyMinutes === 1 ? 'minut' : 'minute'} de ${what}`;
  if (c.metric === 'streak') return `${mins}, ${de(c.target)} ${unitOf(c, c.target)} la rând`;
  if (byDay(c.metric)) return `${mins} în ${de(c.target)} ${unitOf(c, c.target)} ${c.target === 1 ? '' : 'diferite'}`.trim();
  if (c.metric === 'total_minutes') return `${de(c.target)} minute de ${what}, adunate`;
  if (c.metric === 'workouts' || c.metric === 'strength_sessions') return `${de(c.target)} ${unitOf(c, c.target)}${types ? ` de ${what}` : ''}`;
  if (c.metric === 'machines_learned') return `${de(c.target)} ${unitOf(c, c.target)} folosite cu încredere`;
  if (c.metric === 'custom') return `${c.target} ${unitOf(c, c.target)}`;
  return c.cadence === 'weekly' ? `${c.perWeek} ${c.perWeek === 1 ? 'bifă' : 'bife'} pe săptămână, ${de(c.target)} ${unitOf(c, c.target)}` : `O bifă pe zi, ${de(c.target)} ${unitOf(c, c.target)}`;
}
/** Regulile complete, pentru rezumatul de dinainte de salvare și pentru detalii. */
export function rules(c: Omit<ChallengeDraft, 'title' | 'startDate'>): string[] {
  const out: string[] = [];
  if (logsValues(c)) out.push('Progresul îl notezi tu. Activitățile din Movement nu se adaugă singure.');
  else if (ticksDays(c)) out.push('Bifezi tu zilele, din detaliile provocării.');
  else if (byDay(c.metric)) out.push(`O zi contează de la ${c.dailyMinutes} minute, o singură dată. Mai multe activități din aceeași zi se adună, iar timpul suprapus nu se dublează.`);
  else if (c.metric === 'total_minutes') out.push('Se adună minutele activităților și antrenamentelor încheiate. Timpul suprapus nu se dublează.');
  else if (c.metric === 'machines_learned') out.push('Se numără aparatele marcate „Îl folosesc cu încredere” în Gym Confidence, în perioada asta.');
  else out.push('Se numără sesiunile încheiate complet. Cele parțiale nu intră.');
  if (c.metric === 'streak') out.push('O zi ratată reia seria de la zero. Ziua de azi, pauzele și zilele libere nu o rup.');
  if (c.restWeekdays.length) out.push(`Zile libere: ${c.restWeekdays.map((d) => ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'][d]).join(', ')}.`);
  out.push('Pauzele prelungesc perioada cu zilele lor.');
  return out;
}

/* ---------- Acțiuni ---------- */

const clean = (d: ChallengeDraft): ChallengeDraft => {
  const manual = d.metric === 'custom' || (!!d.manual && d.metric !== 'machines_learned');
  return {
    ...d, title: d.title.trim(), manual, dailyMinutes: byDay(d.metric) && !manual ? d.dailyMinutes : null, cadence: d.metric === 'check_ins' ? (d.cadence ?? 'daily') : null, perWeek: d.metric === 'check_ins' && d.cadence === 'weekly' ? d.perWeek : null,
    types: d.types?.length && !manual && d.metric !== 'machines_learned' ? d.types : null, unitLabel: d.metric === 'custom' ? d.unitLabel?.trim() || null : null, templateId: d.templateId ?? null,
  };
};
/** Cum ar arăta progresul deja adunat cu regulile noi (fără să salveze ceva). */
export const previewRules = (c: MovementChallenge, d: ChallengeDraft, workouts: Workout[], mset: MovementSettings | null, today: LocalDate) => challengeProgress({ ...c, ...clean(d) }, workouts, mset, today);

export async function saveChallenge(store: Store, d: ChallengeDraft, id?: string) {
  const c = clean(d), err = validateChallenge(c);
  if (err) throw new Error(err);
  if (id) { await store.commit({ actor: 'user', kind: 'movement.challenge', description: `Provocare modificată: ${c.title}`, ops: [{ type: 'patch', collection: 'movementChallenges', id, changes: c }] }); return id; }
  const rec: MovementChallenge = { ...store.base('manual'), ...c, pauses: [], status: 'active', endedOn: null, checkIns: [], entries: [] };
  await store.commit({ actor: 'user', kind: 'movement.challenge', description: `Provocare nouă: ${c.title}`, ops: [{ type: 'put', collection: 'movementChallenges', record: rec }] });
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
export function addEntry(store: Store, c: MovementChallenge, date: LocalDate, value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 100000) return Promise.reject(new Error('Scrie un număr întreg, cel puțin 1.'));
  return patch(store, c, { entries: [...(c.entries ?? []), { id: newId(), date, value }].sort((a, b) => a.date.localeCompare(b.date)) }, `${c.title}: +${value}`);
}
export const removeEntry = (store: Store, c: MovementChallenge, id: ID) => patch(store, c, { entries: (c.entries ?? []).filter((e) => e.id !== id) }, `${c.title}: înregistrare ștearsă`);
/** Aceleași reguli, de la zero, din ziua aleasă. Provocarea veche rămâne în istoric. */
export async function restartChallenge(store: Store, c: MovementChallenge, today: LocalDate) {
  const { id: _i, createdAt: _c, updatedAt: _u, version: _v, deletedAt: _d, ...rest } = c;
  const rec: MovementChallenge = { ...rest, ...store.base('manual'), startDate: today, pauses: [], status: 'active', endedOn: null, checkIns: [], entries: [] };
  await store.commit({ actor: 'user', kind: 'movement.challenge', description: `Provocare reîncepută: ${c.title}`, ops: [...(c.status === 'active' ? [{ type: 'patch' as const, collection: 'movementChallenges' as const, id: c.id, changes: { status: 'ended', endedOn: today } }] : []), { type: 'put', collection: 'movementChallenges', record: rec }] });
  return rec.id;
}
export const deleteChallenge = (store: Store, c: MovementChallenge) => store.commit({ actor: 'user', kind: 'movement.challenge', description: `Provocare ștearsă: ${c.title}`, ops: [{ type: 'delete', collection: 'movementChallenges', id: c.id }] });
