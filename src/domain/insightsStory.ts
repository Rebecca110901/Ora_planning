/**
 * Insights ca poveste: săptămână, lună, an. Totul pornește din fapte pe zile (`dayFacts`), calculate o singură dată.
 *  - „înregistrat” = măsurat (cronometru, durată confirmată, antrenamente, lectură); nu se amestecă niciodată cu planul;
 *  - „din program” = durata din calendar a activităților finalizate și a evenimentelor deja trecute;
 *  - timpul suprapus se împarte egal între categorii, deci suma categoriilor = timpul real, o singură dată;
 *  - zilele viitoare nu intră în nicio medie. Ciclul și banii nu apar aici.
 */
import type { ActionLogEntry } from '@/data/store';
import { dayState, habitStart, isPaused, type DayState } from './habits';
import type { InsightData, PeriodKind, Range } from './insights';
import { effectiveMinutes } from './movementMinutes';
import { personalRecords, type MovementData } from './movement';
import { stats as readingStats, type ReadingData } from './reading';
import { addDays, dayRange, toLocalDate, weekday } from './time';
import type { FocusSession, Goal, Habit, HabitLog, ID, LocalDate, Project, Task, Workout } from './types';

export interface StoryData extends InsightData {
  focusSessions: FocusSession[];
  workouts: Workout[];
  reading: ReadingData;
  /** jurnalul de acțiuni: de aici se află ziua în care un obiectiv sau proiect a fost încheiat */
  log?: ActionLogEntry[];
}

/** id de categorie, '' = fără categorie, sau unul dintre grupurile fără categorie proprie */
export type TimeKey = string;
export const MOVE = '@move', READ = '@read';

export interface DayFacts {
  date: LocalDate;
  future: boolean;
  /** sarcini programate în ziua asta (finalizate sau nu) */
  planned: number;
  /** activități finalizate: sarcini + antrenamente notate separat */
  done: number;
  habitsDone: number;
  pages: number;
  /** tot ce e în calendar, pe categorii (și viitor) */
  plan: Map<TimeKey, number>;
  /** din program: finalizate + evenimente trecute */
  program: Map<TimeKey, number>;
  recorded: Map<TimeKey, number>;
}

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);
export const sumOf = (m: Map<TimeKey, number>) => [...m.values()].reduce((s, x) => s + x, 0);
const add = (m: Map<TimeKey, number>, k: TimeKey, n: number) => m.set(k, (m.get(k) ?? 0) + n);

/** Minutele fiecărei categorii; unde se suprapun mai multe, timpul se împarte egal (suma = reuniunea intervalelor). */
export function splitMinutes(xs: { key: TimeKey; start: number; end: number }[]): Map<TimeKey, number> {
  const out = new Map<TimeKey, number>();
  const cuts = [...new Set(xs.flatMap((x) => [x.start, x.end]))].sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const keys = new Set(xs.filter((x) => x.start <= cuts[i] && x.end >= cuts[i + 1]).map((x) => x.key));
    for (const k of keys) add(out, k, (cuts[i + 1] - cuts[i]) / 60000 / keys.size);
  }
  return out;
}

type LogIndex = Map<string, HabitLog>;
const indexLogs = (logs: HabitLog[]): LogIndex => new Map(live(logs).map((l) => [`${l.habitId}|${l.date}`, l]));
function stateOn(h: Habit, date: LocalDate, idx: LogIndex, today: LocalDate): DayState {
  const l = idx.get(`${h.id}|${date}`);
  return dayState(h, date, l ? [l] : [], today);
}

export function dayFacts(d: StoryData, from: LocalDate, to: LocalDate, now: Date): Map<LocalDate, DayFacts> {
  const tz = d.profile.timezone, today = toLocalDate(now, tz), at = now.getTime();
  const out = new Map<LocalDate, DayFacts>();
  const plan = new Map<LocalDate, { key: TimeKey; start: number; end: number; real: boolean }[]>();
  for (let x = from; x <= to; x = addDays(x, 1)) out.set(x, { date: x, future: x > today, planned: 0, done: 0, habitsDone: 0, pages: 0, plan: new Map(), program: new Map(), recorded: new Map() });
  const cats = new Set(live(d.categories).map((c) => c.id));
  const keyOf = (t: Task): TimeKey => (t.categoryId && cats.has(t.categoryId) ? t.categoryId : '');

  const tasks = live(d.tasks).filter((t) => !['cancelled', 'skipped'].includes(t.status));
  const workouts = live(d.workouts).filter((w) => w.status === 'done');
  const taskOf = (w: Workout) => tasks.find((t) => !t.virtual && ((!!w.plannedSessionId && t.movementSessionId === w.plannedSessionId) || (!!w.planKey && t.workoutKey === w.planKey)));
  /** sarcini a căror durată vine din antrenament, ca să nu se numere de două ori */
  const timedByWorkout = new Map<ID, number>();

  for (const t of tasks) {
    const day = t.start ? toLocalDate(t.start, tz) : t.allDayDate;
    const f = day ? out.get(day) : undefined;
    if (f && t.kind === 'task') { f.planned++; if (t.status === 'done') f.done++; }
    if (!t.start || !t.end) continue;
    const s = Date.parse(t.start), e = Date.parse(t.end);
    for (let x = day!; x <= to; x = addDays(x, 1)) {
      const [a, b] = dayRange(x, tz).map((v) => v.getTime());
      if (a >= e) break;
      if (!out.has(x)) continue;
      const list = plan.get(x) ?? [];
      list.push({ key: keyOf(t), start: Math.max(s, a), end: Math.min(e, b), real: t.status === 'done' || (t.kind === 'event' && s < at) });
      plan.set(x, list);
    }
  }
  for (const [x, list] of plan) {
    const f = out.get(x)!;
    f.plan = splitMinutes(list);
    f.program = splitMinutes(list.filter((i) => i.real).map((i) => ({ ...i, end: Math.min(i.end, Math.max(at, i.start)) })).filter((i) => i.end > i.start));
  }

  const eff = effectiveMinutes(workouts);
  for (const w of workouts) {
    const t = taskOf(w), f = out.get(w.date);
    const measured = w.minutes && !w.fromTask ? (eff.get(w.id) ?? w.minutes) : 0; // bifat din Planner = durată estimată, nu măsurată
    if (t && measured) timedByWorkout.set(t.id, measured);
    if (!f) continue;
    if (!t || t.status !== 'done') { f.done++; if (!t) f.planned++; }
    if (measured) add(f.recorded, MOVE, measured);
  }
  const focus = new Map<ID, FocusSession[]>();
  for (const s of live(d.focusSessions)) if (s.endedAt) focus.set(s.taskId, [...(focus.get(s.taskId) ?? []), s]);
  for (const t of tasks) {
    if (t.virtual || !t.actualMinutes || timedByWorkout.has(t.id)) continue;
    const own = (focus.get(t.id) ?? []).map((s) => ({ day: toLocalDate(s.startedAt, tz), min: Math.max(0, Math.round((Date.parse(s.endedAt!) - Date.parse(s.startedAt) - s.pausedMs) / 60000)) }));
    const timed = own.reduce((n, x) => n + x.min, 0);
    const day = t.start ? toLocalDate(t.start, tz) : t.allDayDate;
    // durata corectată de mână în jos contează ea, pe ziua activității
    const parts = timed <= t.actualMinutes ? [...own, { day: day ?? own[0]?.day, min: t.actualMinutes - timed }] : [{ day: day ?? own[0]?.day, min: t.actualMinutes }];
    for (const p of parts) { const f = p.day && p.min ? out.get(p.day) : undefined; if (f) add(f.recorded, keyOf(t), p.min); }
  }

  for (const s of d.reading.sessions) {
    const f = out.get(s.date);
    if (!f || !d.reading.books.some((b) => b.id === s.bookId)) continue;
    f.pages += Math.max(0, s.toPage - s.fromPage);
    if (s.minutes) add(f.recorded, READ, s.minutes);
  }
  const habits = new Set(live(d.habits).map((h) => h.id));
  const idx = indexLogs(d.habitLogs);
  for (const h of live(d.habits)) for (const l of idx.values()) if (l.habitId === h.id && habits.has(h.id)) { const f = out.get(l.date); if (f && !f.future && stateOn(h, l.date, idx, today) === 'done') f.habitsDone++; }
  return out;
}

export const isActive = (f: DayFacts) => f.done > 0 || f.habitsDone > 0 || f.pages > 0 || sumOf(f.recorded) > 0;
/** intensitatea unei zile: activități finalizate + obiceiuri împlinite */
export const score = (f: DayFacts) => f.done + f.habitsDone;

/* ---------- Obiceiuri ---------- */

export interface HabitRow {
  habit: Habit;
  /** null = fără rezultate de judecat încă */
  consistency: number | null;
  done: number;
  /** de câte ori s-ar fi cerut, până azi (zile programate sau ori pe săptămână) */
  due: number;
  unlogged: number;
  perWeek: boolean;
}

/**
 * Consecvența după frecvența programată. Zilnic / anumite zile: zile reușite ÷ zile cu rezultat cunoscut (ca în My Habits).
 * De N ori pe săptămână: media săptămânilor încheiate în interval; săptămâna în curs contează doar dacă ținta e deja atinsă.
 */
export function habitRows(d: StoryData, from: LocalDate, to: LocalDate, today: LocalDate): HabitRow[] {
  const idx = indexLogs(d.habitLogs);
  const wso = d.profile.weekStartsOn;
  return live(d.habits).filter((h) => habitStart(h) <= to).flatMap((h): HabitRow[] => {
    let end = to < today ? to : today;
    if (h.archived) {
      // arhivat: rămâne în perioadele în care a fost folosit, până la ultima înregistrare
      const last = [...idx.values()].filter((l) => l.habitId === h.id).map((l) => l.date).sort().pop();
      if (!last || last < from) return [];
      if (last < end) end = last;
    }
    let done = 0, known = 0, unlogged = 0;
    for (let x = from; x <= end; x = addDays(x, 1)) {
      const st = stateOn(h, x, idx, today);
      if (st === 'done') { done++; known++; } else if (st === 'partial' || st === 'missed') known++; else if (st === 'unlogged') unlogged++;
    }
    if (h.frequency.kind !== 'per_week') return [{ habit: h, consistency: known ? done / known : null, done, due: known + unlogged, unlogged, perWeek: false }];
    const times = h.frequency.times;
    let weeks = 0, sum = 0, due = 0;
    const first = addDays(from, -((weekday(from) - wso + 7) % 7));
    for (let w = first; w <= end; w = addDays(w, 7)) {
      const last = addDays(w, 6);
      if (last > to) break; // săptămâna ține de luna în care se încheie
      const days = Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((x) => x >= habitStart(h) && !isPaused(h, x));
      if (!days.length) continue;
      const goal = Math.min(times, days.length);
      const n = days.filter((x) => x <= end && (idx.get(`${h.id}|${x}`)?.value ?? 0) > 0).length;
      due += goal;
      if (last >= today && n < goal) continue;
      weeks++; sum += Math.min(1, n / goal);
    }
    return [{ habit: h, consistency: weeks ? sum / weeks : null, done, due, unlogged: 0, perWeek: true }];
  }).sort((a, b) => (a.habit.order ?? 0) - (b.habit.order ?? 0) || a.habit.createdAt.localeCompare(b.habit.createdAt));
}

export function averageConsistency(rows: HabitRow[]): number | null {
  const xs = rows.filter((r) => r.consistency != null);
  return xs.length ? xs.reduce((s, r) => s + r.consistency!, 0) / xs.length : null;
}

/** Starea fiecărei zile din săptămână, pentru tabelul Habit Rhythm. */
export function habitWeek(d: StoryData, h: Habit, from: LocalDate, today: LocalDate): { date: LocalDate; state: DayState }[] {
  const idx = indexLogs(d.habitLogs.filter((l) => l.habitId === h.id));
  return Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((date) => ({ date, state: stateOn(h, date, idx, today) }));
}

/* ---------- Totaluri și comparații ---------- */

export interface Totals {
  done: number; planned: number; recorded: number; program: number; pages: number; books: number; activeDays: number; days: number;
  consistency: number | null; rows: HabitRow[];
  programBy: { key: TimeKey; minutes: number }[];
  recordedBy: { key: TimeKey; minutes: number }[];
}

export function totals(d: StoryData, facts: Map<LocalDate, DayFacts>, from: LocalDate, to: LocalDate, today: LocalDate): Totals {
  const fs = [...facts.values()].filter((f) => f.date >= from && f.date <= to && !f.future);
  const merge = (k: 'program' | 'recorded') => {
    const m = new Map<TimeKey, number>();
    for (const f of fs) for (const [key, n] of f[k]) add(m, key, n);
    return [...m].map(([key, n]) => ({ key, minutes: Math.round(n) })).filter((x) => x.minutes > 0).sort((a, b) => b.minutes - a.minutes);
  };
  const end = to < today ? to : today;
  const r = readingStats(d.reading, { from, to: end });
  const rows = from <= today ? habitRows(d, from, to, today) : [];
  const sum = (fn: (f: DayFacts) => number) => fs.reduce((s, f) => s + fn(f), 0);
  return {
    done: sum((f) => f.done), planned: sum((f) => f.planned), recorded: Math.round(sum((f) => sumOf(f.recorded))), program: Math.round(sum((f) => sumOf(f.program))),
    pages: r.pages, books: r.finishedCount, activeDays: fs.filter(isActive).length, days: fs.length,
    consistency: averageConsistency(rows), rows, programBy: merge('program'), recordedBy: merge('recorded'),
  };
}

/**
 * Cu ce se compară perioada: întreagă cu întreagă; una în curs, doar cu la fel de multe zile din cea dinainte.
 * null = prea puține zile (sub 3) de o parte sau de alta.
 */
export function comparison(d: StoryData, facts: Map<LocalDate, DayFacts>, range: Range, prev: Range, today: LocalDate): { totals: Totals; partial: boolean } | null {
  if (today < range.from) return null;
  const partial = today < range.to;
  const n = partial ? Math.round((Date.parse(today) - Date.parse(range.from)) / 86400000) + 1 : null;
  if (n != null && n < 3) return null;
  const cut = n == null ? prev.to : addDays(prev.from, n - 1);
  const t = totals(d, facts, prev.from, cut < prev.to ? cut : prev.to, today);
  return t.activeDays >= 3 ? { totals: t, partial } : null;
}

/* ---------- Momente ---------- */

export type MomentKind = 'goal' | 'project' | 'step' | 'book' | 'record' | 'streak' | 'saving' | 'day' | 'pages';
export interface Moment { id: string; date: LocalDate; kind: MomentKind; title: string; note: string; href?: string }

function doneOn(x: Goal | Project, collection: 'goals' | 'projects', d: StoryData): LocalDate {
  const e = (d.log ?? []).filter((l) => !l.undoneBy).flatMap((l) => l.changes.map((c) => ({ at: l.at, c })))
    .filter(({ c }) => c.collection === collection && c.id === x.id && (c.after as Goal | null)?.status === 'done' && (c.before as Goal | null)?.status !== 'done').pop();
  return toLocalDate(e?.at ?? x.updatedAt, d.profile.timezone);
}

const kg = (n: number) => `${String(n).replace('.', ',')} kg`;

/** Realizările dintr-un interval, doar din date existente. `daily` adaugă ziua cea mai plină și ziua cu cele mai multe pagini. */
export function moments(d: StoryData, facts: Map<LocalDate, DayFacts>, from: LocalDate, to: LocalDate, today: LocalDate, daily = true): Moment[] {
  const end = to < today ? to : today;
  const inside = (x?: LocalDate | null) => !!x && x >= from && x <= end;
  const out: Moment[] = [];
  const tz = d.profile.timezone;
  for (const g of live(d.goals)) {
    if (g.status === 'done') { const on = doneOn(g, 'goals', d); if (inside(on)) out.push({ id: `g${g.id}`, date: on, kind: 'goal', title: g.title, note: 'Obiectiv atins', href: `/goals/${g.id}` }); }
    for (const c of g.checkpoints ?? []) if (c.done && c.doneAt && inside(toLocalDate(c.doneAt, tz))) out.push({ id: `c${c.id}`, date: toLocalDate(c.doneAt, tz), kind: 'step', title: c.title, note: `Etapă din ${g.title}`, href: `/goals/${g.id}` });
  }
  for (const p of live(d.projects)) if (p.status === 'done') { const on = doneOn(p, 'projects', d); if (inside(on)) out.push({ id: `p${p.id}`, date: on, kind: 'project', title: p.title, note: 'Proiect încheiat', href: `/projects/${p.id}` }); }
  for (const b of d.reading.books) if (b.status === 'finished' && inside(b.finishedOn)) out.push({ id: `b${b.id}`, date: b.finishedOn!, kind: 'book', title: b.title, note: b.author ? `Carte terminată · ${b.author}` : 'Carte terminată', href: `/reading/book/${b.id}` });
  for (const g of live(d.savingGoals)) {
    let sum = 0;
    const hit = [...(g.contributions ?? [])].sort((a, b) => a.date.localeCompare(b.date)).find((c) => { const before = sum; sum += c.amountMinor; return before < g.targetMinor && sum >= g.targetMinor; });
    if (hit && inside(hit.date) && sum >= g.targetMinor) out.push({ id: `s${g.id}`, date: hit.date, kind: 'saving', title: g.title, note: 'Economii: ținta e atinsă' });
  }
  // recorduri personale: doar dacă exista un rezultat anterior de depășit
  const at = (test: (x: LocalDate) => boolean) => personalRecords({ workouts: live(d.workouts).filter((w) => test(w.date)) } as MovementData);
  const before = at((x) => x < from);
  for (const [k, r] of at((x) => x <= end)) {
    const old = before.get(k);
    if (!old || !inside(r.date)) continue;
    const weight = r.weight && r.weight > (old.weight ?? 0);
    out.push({ id: `r${k}`, date: r.date, kind: 'record', title: r.name, note: weight ? `Record: ${kg(r.weight!)}${old.weight ? `, de la ${kg(old.weight)}` : ''}` : `Record: ${r.reps} repetări${r.weight ? ` cu ${kg(r.weight)}` : ''}, de la ${old.reps ?? 0}` });
  }
  const idx = indexLogs(d.habitLogs);
  for (const h of live(d.habits)) {
    if (h.frequency.kind === 'per_week') continue;
    let run = 0, old = 0, best = 0, on = '';
    for (let x = habitStart(h); x <= end; x = addDays(x, 1)) {
      const st = stateOn(h, x, idx, today);
      if (st === 'done') run++; else if (!['pending', 'paused', 'not_scheduled', 'before_start'].includes(st)) run = 0;
      if (x < from) old = Math.max(old, run); else if (run > best) { best = run; on = x; }
    }
    if (best >= 7 && best > old) out.push({ id: `h${h.id}`, date: on, kind: 'streak', title: h.title, note: `${best} zile la rând, cea mai lungă serie` });
  }
  if (daily) {
    const fs = [...facts.values()].filter((f) => inside(f.date));
    const top = [...fs].sort((a, b) => b.done - a.done)[0];
    if (top && top.done >= 3) out.push({ id: 'day', date: top.date, kind: 'day', title: 'Cea mai plină zi', note: `${top.done} activități finalizate` });
    const read = [...fs].sort((a, b) => b.pages - a.pages)[0];
    if (read && read.pages >= 20) out.push({ id: 'pages', date: read.date, kind: 'pages', title: 'Ziua cu cele mai multe pagini', note: `${read.pages} de pagini` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/* ---------- An ---------- */

export interface Chapter { month: number; from: LocalDate; to: LocalDate; state: 'past' | 'current' | 'future'; done: number; consistency: number | null; activeDays: number; empty: boolean }

export function chapters(d: StoryData, facts: Map<LocalDate, DayFacts>, year: number, today: LocalDate): Chapter[] {
  return Array.from({ length: 12 }, (_, i) => {
    const from = `${year}-${String(i + 1).padStart(2, '0')}-01`;
    const to = addDays(i === 11 ? `${year + 1}-01-01` : `${year}-${String(i + 2).padStart(2, '0')}-01`, -1);
    const state = from > today ? 'future' : to < today ? 'past' : 'current';
    if (state === 'future') return { month: i + 1, from, to, state, done: 0, consistency: null, activeDays: 0, empty: true };
    const fs = [...facts.values()].filter((f) => f.date >= from && f.date <= to && !f.future);
    const activeDays = fs.filter(isActive).length;
    return { month: i + 1, from, to, state, done: fs.reduce((s, f) => s + f.done, 0), consistency: averageConsistency(habitRows(d, from, to, today)), activeDays, empty: activeDays === 0 };
  });
}

/** Momentele anului: lună de lună, apoi un singur rând pentru fiecare serie sau exercițiu (ultimul, cel mai bun). */
export function yearMoments(d: StoryData, facts: Map<LocalDate, DayFacts>, year: number, today: LocalDate): Moment[] {
  const m = new Map<string, Moment>();
  for (let i = 1; i <= 12; i++) {
    const from = `${year}-${String(i).padStart(2, '0')}-01`;
    if (from > today) break;
    for (const x of moments(d, facts, from, addDays(i === 12 ? `${year + 1}-01-01` : `${year}-${String(i + 1).padStart(2, '0')}-01`, -1), today, false)) m.set(x.id, x);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/* ---------- Rezumatul pentru Milo ---------- */

export type AiAccess = Record<string, boolean | undefined> | undefined;

/** Doar cifre deja calculate; fără bani și ciclu, iar modulele la care Milo nu are acces lipsesc. */
export function storySummary(d: StoryData, kind: PeriodKind, range: Range, t: Totals, cmp: ReturnType<typeof comparison>, ms: Moment[], today: LocalDate, access: AiAccess, chs: Chapter[] = []): string {
  const ok = (m: string) => access?.[m] !== false;
  const p = (x: number | null) => (x == null ? 'fără date' : `${Math.round(x * 100)}%`);
  const h = (m: number) => `${Math.round(m / 6) / 10}h`;
  const name = (k: TimeKey) => (k === MOVE ? 'mișcare' : k === READ ? 'lectură' : d.categories.find((c) => c.id === k)?.name ?? 'fără categorie');
  const by = (xs: Totals['programBy']) => xs.filter((x) => (x.key !== MOVE || ok('movement')) && (x.key !== READ || ok('reading'))).slice(0, 5).map((x) => `${name(x.key)} ${h(x.minutes)}`).join(', ') || '—';
  const allowed = ms.filter((m) => (m.kind === 'book' || m.kind === 'pages' ? ok('reading') : m.kind === 'record' ? ok('movement') : m.kind === 'streak' ? ok('habits') : m.kind === 'goal' || m.kind === 'step' ? ok('goals') : m.kind === 'project' ? ok('projects') : m.kind !== 'saving'));
  const recorded = t.recordedBy.filter((x) => (x.key !== MOVE || ok('movement')) && (x.key !== READ || ok('reading')));
  return [
    `INTERVAL: ${range.from} – ${range.to}${today < range.to ? ` (în curs, până la ${today})` : ' (încheiat)'}. Zile cu activitate: ${t.activeDays} din ${t.days}.`,
    `Activități finalizate: ${t.done} din ${t.planned} programate până acum${cmp ? ` (${cmp.partial ? 'aceeași parte a perioadei dinainte' : 'perioada dinainte'}: ${cmp.totals.done})` : ''}.`,
    `Timp din program (finalizate și evenimente trecute): ${h(t.program)} — ${by(t.programBy)}.`,
    `Timp măsurat efectiv: ${recorded.length ? `${h(recorded.reduce((s, x) => s + x.minutes, 0))} — ${by(recorded)}` : 'nicio durată înregistrată (nu înseamnă că nu a lucrat)'}.`,
    ok('habits') ? `Obiceiuri: consecvență medie ${p(t.consistency)}${cmp && cmp.totals.consistency != null ? ` (înainte ${p(cmp.totals.consistency)})` : ''}; ${t.rows.map((r) => `${r.habit.title} ${p(r.consistency)}${r.unlogged ? ` (${r.unlogged} zile neînregistrate)` : ''}`).join('; ') || 'niciunul'}.` : '',
    ok('reading') ? `Lectură: ${t.pages} pagini, ${t.books} cărți terminate.` : '',
    chs.length ? `Pe luni: ${chs.filter((c) => c.state !== 'future' && !c.empty).map((c) => `luna ${c.month}: ${c.done} activități${ok('habits') ? `, consecvență ${p(c.consistency)}` : ''}`).join('; ') || '—'}.` : '',
    `Realizări: ${allowed.slice(-14).map((m) => `${m.title} (${m.note}, ${m.date})`).join('; ') || 'niciuna înregistrată'}.`,
  ].filter(Boolean).join('\n');
}

export const STORY_INSTRUCTION: Record<'week' | 'month' | 'year', string> = {
  week: 'Scrie „A little note”: 2–3 propoziții calde despre săptămâna asta, pornind de la un lucru concret din rezumat, cu cel mult o sugestie blândă.',
  month: 'Scrie reflecția lunii: 3–5 propoziții despre consecvență, echilibrul dintre domenii și evoluție (compară doar dacă rezumatul are perioada dinainte).',
  year: 'Scrie „A letter”: o scrisoare personală de 6–9 propoziții, în 2–3 paragrafe, care începe cu numele ei și povestește anul pornind de la realizările și lunile din rezumat. Încheie cu „Cu drag, Milo”. Dacă anul e la început sau are puține date, scrie mai scurt și spune asta firesc.',
};
