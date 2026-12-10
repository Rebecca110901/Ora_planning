/**
 * Health Journey — checklist medical, programări și calendarul tratamentului.
 * Datele legate de tratament (finalul fierului, analizele la ~4 săptămâni după ultima doză, etapele D3)
 * se calculează din tratament până când pui tu o dată reală. Consultațiile rămân fără dată până le programezi.
 * Datele medicale rămân private: nu se trimit lui Milo și nu se partajează automat.
 */
import type { Op, Store } from '@/data/store';
import { scheduledDates } from './treatment';
import { addDays } from './time';
import type { DoseLog, HealthItem, LocalDate, LocalTime, Supplement } from './types';

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

export const DEFAULT_CHECKLIST: Pick<HealthItem, 'title' | 'kind' | 'auto' | 'order'>[] = [
  { title: 'Consult endocrinologic', kind: 'consult', auto: null, order: 1 },
  { title: 'Ecografie tiroidiană', kind: 'investigation', auto: null, order: 2 },
  { title: 'Consult alergologic', kind: 'consult', auto: null, order: 3 },
  { title: 'Finalizarea tratamentului cu fier', kind: 'milestone', auto: 'iron_end', order: 4 },
  { title: 'Finalizarea primei etape cu vitamina D', kind: 'milestone', auto: 'd3_end', order: 5 },
  { title: 'Începerea etapei de întreținere cu vitamina D', kind: 'milestone', auto: 'd3_maint_start', order: 6 },
  { title: 'Analize de control', kind: 'tests', auto: 'tests_after_iron', order: 7 },
  { title: 'Revenire la medic cu rezultatele', kind: 'consult', auto: null, order: 8 },
  { title: 'Finalizarea tratamentului cu vitamina D', kind: 'milestone', auto: 'd3_maint_end', order: 9 },
];

export async function ensureChecklist(store: Store) {
  if (live(store.all('healthItems')).length) return false;
  const ops: Op[] = DEFAULT_CHECKLIST.map((x) => ({
    type: 'put', collection: 'healthItems',
    record: { ...store.base('manual'), ...x, date: null, time: null, location: null, doctor: null, notes: null, done: false, doneOn: null, attachments: [], remindDays: 1 } as HealthItem,
  }));
  await store.commit({ actor: 'system', kind: 'health.setup', description: 'Health Journey: checklist', ops, idempotencyKey: 'health.checklist' });
  return true;
}

const find = (list: Supplement[], re: RegExp) => list.find((s) => !s.deletedAt && re.test(s.name));

/** Ultima zi de fier: ultima doză confirmată dacă tratamentul s-a încheiat, altfel ultima doză planificată. */
export function ironEnd(list: Supplement[], logs: DoseLog[], today: LocalDate): LocalDate | null {
  const iron = find(list, /sideral|fier/i);
  if (!iron?.endDate) return null;
  const plan = scheduledDates(iron, iron.startDate, iron.endDate);
  const last = plan[plan.length - 1] ?? iron.endDate;
  if (today > iron.endDate) {
    const taken = logs.filter((l) => !l.deletedAt && l.supplementId === iron.id && l.status === 'taken').map((l) => l.date).sort();
    return taken[taken.length - 1] ?? last;
  }
  return last;
}

export function autoDate(item: HealthItem, list: Supplement[], logs: DoseLog[], today: LocalDate): LocalDate | null {
  const d3 = find(list, /zenyth/i);
  const maint = list.find((s) => !s.deletedAt && d3 && s.phaseOf === d3.id) ?? find(list, /2000 ui/i);
  switch (item.auto) {
    case 'iron_end': return ironEnd(list, logs, today);
    case 'tests_after_iron': { const e = ironEnd(list, logs, today); return e ? addDays(e, 28) : null; }
    case 'd3_end': return d3?.endDate ?? null;
    case 'd3_maint_start': return maint?.startDate ?? null;
    case 'd3_maint_end': return maint?.endDate ?? null;
    default: return null;
  }
}

/** Data afișată: cea pusă de tine, altfel cea calculată (marcată „orientativ”). */
export function effectiveDate(item: HealthItem, list: Supplement[], logs: DoseLog[], today: LocalDate): { date: LocalDate | null; estimated: boolean } {
  if (item.date) return { date: item.date, estimated: false };
  const a = autoDate(item, list, logs, today);
  return { date: a, estimated: !!a };
}

export function sortedItems(items: HealthItem[], list: Supplement[], logs: DoseLog[], today: LocalDate) {
  return live(items).map((i) => ({ item: i, ...effectiveDate(i, list, logs, today) }))
    .sort((a, b) => Number(a.item.done) - Number(b.item.done) || (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.item.order - b.item.order);
}

export type HealthDraft = Pick<HealthItem, 'title' | 'kind' | 'date' | 'time' | 'location' | 'doctor' | 'notes' | 'remindDays'>;

export async function saveHealthItem(store: Store, d: HealthDraft, id?: string) {
  if (!d.title.trim()) throw new Error('Scrie un titlu.');
  if (d.time && !/^\d{2}:\d{2}$/.test(d.time)) throw new Error('Ora nu e validă.');
  const clean = { ...d, title: d.title.trim(), location: d.location?.trim() || null, doctor: d.doctor?.trim() || null, notes: d.notes?.trim() || null };
  if (id) return store.commit({ actor: 'user', kind: 'health.item', description: `Health: ${clean.title}`, ops: [{ type: 'patch', collection: 'healthItems', id, changes: clean }] });
  const order = Math.max(0, ...live(store.all('healthItems')).map((x) => x.order)) + 1;
  const rec: HealthItem = { ...store.base('manual'), ...clean, done: false, doneOn: null, attachments: [], auto: null, order };
  return store.commit({ actor: 'user', kind: 'health.item', description: `Health: ${clean.title}`, ops: [{ type: 'put', collection: 'healthItems', record: rec }] });
}

export function toggleDone(store: Store, i: HealthItem, today: LocalDate) {
  return store.commit({ actor: 'user', kind: 'health.done', description: `${i.title}: ${i.done ? 'redeschis' : 'finalizat'}`, ops: [{ type: 'patch', collection: 'healthItems', id: i.id, changes: { done: !i.done, doneOn: i.done ? null : today } }] });
}

export const MAX_ATTACHMENT = 4 * 1024 * 1024;

export function addAttachment(store: Store, i: HealthItem, a: { id: string; name: string; uri: string; mime?: string | null }) {
  if (a.uri.length * 0.75 > MAX_ATTACHMENT) throw new Error('Fișierul e prea mare (maximum 4 MB).');
  return store.commit({ actor: 'user', kind: 'health.attach', description: `Atașat la ${i.title}`, ops: [{ type: 'patch', collection: 'healthItems', id: i.id, changes: { attachments: [...(i.attachments ?? []), a] } }] });
}

export function removeAttachment(store: Store, i: HealthItem, id: string) {
  return store.commit({ actor: 'user', kind: 'health.attach', description: `Atașament scos din ${i.title}`, ops: [{ type: 'patch', collection: 'healthItems', id: i.id, changes: { attachments: (i.attachments ?? []).filter((x) => x.id !== id) } }] });
}

/** Calendarul medical: începutul tratamentului + reperele cu dată (reale sau orientative). */
export function medicalCalendar(items: HealthItem[], list: Supplement[], logs: DoseLog[], today: LocalDate) {
  const out: { date: LocalDate; title: string; estimated: boolean; done: boolean; time?: LocalTime | null }[] = [];
  const starts = list.filter((s) => !s.deletedAt && s.endDate && /sideral|zenyth/i.test(s.name)).map((s) => s.startDate).sort();
  if (starts[0]) out.push({ date: starts[0], title: 'Începerea tratamentului', estimated: false, done: starts[0] <= today });
  for (const x of sortedItems(items, list, logs, today)) if (x.date) out.push({ date: x.date, title: x.item.title, estimated: x.estimated, done: x.item.done, time: x.item.time });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Memento-uri: cu o zi înainte la 19:00 și, dacă are oră, cu o oră înainte. Doar programările reale. */
export function healthReminderItems(items: HealthItem[], today: LocalDate) {
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string }[] = [];
  for (const i of live(items)) {
    if (i.done || !i.date || i.date < today || (i.kind !== 'consult' && i.kind !== 'investigation' && i.kind !== 'tests')) continue;
    if ((i.remindDays ?? 1) > 0) {
      const d = addDays(i.date, -(i.remindDays ?? 1));
      if (d >= today) out.push({ key: `health:${i.id}:${d}`, date: d, time: '19:00', title: 'Tomorrow, take care of you.', body: `${i.title}${i.time ? ` la ${i.time}` : ''}${i.location ? ` · ${i.location}` : ''}`, url: '/wellness/health' });
    }
    if (i.time) {
      const m = Number(i.time.slice(0, 2)) * 60 + Number(i.time.slice(3, 5)) - 60;
      if (m >= 0) out.push({ key: `health:${i.id}:soon`, date: i.date, time: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, title: 'In an hour.', body: `${i.title}${i.location ? ` · ${i.location}` : ''}`, url: '/wellness/health' });
    }
  }
  return out;
}
