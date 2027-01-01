/**
 * Parallel Activities — „timpul ocupat nu înseamnă neapărat timp indisponibil”.
 *
 * Două activități care se suprapun pot fi:
 *  - în paralel (`parallel`): le faci pe amândouă deodată, cu importanță egală → carduri stivuite;
 *  - în interiorul alteia (`nested`): una secundară, integrată în cardul celei principale
 *    (ca suplimentele în timpul programului) — fiecare rămâne independentă (bifă, editare, mutare);
 *  - conflict păstrat (`conflict`): confirmat de tine, dar rămâne marcat;
 *  - neconfirmate: simultane, fără avertisment, până alegi ce sunt.
 *
 * Relația se memorează (colecția `overlapLinks`), deci aceeași suprapunere nu se mai confirmă.
 * La activitățile recurente se poate aplica doar pentru o zi sau pentru toate aparițiile viitoare.
 */
import type { ActionLogEntry, Actor, Op, Store } from '@/data/store';
import { storeCalendar } from './dayType';
import { tasksWithOccurrences } from './recurrence';
import { toLocalDate } from './time';
import type { ID, LocalDate, OverlapLink, OverlapMode, Task } from './types';

const DAY_INACTIVE = ['cancelled', 'skipped'];

/** Referința stabilă a unei activități: seria (dacă e recurentă — și după ce o apariție devine reală) sau id-ul. */
export function refOf(t: Task): string {
  return t.recurrenceId ? `r:${t.recurrenceId}` : `t:${t.id}`;
}

const scheduled = (t: Task) => !!t.start && !!t.end && !t.deletedAt && !DAY_INACTIVE.includes(t.status);
const span = (t: Task) => ({ s: Date.parse(t.start!), e: Date.parse(t.end!) });

export function overlapMinutes(a: Task, b: Task): number {
  if (!scheduled(a) || !scheduled(b)) return 0;
  const x = span(a), y = span(b);
  return Math.max(0, Math.round((Math.min(x.e, y.e) - Math.max(x.s, y.s)) / 60000));
}

/** Activitatea care o cuprinde complet pe cealaltă (cea mai lungă câștigă; la egalitate, prima). */
export function containerOf(a: Task, b: Task): Task | null {
  if (!scheduled(a) || !scheduled(b)) return null;
  const x = span(a), y = span(b);
  const aHoldsB = x.s <= y.s && x.e >= y.e;
  const bHoldsA = y.s <= x.s && y.e >= x.e;
  if (aHoldsB && bHoldsA) return a;
  return aHoldsB ? a : bHoldsA ? b : null;
}

/**
 * Integrare implicită, fără confirmare (comportamentul existent pentru suplimente):
 * o doză din Wellness sau o activitate scurtă cuprinsă într-una mult mai lungă (≤ 15 min într-una de cel puțin o oră;
 * ≤ 30 min într-una de cel puțin 6× mai lungă).
 */
export function implicitContainer(a: Task, b: Task): Task | null {
  const c = containerOf(a, b);
  if (!c) return null;
  const inner = c === a ? b : a;
  const dc = span(c).e - span(c).s, di = span(inner).e - span(inner).s;
  if (inner.wellnessKey?.startsWith('dose|')) return c;
  if (di <= 15 * 60000 && dc >= 60 * 60000 && dc >= 3 * di) return c;
  if (di <= 30 * 60000 && dc >= 6 * di) return c;
  return null;
}

export interface Relation {
  mode: OverlapMode;
  /** pentru `nested`: id-ul activității principale */
  primaryId?: ID;
  link?: OverlapLink;
  implicit?: boolean;
}

/** Legătura memorată pentru o pereche, într-o zi (cea „doar azi” are prioritate față de cea pentru serie). */
export function findLink(a: Task, b: Task, date: LocalDate, links: OverlapLink[]): OverlapLink | undefined {
  const ra = refOf(a), rb = refOf(b);
  if (ra === rb) return undefined;
  let series: OverlapLink | undefined;
  for (const l of links) {
    if (l.deletedAt) continue;
    if (!((l.a === ra && l.b === rb) || (l.a === rb && l.b === ra))) continue;
    if (l.date) { if (l.date === date) return l; continue; }
    if (l.from && l.from > date) continue;
    if (!series || (l.from ?? '') > (series.from ?? '')) series = l;
  }
  return series;
}

export function relationBetween(a: Task, b: Task, date: LocalDate, links: OverlapLink[]): Relation | null {
  const link = findLink(a, b, date, links);
  if (link) {
    if (link.mode !== 'nested') return { mode: link.mode, link };
    const primary = link.primary === refOf(a) ? a : link.primary === refOf(b) ? b : containerOf(a, b) ?? a;
    return { mode: 'nested', primaryId: primary.id, link };
  }
  const c = implicitContainer(a, b);
  return c ? { mode: 'nested', primaryId: c.id, implicit: true } : null;
}

export interface OverlapPair {
  a: Task;
  b: Task;
  minutes: number;
  /** `unconfirmed` = încă nu ai ales; se afișează ca simultane */
  mode: OverlapMode | 'unconfirmed';
  relation: Relation | null;
}

/** Toate perechile care se suprapun într-o zi (activitățile finalizate nu mai intră în conflicte). */
export function overlapPairs(tasks: Task[], date: LocalDate, tz: string, links: OverlapLink[], opts: { includeDone?: boolean } = {}): OverlapPair[] {
  const list = tasks
    .filter((t) => scheduled(t) && (opts.includeDone || t.status !== 'done') && toLocalDate(t.start!, tz) === date)
    .sort((x, y) => Date.parse(x.start!) - Date.parse(y.start!));
  const out: OverlapPair[] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length && Date.parse(list[j].start!) < Date.parse(list[i].end!); j++) {
      const minutes = overlapMinutes(list[i], list[j]);
      if (minutes <= 0) continue;
      const relation = relationBetween(list[i], list[j], date, links);
      out.push({ a: list[i], b: list[j], minutes, relation, mode: relation?.mode ?? 'unconfirmed' });
    }
  }
  return out;
}

/** Conflictele reale: doar cele pe care le-ai păstrat ca atare; simultan nu înseamnă automat conflict — pentru Today, notificări și Milo. */
export function unresolvedConflicts(tasks: Task[], tz: string, links: OverlapLink[]) {
  const days = new Set(tasks.filter(scheduled).map((t) => toLocalDate(t.start!, tz)));
  return [...days].flatMap((d) => overlapPairs(tasks, d, tz, links))
    .filter((p) => p.mode === 'conflict')
    .map((p) => ({ a: p.a.id, b: p.b.id, minutes: p.minutes }));
}

/** Ce a atins o acțiune (activități reale și serii) — ca să verificăm doar suprapunerile noi. */
export function affectedFromEntry(entry: ActionLogEntry): { taskIds: Set<ID>; recIds: Set<ID> } {
  const taskIds = new Set<ID>(), recIds = new Set<ID>();
  for (const c of entry.changes) {
    if (!c.after) continue;
    if (c.collection === 'tasks') taskIds.add(c.id);
    if (c.collection === 'recurrences' && !c.before) recIds.add(c.id);
    if (c.collection === 'recurrences' && c.before && JSON.stringify((c.before as { template?: unknown }).template) !== JSON.stringify((c.after as { template?: unknown }).template)) recIds.add(c.id);
  }
  return { taskIds, recIds };
}

/** Suprapunerile încă neconfirmate care implică activitățile atinse (în ziua dată). */
export function pendingOverlaps(store: Store, date: LocalDate, tz: string, affected: { taskIds: Set<ID>; recIds: Set<ID> }): OverlapPair[] {
  const tasks = tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), date, date, storeCalendar(store));
  const hit = (t: Task) => affected.taskIds.has(t.id) || (!!t.recurrenceId && affected.recIds.has(t.recurrenceId));
  return overlapPairs(tasks, date, tz, store.all('overlapLinks'))
    .filter((p) => p.mode === 'unconfirmed' && (hit(p.a) || hit(p.b)))
    // activitatea atinsă e mereu `a` (cea nouă / mutată)
    .map((p) => (hit(p.a) ? p : { ...p, a: p.b, b: p.a }));
}

/** Ziua în care o acțiune a programat ceva (pentru verificarea suprapunerilor). */
export function entryDates(entry: ActionLogEntry, tz: string): LocalDate[] {
  const out = new Set<LocalDate>();
  for (const c of entry.changes) {
    const r = c.after as (Task & { startDate?: LocalDate }) | null;
    if (!r) continue;
    if (c.collection === 'tasks' && r.start) out.add(toLocalDate(r.start, tz));
    if (c.collection === 'recurrences' && r.startDate) out.add(r.startDate);
  }
  return [...out];
}

export type RelationScope = 'day' | 'series';

/**
 * Operațiile care memorează relația dintre două activități.
 * - `day`: doar în ziua dată;  - `series`: toate aparițiile, începând cu ziua dată (dacă una e recurentă).
 * Înlocuiește o legătură anterioară cu același domeniu, fără să atingă celelalte zile.
 */
export function relationOps(store: Store, a: Task, b: Task, mode: OverlapMode, scope: RelationScope, date: LocalDate, primary?: Task | null): Op[] {
  const ra = refOf(a), rb = refOf(b);
  if (ra === rb) throw new Error('O activitate nu se poate suprapune cu ea însăși.');
  if (mode === 'nested') {
    const c = containerOf(a, b);
    if (!c) throw new Error('Intervalele nu permit integrarea: activitatea secundară trebuie să încapă în cea principală.');
    primary = primary ?? c;
    const inner = primary.id === a.id ? b : a;
    if (!containerOf(primary, inner) || containerOf(primary, inner)!.id !== primary.id) {
      throw new Error('Activitatea principală trebuie să o cuprindă pe cea secundară.');
    }
  }
  const recurring = !!(a.recurrenceId || b.recurrenceId);
  const dayOnly = recurring && scope === 'day';
  const ops: Op[] = [];
  for (const l of store.all('overlapLinks')) {
    const same = (l.a === ra && l.b === rb) || (l.a === rb && l.b === ra);
    if (!same) continue;
    const replaced = dayOnly
      ? l.date === date
      : !recurring
        ? true
        // „toate aparițiile viitoare”: înlocuiește legăturile de serie începute din ziua asta încolo și alegerea „doar azi” de azi;
        // seria mai veche rămâne valabilă pentru zilele trecute
        : l.date ? l.date === date : (l.from ?? '') >= date;
    if (replaced) ops.push({ type: 'delete', collection: 'overlapLinks', id: l.id });
  }
  const rec: OverlapLink = {
    ...store.base('manual'),
    a: ra, b: rb, mode,
    primary: mode === 'nested' ? refOf(primary!) : null,
    date: dayOnly ? date : null,
    from: recurring && !dayOnly ? date : null,
  };
  ops.push({ type: 'put', collection: 'overlapLinks', record: rec });
  return ops;
}

export const MODE_LABEL: Record<OverlapMode, string> = {
  parallel: 'În paralel',
  nested: 'În interiorul activității',
  conflict: 'Conflict păstrat',
};

export async function setRelation(store: Store, a: Task, b: Task, mode: OverlapMode, scope: RelationScope, date: LocalDate, primary?: Task | null, actor: Actor = 'user') {
  const ops = relationOps(store, a, b, mode, scope, date, primary);
  const what = mode === 'nested' ? `„${(primary ?? containerOf(a, b))?.id === a.id ? b.title : a.title}” în „${(primary ?? containerOf(a, b))!.title}”` : `„${a.title}” și „${b.title}”`;
  const tail = mode === 'parallel' ? 'în paralel' : mode === 'nested' ? '' : '— conflict păstrat';
  return store.commit({ actor, kind: 'overlap.set', description: `${what} ${tail}`.trim(), ops });
}

/** Renunță la relație (suprapunerea redevine neconfirmată). */
export async function clearRelation(store: Store, link: OverlapLink, actor: Actor = 'user') {
  return store.commit({ actor, kind: 'overlap.clear', description: 'Relație de suprapunere ștearsă', ops: [{ type: 'delete', collection: 'overlapLinks', id: link.id }] });
}
