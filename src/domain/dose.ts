/**
 * Wellness · Daily Dose — suplimentele tale, după programul configurat de tine.
 *
 * - Programul zilei se calculează din setările fiecărui supliment (nu se stochează în avans).
 * - O administrare = (dată, supliment, moment); un singur DoseLog → nicio dublare, iar stocul
 *   scade o singură dată. Anularea bifei adaugă înapoi exact cât s-a scăzut.
 * - Pauzele, arhivarea și editările nu șterg istoricul.
 * - Ora nu recomandă doze, suplimente, combinații și nici recuperarea dozelor omise.
 * - La „o dată la N zile”, utilizatorul poate muta o doză uitată pe azi; Ora nu face asta singură.
 */
import type { Op, Store } from '@/data/store';
import { addDays, weekday } from './time';
import type { DoseLog, DoseMoment, DoseSlot, ID, Instant, LocalDate, LocalTime, Supplement, WellnessSettings } from './types';

export const MOMENT_LABEL: Record<DoseMoment, string> = { morning: 'Morning', midday: 'Midday', evening: 'Evening', bed: 'Before bed' };
export const MOMENT_TIME: Record<DoseMoment, LocalTime> = { morning: '08:00', midday: '13:00', evening: '19:00', bed: '22:30' };
export const MOMENTS: DoseMoment[] = ['morning', 'midday', 'evening', 'bed'];
export const DOSE_UNITS = ['capsulă', 'tabletă', 'gumă', 'picături', 'ml', 'g', 'mg', 'lingură', 'linguriță', 'plic', 'doză'];

export interface DoseData { supplements: Supplement[]; logs: DoseLog[]; settings: WellnessSettings | null }
const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

export function doseData(get: (k: 'supplements' | 'doseLogs' | 'wellnessSettings') => unknown[]): DoseData {
  return { supplements: live(get('supplements') as Supplement[]), logs: live(get('doseLogs') as DoseLog[]), settings: live(get('wellnessSettings') as WellnessSettings[])[0] ?? null };
}

export function isPaused(s: Supplement, date: LocalDate) {
  return s.pauses.some((p) => p.from <= date && (p.to == null || date <= p.to));
}

const dayDiff = (a: LocalDate, b: LocalDate) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Ziua de la care se numără intervalul: începutul sau ultima mutare de dinainte de `date`. */
function anchorFor(s: Supplement, date: LocalDate): LocalDate {
  return (s.shifts ?? []).reduce((a, x) => (x.to <= date && x.to > a ? x.to : a), s.startDate);
}

export function scheduledOn(s: Supplement, date: LocalDate) {
  if (s.status !== 'active' || s.needsConfirmation || date < s.startDate || (s.endDate && date > s.endDate) || isPaused(s, date)) return false;
  const f = s.frequency;
  if (f.kind === 'weekdays') return f.days.includes(weekday(date));
  if (f.kind === 'every_n') return dayDiff(anchorFor(s, date), date) % Math.max(1, f.n) === 0;
  return true;
}

export interface DoseItem { key: string; date: LocalDate; supplement: Supplement; slot: DoseSlot; log: DoseLog | null }

export const doseKey = (date: LocalDate, suppId: ID, slotId: ID) => `${date}|${suppId}|${slotId}`;

export function dosesOn(d: DoseData, date: LocalDate): DoseItem[] {
  const out: DoseItem[] = [];
  const logs = new Map(d.logs.filter((l) => l.date === date).map((l) => [`${l.supplementId}|${l.slotId}`, l]));
  // Administrările deja confirmate rămân vizibile chiar dacă suplimentul a fost între timp pus pe pauză/arhivat.
  for (const s of d.supplements) {
    const on = scheduledOn(s, date);
    for (const slot of s.slots) {
      const log = logs.get(`${s.id}|${slot.id}`) ?? null;
      if (on || log) out.push({ key: doseKey(date, s.id, slot.id), date, supplement: s, slot, log });
    }
  }
  return out.sort((a, b) => a.slot.time.localeCompare(b.slot.time) || MOMENTS.indexOf(a.slot.moment) - MOMENTS.indexOf(b.slot.moment) || a.supplement.name.localeCompare(b.supplement.name));
}

export function byMoment(items: DoseItem[]) {
  return MOMENTS.map((m) => ({ moment: m, items: items.filter((x) => x.slot.moment === m) })).filter((g) => g.items.length);
}

export function dayStatus(d: DoseData, date: LocalDate, today: LocalDate): 'complete' | 'partial' | 'none' | 'neutral' {
  const items = dosesOn(d, date);
  if (!items.length || date > today) return 'neutral';
  const taken = items.filter((x) => x.log?.status === 'taken').length;
  if (taken === items.length) return 'complete';
  if (taken > 0) return 'partial';
  return date === today ? 'neutral' : 'none';
}

export function dayProgress(d: DoseData, date: LocalDate) {
  const items = dosesOn(d, date);
  return { total: items.length, taken: items.filter((x) => x.log?.status === 'taken').length, skipped: items.filter((x) => x.log?.status === 'skipped').length };
}

/* ---------- Confirmare (o singură apăsare) ---------- */

function stockDelta(s: Supplement) {
  return s.stock?.enabled ? s.stock.perDose : 0;
}

/** Bifează / debifează o administrare; stocul se ajustează o singură dată, atomic. */
export async function toggleTaken(store: Store, item: DoseItem, now = new Date()) {
  const s = store.get('supplements', item.supplement.id)!;
  const existing = store.all('doseLogs').find((l) => !l.deletedAt && l.date === item.date && l.supplementId === s.id && l.slotId === item.slot.id);
  const ops: Op[] = [];
  const mirror = store.all('tasks').find((t) => !t.deletedAt && t.wellnessKey === `dose|${item.key}`);
  if (existing && existing.status === 'taken') {
    ops.push({ type: 'delete', collection: 'doseLogs', id: existing.id, hard: true });
    if (mirror && mirror.status === 'done') ops.push({ type: 'patch', collection: 'tasks', id: mirror.id, changes: { status: 'planned' } });
    if (existing.stockDeducted && s.stock) ops.push({ type: 'patch', collection: 'supplements', id: s.id, changes: { stock: { ...s.stock, qty: round(s.stock.qty + existing.stockDeducted) } } });
    await store.commit({ actor: 'user', kind: 'dose.untake', description: `${s.name}: bifă anulată`, ops });
    return false;
  }
  const delta = stockDelta(s);
  if (existing) ops.push({ type: 'delete', collection: 'doseLogs', id: existing.id, hard: true });
  const rec: DoseLog = { ...store.base('manual'), date: item.date, supplementId: s.id, slotId: item.slot.id, status: 'taken', at: now.toISOString(), stockDeducted: delta };
  ops.push({ type: 'put', collection: 'doseLogs', record: rec });
  if (mirror && mirror.status !== 'done') ops.push({ type: 'patch', collection: 'tasks', id: mirror.id, changes: { status: 'done' } });
  if (delta && s.stock) ops.push({ type: 'patch', collection: 'supplements', id: s.id, changes: { stock: { ...s.stock, qty: round(Math.max(0, s.stock.qty - delta)) } } });
  await store.commit({ actor: 'user', kind: 'dose.take', description: `${s.name}: administrat`, ops, idempotencyKey: `dose.take.${item.key}.${rec.id}` });
  return true;
}

/** Confirmă mai multe administrări deodată (ex. grupul de dimineață din notificare). */
export async function takeAll(store: Store, items: DoseItem[], now = new Date()) {
  for (const it of items) {
    const fresh = store.all('doseLogs').find((l) => !l.deletedAt && l.date === it.date && l.supplementId === it.supplement.id && l.slotId === it.slot.id);
    if (fresh?.status === 'taken') continue;
    await toggleTaken(store, { ...it, log: fresh ?? null }, now);
  }
}

/** Marchează ca omis (diferit de „neînregistrat”); nu atinge stocul. */
export async function markSkipped(store: Store, item: DoseItem, now = new Date()) {
  const s = store.get('supplements', item.supplement.id)!;
  const existing = store.all('doseLogs').find((l) => !l.deletedAt && l.date === item.date && l.supplementId === s.id && l.slotId === item.slot.id);
  const ops: Op[] = [];
  if (existing) {
    ops.push({ type: 'delete', collection: 'doseLogs', id: existing.id, hard: true });
    if (existing.stockDeducted && s.stock) ops.push({ type: 'patch', collection: 'supplements', id: s.id, changes: { stock: { ...s.stock, qty: round(s.stock.qty + existing.stockDeducted) } } });
    if (existing.status === 'skipped') { await store.commit({ actor: 'user', kind: 'dose.skip', description: `${s.name}: marcaj „omis” anulat`, ops }); return; }
  }
  ops.push({ type: 'put', collection: 'doseLogs', record: { ...store.base('manual'), date: item.date, supplementId: s.id, slotId: item.slot.id, status: 'skipped', at: now.toISOString(), stockDeducted: 0 } as DoseLog });
  await store.commit({ actor: 'user', kind: 'dose.skip', description: `${s.name}: omis`, ops });
}

/* ---------- Doza uitată, mutată pe azi ---------- */

/**
 * Data dozei uitate care poate fi mutată pe azi, sau null. Doar pentru „o dată la N zile”, într-o zi de pauză,
 * și numai dacă nu s-a luat nimic în ultimele N-1 zile sau azi (intervalul dintre doze nu se scurtează).
 */
export function movableMissed(s: Supplement, logs: DoseLog[], today: LocalDate): LocalDate | null {
  if (s.frequency.kind !== 'every_n' || s.status !== 'active' || s.needsConfirmation) return null;
  if (today < s.startDate || (s.endDate && today > s.endDate) || isPaused(s, today) || scheduledOn(s, today)) return null;
  const from = addDays(today, 1 - s.frequency.n);
  if (logs.some((l) => !l.deletedAt && l.supplementId === s.id && l.status === 'taken' && l.date >= from && l.date <= today)) return null;
  for (let d = addDays(today, -1); d >= from; d = addDays(d, -1)) if (scheduledOn(s, d)) return d;
  return null;
}

/** Mută doza uitată pe azi; următoarele se numără de azi. Doza uitată rămâne omisă, iar finalul nu se schimbă. */
export async function moveMissedToToday(store: Store, id: ID, today: LocalDate) {
  const s = store.get('supplements', id);
  const missed = s ? movableMissed(s, store.all('doseLogs'), today) : null;
  if (!s || !missed) return false;
  await store.commit({ actor: 'user', kind: 'dose.shift', description: `${s.name}: doza din ${missed} mutată pe ${today}`, ops: [{ type: 'patch', collection: 'supplements', id, changes: { shifts: [...(s.shifts ?? []), { missed, to: today }] } }] });
  return true;
}

/** Mutarea făcută azi se poate anula cât timp doza de azi nu e bifată. */
export function canUndoMove(s: Supplement, logs: DoseLog[], today: LocalDate) {
  return !!s.shifts?.some((x) => x.to === today) && !logs.some((l) => !l.deletedAt && l.supplementId === s.id && l.date === today);
}

export async function undoMove(store: Store, id: ID, today: LocalDate) {
  const s = store.get('supplements', id);
  if (!s || !canUndoMove(s, store.all('doseLogs'), today)) return false;
  await store.commit({ actor: 'user', kind: 'dose.shift', description: `${s.name}: mutare anulată`, ops: [{ type: 'patch', collection: 'supplements', id, changes: { shifts: s.shifts!.filter((x) => x.to !== today) } }] });
  return true;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/* ---------- Gestionare ---------- */

export type SupplementDraft = Omit<Supplement, keyof import('./types').BaseEntity>;

export function validateSupplement(s: SupplementDraft) {
  if (!s.name.trim()) return 'Numele e obligatoriu.';
  if (!(s.dose > 0) || s.dose > 10000) return 'Doza trebuie să fie un număr pozitiv.';
  if (!s.doseUnit.trim()) return 'Alege unitatea dozei.';
  if (!s.slots.length) return 'Adaugă cel puțin un moment de administrare.';
  if (s.slots.some((x) => !/^\d{2}:\d{2}$/.test(x.time))) return 'Ora administrării nu e validă.';
  if (s.frequency.kind === 'weekdays' && !s.frequency.days.length) return 'Alege cel puțin o zi.';
  if (s.frequency.kind === 'every_n' && (!Number.isInteger(s.frequency.n) || s.frequency.n < 2 || s.frequency.n > 60)) return 'Intervalul e între 2 și 60 de zile.';
  if (s.endDate && s.endDate < s.startDate) return 'Data de final e înaintea datei de început.';
  if (s.stock?.enabled) {
    if (!(s.stock.qty >= 0)) return 'Cantitatea din stoc nu e validă.';
    if (!(s.stock.perDose > 0)) return 'Spune câte unități de stoc înseamnă o doză.';
    if (!(s.stock.threshold >= 0)) return 'Pragul de reaprovizionare nu e valid.';
    if (!s.stock.unit.trim()) return 'Alege unitatea stocului.';
  }
  return null;
}

export async function saveSupplement(store: Store, draft: SupplementDraft, id?: ID) {
  const err = validateSupplement(draft);
  if (err) throw new Error(err);
  const clean = { ...draft, name: draft.name.trim(), brand: draft.brand?.trim() || null };
  if (id) {
    await store.commit({ actor: 'user', kind: 'dose.supplement', description: `Supliment modificat: ${clean.name}`, ops: [{ type: 'patch', collection: 'supplements', id, changes: clean }] });
    return id;
  }
  const rec: Supplement = { ...store.base('manual'), ...clean };
  await store.commit({ actor: 'user', kind: 'dose.supplement', description: `Supliment adăugat: ${clean.name}`, ops: [{ type: 'put', collection: 'supplements', record: rec }] });
  return rec.id;
}

export function pauseSupplement(store: Store, s: Supplement, today: LocalDate) {
  if (isPaused(s, today)) return Promise.resolve();
  return store.commit({ actor: 'user', kind: 'dose.supplement', description: `${s.name}: pus pe pauză`, ops: [{ type: 'patch', collection: 'supplements', id: s.id, changes: { pauses: [...s.pauses, { from: today, to: null }] } }] });
}

export function resumeSupplement(store: Store, s: Supplement, today: LocalDate) {
  const pauses = s.pauses.map((p) => (p.to == null || p.to >= today ? { ...p, to: p.from >= today ? null : addDays(today, -1) } : p)).filter((p) => !(p.from >= today && p.to == null));
  return store.commit({ actor: 'user', kind: 'dose.supplement', description: `${s.name}: reluat`, ops: [{ type: 'patch', collection: 'supplements', id: s.id, changes: { pauses } }] });
}

export function setArchived(store: Store, s: Supplement, archived: boolean) {
  return store.commit({ actor: 'user', kind: 'dose.supplement', description: `${s.name}: ${archived ? 'arhivat' : 'readus'}`, ops: [{ type: 'patch', collection: 'supplements', id: s.id, changes: { status: archived ? 'archived' : 'active' } }] });
}

export function restock(store: Store, s: Supplement, add: number) {
  if (!s.stock?.enabled) throw new Error('Stocul nu e urmărit pentru acest supliment.');
  if (!(add > 0)) throw new Error('Scrie cantitatea adăugată.');
  return store.commit({ actor: 'user', kind: 'dose.restock', description: `${s.name}: +${add} ${s.stock.unit}`, ops: [{ type: 'patch', collection: 'supplements', id: s.id, changes: { stock: { ...s.stock, qty: round(s.stock.qty + add) } } }] });
}

/** Zile rămase, după programul real al următoarelor 4 săptămâni. */
export function daysLeft(s: Supplement, today: LocalDate): number | null {
  if (!s.stock?.enabled || !(s.stock.perDose > 0)) return null;
  let doses = 0;
  for (let i = 0; i < 28; i++) if (scheduledOn(s, addDays(today, i))) doses += s.slots.length;
  if (!doses) return null;
  const perDay = (doses * s.stock.perDose) / 28;
  return Math.floor(s.stock.qty / perDay);
}

export function stockAlerts(d: DoseData, today: LocalDate) {
  const out: { supplement: Supplement; kind: 'low' | 'cure_end'; text: string }[] = [];
  for (const s of d.supplements.filter((x) => x.status === 'active')) {
    const left = daysLeft(s, today);
    const lowByDays = s.stock?.alertDays != null && left != null && left <= s.stock.alertDays;
    if (s.stock?.enabled && (s.stock.qty <= s.stock.threshold || lowByDays) && !(s.endDate && s.endDate < today)) {
      out.push({ supplement: s, kind: 'low', text: `${s.name}: mai ai ${fmtQty(s.stock.qty)} ${s.stock.unit}${left != null ? ` (~${left} ${left === 1 ? 'zi' : 'zile'})` : ''}.` });
    }
    if (s.endDate && s.endDate >= today && Math.round((Date.parse(s.endDate) - Date.parse(today)) / 86400000) <= 5) {
      const n = Math.round((Date.parse(s.endDate) - Date.parse(today)) / 86400000);
      out.push({ supplement: s, kind: 'cure_end', text: `Cura de ${s.name} se încheie ${n === 0 ? 'azi' : n === 1 ? 'mâine' : `în ${n} zile`}.` });
    }
  }
  return out;
}

const PLURAL: Record<string, string> = { capsulă: 'capsule', tabletă: 'tablete', gumă: 'gume', lingură: 'linguri', linguriță: 'lingurițe' };
/** „2 capsule”, „1 capsulă”. */
export const doseText = (n: number, unit: string) => `${fmtQty(n)} ${n !== 1 && PLURAL[unit] ? PLURAL[unit] : unit}`;

export const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('ro-RO', { maximumFractionDigits: 2 }));

/* ---------- Notificări grupate ---------- */

export function doseReminderItems(d: DoseData, dates: LocalDate[], now = new Date()) {
  const out: { key: string; date: LocalDate; time: LocalTime; fireAt?: Instant; title: string; body: string; url: string; ignoreQuiet: boolean }[] = [];
  for (const date of dates) {
    const pending = dosesOn(d, date).filter((x) => !x.log && x.supplement.notify);
    const groups = new Map<LocalTime, DoseItem[]>();
    for (const it of pending) groups.set(it.slot.time, [...(groups.get(it.slot.time) ?? []), it]);
    for (const [time, items] of groups) {
      const moment = MOMENT_LABEL[items[0].slot.moment].toLowerCase();
      const own = items.length === 1 ? items[0].supplement.notifyText?.trim() : null;
      const split = own ? own.match(/^(.+?[.!?…])\s+(.+)$/) : null;
      out.push({
        key: `dose:${date}:${time}`, date, time,
        title: own ? (split ? split[1] : own) : 'Your daily dose of care.',
        body: own ? (split ? split[2] : items[0].supplement.name) : `${items.length > 1 ? `Your ${moment} supplements are ready` : 'Ready'}: ${items.map((x) => x.supplement.name).join(', ')}.`,
        url: `/wellness?tab=dose&date=${date}&time=${encodeURIComponent(time)}`, ignoreQuiet: true,
      });
    }
    for (const sn of d.settings?.doseSnoozes ?? []) {
      if (sn.date !== date || Date.parse(sn.until) <= now.getTime()) continue;
      const still = pending.filter((x) => x.slot.time === sn.time);
      if (!still.length) continue;
      out.push({ key: `dose:snooze:${date}:${sn.time}:${sn.until}`, date, time: sn.time, fireAt: sn.until, title: 'Your daily dose of care.', body: `Reminder: ${still.map((x) => x.supplement.name).join(', ')}.`, url: `/wellness?tab=dose&date=${date}&time=${encodeURIComponent(sn.time)}`, ignoreQuiet: true });
    }
  }
  return out;
}

/** „Your supplements are running low.” — o singură dată, când rămân ~7 zile (și din nou la 3 zile). */
export function stockReminderItems(d: DoseData, today: LocalDate) {
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string; ignoreQuiet: boolean }[] = [];
  for (const s of d.supplements.filter((x) => x.status === 'active' && x.stock?.enabled && x.stock.alertDays != null)) {
    const left = daysLeft(s, today);
    if (left == null || (left !== s.stock!.alertDays && left !== 3)) continue;
    if (s.endDate && addDays(today, left) > s.endDate) continue; // ajunge până la finalul tratamentului
    out.push({ key: `stock:${s.id}:${today}`, date: today, time: '19:30', title: 'Your supplements are running low.', body: `${s.name}: încă ~${left} zile.`, url: '/wellness?tab=dose', ignoreQuiet: false });
  }
  return out;
}

export async function snoozeGroup(store: Store, settingsId: ID, cur: WellnessSettings['doseSnoozes'], date: LocalDate, time: LocalTime, minutes = 30, now = new Date()) {
  const until: Instant = new Date(now.getTime() + minutes * 60000).toISOString();
  const keep = cur.filter((x) => Date.parse(x.until) > now.getTime() - 86400000 && !(x.date === date && x.time === time));
  await store.commit({ actor: 'user', kind: 'dose.snooze', description: `Amintește-mi mai târziu (${minutes} min)`, ops: [{ type: 'patch', collection: 'wellnessSettings', id: settingsId, changes: { doseSnoozes: [...keep, { date, time, until }] } }] });
  return until;
}

export function doseSummaryLine(d: DoseData, today: LocalDate) {
  const p = dayProgress(d, today);
  const alerts = stockAlerts(d, today);
  const parts: string[] = [];
  if (p.total) parts.push(`suplimente azi: ${p.taken} din ${p.total} confirmate`);
  if (alerts.length) parts.push(alerts.map((a) => a.text).join(' '));
  return parts.length ? `DAILY DOSE (fără recomandări de doze, combinații sau recuperarea dozelor omise): ${parts.join('; ')}` : '';
}
