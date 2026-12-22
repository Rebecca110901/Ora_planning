/**
 * Treatment & Supplements — tratamente pe perioade determinate.
 *
 * - Frecvența „o zi da, o zi nu” se socotește de la data începerii, pe zile calendaristice locale
 *   (nu după zilele săptămânii sau paritatea datei) — merge corect peste luni, ani și ora de vară.
 * - Zilele de pauză nu sunt ratate și nu intră în consecvență.
 * - Ora nu modifică doze și nu reprogramează singură dozele omise: o doză omisă rămâne omisă, chiar dacă utilizatorul mută programul.
 * - O etapă nouă (phaseOf) poate cere confirmarea produsului; până atunci nu se programează.
 */
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { scheduledOn } from './dose';
import { addDays } from './time';
import type { DoseLog, ID, LocalDate, Supplement } from './types';

export type DoseStatus = 'upcoming' | 'taken' | 'missed' | 'rest' | 'completed' | 'none';

export const STATUS_LABEL: Record<DoseStatus, string> = { upcoming: 'Upcoming', taken: 'Taken', missed: 'Missed', rest: 'Rest day', completed: 'Completed', none: '' };

export const ACCENT: Record<NonNullable<Supplement['accent']>, string> = {
  rose: '#D9AFA8', gold: '#D8BE84', sage: '#A9B8A0', blue: '#A9C2D6', lavender: '#BFB4D2',
};
export const accentOf = (s: Supplement) => ACCENT[s.accent ?? 'sage'];

const days = (a: LocalDate, b: LocalDate) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export const isTreatment = (s: Supplement) => !!s.endDate;

/** Statusul unei zile pentru un tratament (toate administrările din zi împreună). */
export function treatmentDayStatus(s: Supplement, logs: DoseLog[], date: LocalDate, today: LocalDate): DoseStatus {
  if (date < s.startDate || s.needsConfirmation) return 'none';
  const mine = logs.filter((l) => l.supplementId === s.id && l.date === date);
  const on = scheduledOn(s, date) || mine.length > 0;
  if (s.endDate && date > s.endDate) return 'none';
  if (!on) return s.status === 'active' ? 'rest' : 'none';
  const taken = mine.filter((l) => l.status === 'taken').length;
  if (taken >= s.slots.length) return 'taken';
  if (date < today) return 'missed';
  return 'upcoming';
}

/** Zilele programate între două date (incluse). */
export function scheduledDates(s: Supplement, from: LocalDate, to: LocalDate): LocalDate[] {
  if (s.needsConfirmation || to < from) return [];
  const out: LocalDate[] = [];
  const probe = { ...s, status: 'active' as const };
  for (let d = from; d <= to; d = addDays(d, 1)) if (scheduledOn(probe, d)) out.push(d);
  return out;
}

export interface TreatmentProgress {
  total: number; taken: number; missed: number; remaining: number; consistency: number | null;
  nextDate: LocalDate | null; lastDate: LocalDate | null; finished: boolean; daysLeft: number;
}

/** Progresul unui tratament: administrări efectuate / rămase, consecvență (fără zilele de pauză). */
export function treatmentProgress(s: Supplement, logs: DoseLog[], today: LocalDate): TreatmentProgress {
  const end = s.endDate ?? addDays(today, 90);
  const plan = scheduledDates(s, s.startDate, end);
  const perDay = Math.max(1, s.slots.length);
  const mine = logs.filter((l) => l.supplementId === s.id);
  const takenOn = (d: LocalDate) => mine.filter((l) => l.date === d && l.status === 'taken').length;
  let taken = 0, missed = 0, remaining = 0;
  for (const d of plan) {
    const t = Math.min(perDay, takenOn(d));
    taken += t;
    if (d < today) missed += perDay - t;
    else remaining += perDay - t;
  }
  const past = plan.filter((d) => d < today).length * perDay + Math.min(perDay, plan.includes(today) ? takenOn(today) : 0);
  const next = plan.find((d) => d > today || (d === today && takenOn(d) < perDay)) ?? null;
  return {
    total: plan.length * perDay, taken, missed, remaining,
    consistency: past ? taken / past : null,
    nextDate: next, lastDate: plan[plan.length - 1] ?? null,
    finished: !!s.endDate && today > s.endDate,
    daysLeft: Math.max(0, days(today, end)),
  };
}

/**
 * Schimbă data de început; fără să modifice durata (finalul se mută cu același număr de zile)
 * și mută și etapele care urmează. Istoricul confirmat rămâne neatins.
 */
export async function shiftStart(store: Store, s: Supplement, startDate: LocalDate, opts: { keepDuration: boolean }) {
  const delta = days(s.startDate, startDate);
  if (!delta) return;
  const ops: Op[] = [{ type: 'patch', collection: 'supplements', id: s.id, changes: { startDate, shifts: [], endDate: opts.keepDuration && s.endDate ? addDays(s.endDate, delta) : s.endDate ?? null } }];
  if (opts.keepDuration) {
    let cur: ID = s.id;
    for (let i = 0; i < 5; i++) {
      const next = store.all('supplements').find((x) => !x.deletedAt && x.phaseOf === cur);
      if (!next) break;
      ops.push({ type: 'patch', collection: 'supplements', id: next.id, changes: { startDate: addDays(next.startDate, delta), endDate: next.endDate ? addDays(next.endDate, delta) : null } });
      cur = next.id;
    }
  }
  await store.commit({ actor: 'user', kind: 'treatment.shift', description: `${s.name}: începe pe ${startDate}`, ops });
}

export function confirmPhase(store: Store, s: Supplement, changes: Partial<Pick<Supplement, 'name' | 'brand' | 'dose' | 'doseUnit' | 'stock'>>) {
  return store.commit({ actor: 'user', kind: 'treatment.confirm', description: `Produs confirmat: ${changes.name ?? s.name}`, ops: [{ type: 'patch', collection: 'supplements', id: s.id, changes: { ...changes, needsConfirmation: false } }] });
}

/** Etapele care așteaptă confirmarea produsului (apar cu ~3 săptămâni înainte). */
export function pendingPhases(list: Supplement[], today: LocalDate, withinDays = 21) {
  return list.filter((s) => s.status === 'active' && s.needsConfirmation && days(today, s.startDate) <= withinDays && (!s.endDate || s.endDate >= today));
}

/** Avertismente discrete de spațiere (ex. fier: fără alte suplimente cu 2 ore înainte/după). */
export function spacingConflicts(list: Supplement[], date: LocalDate) {
  const on = list.filter((s) => scheduledOn(s, date));
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const out: { a: Supplement; b: Supplement; text: string }[] = [];
  for (const a of on.filter((x) => x.spacing)) {
    for (const b of on.filter((x) => x.id !== a.id)) {
      for (const sa of a.slots) for (const sb of b.slots) {
        const diff = min(sb.time) - min(sa.time);
        if (diff > -a.spacing!.beforeMin && diff < a.spacing!.afterMin) out.push({ a, b, text: `${b.name} (${sb.time}) e aproape de ${a.name} (${sa.time}).` });
      }
    }
  }
  return out;
}

/* ---------- Planul din consult (o singură apăsare, fără dubluri) ---------- */

export interface ConsultSetup { ironStock: number | null; d3Stock: number | null; toLibrary: ID[] }

export const CONSULT_START = '2026-12-11';

function base(store: Store): Pick<Supplement, 'id' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt' | 'source'> {
  return store.base('manual') as never;
}

export function consultPlanExists(list: Supplement[]) {
  const n = (x: string) => x.toLowerCase();
  return { iron: list.some((s) => !s.deletedAt && n(s.name).includes('sideral')), d3k2: list.some((s) => !s.deletedAt && n(s.name).includes('zenyth')) };
}

export async function setupConsultPlan(store: Store, o: ConsultSetup) {
  const all = store.all('supplements').filter((s) => !s.deletedAt);
  const have = consultPlanExists(all);
  const ops: Op[] = [];
  const stock = (qty: number | null, perDose: number) => (qty != null && qty >= 0 ? { enabled: true, qty, unit: 'capsule', perDose, threshold: 0, alertDays: 7 } : null);
  let zenythId = all.find((s) => s.name.toLowerCase().includes('zenyth'))?.id ?? null;
  if (!have.iron) {
    const iron: Supplement = {
      ...base(store), name: 'SiderAL Forte INT', brand: null, category: 'Fier', accent: 'rose', dose: 2, doseUnit: 'capsulă',
      slots: [{ id: newId(), moment: 'midday', time: '16:00' }], frequency: { kind: 'every_n', n: 2 },
      instructions: 'Cu un pahar de apă, între mese. Departe de cafea, lactate, ceai negru/verde, magneziu și alte suplimente (evită-le între 14:00 și 18:00). Dacă omiți o doză, nu o dubla.',
      reason: 'Tratament 3 luni (din consult)', startDate: CONSULT_START, endDate: '2027-03-10', notify: true,
      notifyText: 'A small step towards feeling better. Time for your iron.', stock: stock(o.ironStock, 2), status: 'active', pauses: [],
      spacing: { beforeMin: 120, afterMin: 120, avoid: 'cafea, lactate, ceai, magneziu, alte suplimente' },
    } as Supplement;
    ops.push({ type: 'put', collection: 'supplements', record: iron });
  }
  if (!have.d3k2) {
    const d3: Supplement = {
      ...base(store), name: 'Zenyth Vitamin D3 + K2 Forte', brand: null, category: 'Vitamina D', accent: 'gold', dose: 1, doseUnit: 'capsulă',
      slots: [{ id: newId(), moment: 'midday', time: '13:00' }], frequency: { kind: 'daily' },
      instructions: 'La prânz, cu o masă care conține grăsimi sănătoase. D3 5000 UI + K2 MK7 100 mcg. Nu se asociază cu alte suplimente cu vitamina D.',
      reason: 'Etapa 1 · 3 luni (din consult)', startDate: CONSULT_START, endDate: '2027-03-10', notify: true,
      notifyText: 'A little sunshine for your day. Time for your vitamin D.', stock: stock(o.d3Stock, 1), status: 'active', pauses: [],
    } as Supplement;
    zenythId = d3.id;
    ops.push({ type: 'put', collection: 'supplements', record: d3 });
    const maint: Supplement = {
      ...base(store), name: 'Vitamina D3 2000 UI', brand: null, category: 'Vitamina D', accent: 'gold', dose: 1, doseUnit: 'doză',
      slots: [{ id: newId(), moment: 'midday', time: '13:00' }], frequency: { kind: 'daily' },
      instructions: 'La prânz. 2000 UI pe zi, conform produsului cumpărat.', reason: 'Etapa de întreținere (din consult)',
      startDate: '2027-03-11', endDate: '2027-04-30', notify: true, notifyText: 'A little sunshine for your day. Time for your vitamin D.',
      stock: null, status: 'active', pauses: [], phaseOf: zenythId, needsConfirmation: true,
    } as Supplement;
    ops.push({ type: 'put', collection: 'supplements', record: maint });
  }
  for (const id of o.toLibrary) ops.push({ type: 'patch', collection: 'supplements', id, changes: { status: 'archived' } });
  if (!ops.length) return 0;
  await store.commit({ actor: 'user', kind: 'treatment.setup', description: 'Tratamentul din consult adăugat', ops, idempotencyKey: `treatment.setup.${have.iron}.${have.d3k2}.${o.toLibrary.join(',')}` });
  return ops.length;
}
