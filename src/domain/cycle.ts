/**
 * My cycle (spec cap. 14) — date sensibile, separate de restul aplicației.
 * Principii: nu presupunem un ciclu standard de 28 de zile; predicțiile sunt estimări cu interval de incertitudine
 * (nu diagnostic, nu confirmarea ovulației, nu metodă contraceptivă); zilele confirmate și estimate sunt distincte;
 * simptomele neînregistrate nu sunt considerate absente; fereastra fertilă e opțională (implicit oprită).
 * Descrierile din jurnal sunt discrete și ștergerea elimină și copiile din istoric.
 */
import type { Op, Store } from '@/data/store';
import { addDays } from './time';
import type { CycleRecord, CycleSettings, LocalDate, LocalTime, SymptomLog } from './types';

export const SYMPTOMS = ['crampe', 'balonare', 'oboseală', 'cefalee', 'acnee', 'pofte', 'dureri de spate', 'sensibilitate', 'somn dificil'];
export const FLOW_LABEL: Record<NonNullable<SymptomLog['flow']>, string> = { none: 'absent', light: 'ușor', moderate: 'moderat', heavy: 'abundent', spotting: 'spotting' };
const DISCREET = 'Înregistrare privată';

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

export function diffDays(a: LocalDate, b: LocalDate) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function periods(records: CycleRecord[]) {
  return live(records).sort((a, b) => a.periodStart.localeCompare(b.periodStart));
}

export interface CycleStats {
  cycleLengths: number[];
  periodLengths: number[];
  avgCycle: number | null;
  minCycle: number | null;
  maxCycle: number | null;
  avgPeriod: number | null;
  irregular: boolean;
  /** câte cicluri complete stau la baza estimării */
  basis: number;
}

/** Ultimele 6 cicluri complete; mediana (robustă la un ciclu atipic). */
export function cycleStats(records: CycleRecord[]): CycleStats {
  const ps = periods(records);
  const lengths: number[] = [];
  for (let i = 1; i < ps.length; i++) {
    const d = diffDays(ps[i - 1].periodStart, ps[i].periodStart);
    if (d >= 10 && d <= 120) lengths.push(d);
  }
  const recent = lengths.slice(-6);
  const pl = ps.filter((p) => p.periodEnd).map((p) => diffDays(p.periodStart, p.periodEnd!) + 1).filter((d) => d >= 1 && d <= 15).slice(-6);
  const min = recent.length ? Math.min(...recent) : null;
  const max = recent.length ? Math.max(...recent) : null;
  return {
    cycleLengths: lengths, periodLengths: pl, avgCycle: recent.length ? median(recent) : null, minCycle: min, maxCycle: max,
    avgPeriod: pl.length ? median(pl) : null, irregular: min != null && max != null && max - min > 7, basis: recent.length,
  };
}

export interface Prediction {
  /** cea mai probabilă zi de început */
  next: LocalDate;
  earliest: LocalDate;
  latest: LocalDate;
  periodDays: number;
  confidence: 'scăzută' | 'medie' | 'bună';
  note: string;
}

export function predictNext(records: CycleRecord[]): Prediction | null {
  const ps = periods(records);
  const st = cycleStats(records);
  if (!ps.length || st.avgCycle == null) return null;
  const last = ps[ps.length - 1].periodStart;
  const spread = st.basis >= 3 ? Math.max(2, Math.ceil((st.maxCycle! - st.minCycle!) / 2)) : 4;
  const confidence = st.basis >= 6 && !st.irregular ? 'bună' : st.basis >= 3 ? 'medie' : 'scăzută';
  return {
    next: addDays(last, st.avgCycle), earliest: addDays(last, st.avgCycle - spread), latest: addDays(last, st.avgCycle + spread),
    periodDays: st.avgPeriod ?? 5, confidence,
    note: st.basis < 3 ? `Estimare bazată pe doar ${st.basis} ${st.basis === 1 ? 'ciclu' : 'cicluri'} — incertitudine mare.` : st.irregular ? 'Ciclurile tale variază mult, așa că intervalul e larg.' : `Bazat pe ultimele ${st.basis} cicluri.`,
  };
}

export type Phase = 'menstruație' | 'foliculară' | 'ovulație (estimare)' | 'luteală' | 'necunoscută';

export interface Today {
  cycleDay: number | null;
  phase: Phase;
  inPeriod: boolean;
  daysUntilNext: number | null;
  late: number;
  openPeriod: CycleRecord | null;
}

export function today(records: CycleRecord[], date: LocalDate, settings?: Pick<CycleSettings, 'fertilityPredictions'>): Today {
  const ps = periods(records);
  const last = ps.filter((p) => p.periodStart <= date).pop();
  const pred = predictNext(records);
  const st = cycleStats(records);
  if (!last) return { cycleDay: null, phase: 'necunoscută', inPeriod: false, daysUntilNext: null, late: 0, openPeriod: null };
  const day = diffDays(last.periodStart, date) + 1;
  const end = last.periodEnd ?? addDays(last.periodStart, (st.avgPeriod ?? 5) - 1);
  const open = !last.periodEnd && day <= 12 ? last : null;
  const inPeriod = date <= end && (!!last.periodEnd || day <= 10);
  let phase: Phase = 'necunoscută';
  const until = pred ? diffDays(date, pred.next) : null;
  if (inPeriod) phase = 'menstruație';
  else if (pred && until != null && until >= 0) {
    // faza luteală are de obicei ~14 zile; restul e foliculară — simplificare vizuală, nu delimitare biologică
    if (until <= 13) phase = 'luteală';
    else if (settings?.fertilityPredictions && until <= 16) phase = 'ovulație (estimare)';
    else phase = 'foliculară';
  } else if (pred) phase = 'luteală';
  return { cycleDay: day, phase, inPeriod, daysUntilNext: until != null && until >= 0 ? until : null, late: until != null && until < 0 ? -until : 0, openPeriod: open };
}

export type DayKind = 'period' | 'period_estimated' | 'spotting' | 'fertile_estimated' | 'none';

export function dayKind(records: CycleRecord[], logs: SymptomLog[], date: LocalDate, settings?: Pick<CycleSettings, 'fertilityPredictions'>, todayDate?: LocalDate): DayKind {
  const st = cycleStats(records);
  for (const p of periods(records)) {
    const end = p.periodEnd ?? (todayDate && diffDays(p.periodStart, todayDate) < 10 ? todayDate : addDays(p.periodStart, (st.avgPeriod ?? 5) - 1));
    if (date >= p.periodStart && date <= end) return 'period';
  }
  const log = live(logs).find((l) => l.date === date);
  if (log?.flow === 'spotting') return 'spotting';
  if (log?.flow && log.flow !== 'none') return 'period';
  const pred = predictNext(records);
  if (pred && (!todayDate || date > todayDate)) {
    if (date >= pred.next && date <= addDays(pred.next, pred.periodDays - 1)) return 'period_estimated';
    if (settings?.fertilityPredictions) {
      const ov = addDays(pred.next, -14);
      if (date >= addDays(ov, -5) && date <= addDays(ov, 1)) return 'fertile_estimated';
    }
  }
  return 'none';
}

/* ---------- Simptome ---------- */

/** Frecvența simptomelor: zile cu simptomul ÷ zile cu check-in (numitor explicit; zilele fără check-in nu sunt „fără simptome”). */
export function symptomStats(logs: SymptomLog[]) {
  const ls = live(logs).filter((l) => l.symptoms.length || l.flow || l.energy || l.mood);
  const n = ls.length;
  const counts = new Map<string, number>();
  for (const l of ls) for (const s of l.symptoms) counts.set(s.name, (counts.get(s.name) ?? 0) + 1);
  const energy = ls.filter((l) => l.energy).map((l) => l.energy!);
  return {
    loggedDays: n,
    symptoms: [...counts].map(([name, c]) => ({ name, days: c, share: n ? c / n : 0 })).sort((a, b) => b.days - a.days),
    avgEnergy: energy.length ? Math.round((energy.reduce((s, x) => s + x, 0) / energy.length) * 10) / 10 : null,
  };
}

/* ---------- Operații ---------- */

export function settings(store: Store): CycleSettings {
  return store.all('cycleSettings')[0] ?? ({ id: '', createdAt: '', updatedAt: '', version: 0, source: 'system', fertilityPredictions: false, notifyBeforePeriod: true, checkInTime: null, discreetNotifications: true } as CycleSettings);
}

export async function saveSettings(store: Store, changes: Partial<CycleSettings>) {
  const cur = store.all('cycleSettings')[0];
  const op: Op = cur
    ? { type: 'patch', collection: 'cycleSettings', id: cur.id, changes }
    : { type: 'put', collection: 'cycleSettings', record: { ...store.base('manual'), fertilityPredictions: false, notifyBeforePeriod: true, checkInTime: null, discreetNotifications: true, ...changes } as CycleSettings };
  return store.commit({ actor: 'user', kind: 'cycle.settings', description: DISCREET, ops: [op] });
}

export async function startPeriod(store: Store, date: LocalDate) {
  const ps = periods(store.all('cycleRecords'));
  const near = ps.find((p) => Math.abs(diffDays(p.periodStart, date)) < 10);
  if (near) throw new Error(`Există deja o menstruație începută pe ${near.periodStart}. O poți corecta din istoric.`);
  const r: CycleRecord = { ...store.base('manual'), periodStart: date, periodEnd: null };
  return store.commit({ actor: 'user', kind: 'cycle.start', description: DISCREET, ops: [{ type: 'put', collection: 'cycleRecords', record: r }] });
}

export async function endPeriod(store: Store, r: CycleRecord, date: LocalDate) {
  if (date < r.periodStart) throw new Error('Sfârșitul nu poate fi înaintea începutului.');
  if (diffDays(r.periodStart, date) > 15) throw new Error('Pare prea lung (peste 15 zile). Verifică datele.');
  return store.commit({ actor: 'user', kind: 'cycle.end', description: DISCREET, ops: [{ type: 'patch', collection: 'cycleRecords', id: r.id, changes: { periodEnd: date } }] });
}

export async function editPeriod(store: Store, r: CycleRecord, start: LocalDate, end: LocalDate | null) {
  if (end && end < start) throw new Error('Sfârșitul nu poate fi înaintea începutului.');
  const clash = periods(store.all('cycleRecords')).find((p) => p.id !== r.id && Math.abs(diffDays(p.periodStart, start)) < 10);
  if (clash) throw new Error('Se suprapune cu altă menstruație înregistrată.');
  return store.commit({ actor: 'user', kind: 'cycle.edit', description: DISCREET, ops: [{ type: 'patch', collection: 'cycleRecords', id: r.id, changes: { periodStart: start, periodEnd: end } }] });
}

export async function deletePeriod(store: Store, r: CycleRecord) {
  return store.commit({ actor: 'user', kind: 'cycle.delete', description: DISCREET, ops: [{ type: 'delete', collection: 'cycleRecords', id: r.id, hard: true }] });
}

export function logFor(logs: SymptomLog[], date: LocalDate) {
  return live(logs).find((l) => l.date === date);
}

export async function saveDayLog(store: Store, date: LocalDate, d: Partial<Pick<SymptomLog, 'flow' | 'energy' | 'mood' | 'symptoms' | 'note'>>) {
  const cur = logFor(store.all('symptomLogs'), date);
  const op: Op = cur
    ? { type: 'patch', collection: 'symptomLogs', id: cur.id, changes: d }
    : { type: 'put', collection: 'symptomLogs', record: { ...store.base('manual'), date, symptoms: [], ...d } as SymptomLog };
  return store.commit({ actor: 'user', kind: 'cycle.log', description: DISCREET, ops: [op] });
}

export async function clearDayLog(store: Store, date: LocalDate) {
  const cur = logFor(store.all('symptomLogs'), date);
  if (!cur) return null;
  return store.commit({ actor: 'user', kind: 'cycle.log.delete', description: DISCREET, ops: [{ type: 'delete', collection: 'symptomLogs', id: cur.id, hard: true }] });
}

/** Ștergerea completă: înregistrările, setările și copiile din jurnalul de acțiuni. */
export async function deleteAllCycleData(store: Store) {
  const ops: Op[] = [
    ...store.all('cycleRecords').map((r) => ({ type: 'delete', collection: 'cycleRecords', id: r.id, hard: true }) as Op),
    ...store.all('symptomLogs').map((r) => ({ type: 'delete', collection: 'symptomLogs', id: r.id, hard: true }) as Op),
    ...store.all('cycleSettings').map((r) => ({ type: 'delete', collection: 'cycleSettings', id: r.id, hard: true }) as Op),
  ];
  if (ops.length) await store.commit({ actor: 'user', kind: 'cycle.wipe', description: DISCREET, ops });
  await store.purgeHistory(['cycleRecords', 'symptomLogs', 'cycleSettings']);
  // notificările deja jurnalizate legate de ciclu
  const notes = store.all('notifications').filter((n) => n.dedupKey?.startsWith('cycle:'));
  if (notes.length) await store.commit({ actor: 'user', kind: 'cycle.wipe', description: DISCREET, ops: notes.map((n) => ({ type: 'delete', collection: 'notifications', id: n.id, hard: true }) as Op) });
  await store.purgeHistory(['notifications']);
}

/* ---------- Export ---------- */

export function exportReport(records: CycleRecord[], logs: SymptomLog[], generated: LocalDate) {
  const ps = periods(records);
  const st = cycleStats(records);
  const sy = symptomStats(logs);
  const pred = predictNext(records);
  const lines = [
    `# Raport ciclu menstrual`, `Generat: ${generated} · din aplicația Ora (date introduse manual)`, '',
    `## Rezumat`,
    `- Cicluri înregistrate: ${ps.length}`,
    `- Durata ciclului (mediană, ultimele ${st.basis}): ${st.avgCycle ?? '—'} zile${st.minCycle != null ? ` (între ${st.minCycle} și ${st.maxCycle})` : ''}`,
    `- Durata menstruației (mediană): ${st.avgPeriod ?? '—'} zile`,
    pred ? `- Următoarea estimată: ${pred.next} (interval ${pred.earliest} – ${pred.latest}; încredere ${pred.confidence}). Estimare, nu diagnostic.` : '- Prea puține date pentru o estimare.',
    '', `## Istoric`, `| Început | Sfârșit | Durată menstruație | Lungime ciclu |`, `|---|---|---|---|`,
    ...ps.map((p, i) => `| ${p.periodStart} | ${p.periodEnd ?? '—'} | ${p.periodEnd ? diffDays(p.periodStart, p.periodEnd) + 1 + ' zile' : '—'} | ${ps[i + 1] ? diffDays(p.periodStart, ps[i + 1].periodStart) + ' zile' : 'în curs'} |`),
    '', `## Simptome (zile cu simptomul ÷ ${sy.loggedDays} zile cu check-in)`,
    ...(sy.symptoms.length ? sy.symptoms.map((s) => `- ${s.name}: ${s.days} zile (${Math.round(s.share * 100)}%)`) : ['- Niciun simptom înregistrat.']),
    sy.avgEnergy != null ? `- Energie medie: ${sy.avgEnergy}/5` : '',
    '', `## Jurnal zilnic`,
    ...live(logs).sort((a, b) => a.date.localeCompare(b.date)).map((l) => `- ${l.date}: ${[l.flow ? `flux ${FLOW_LABEL[l.flow]}` : '', l.energy ? `energie ${l.energy}/5` : '', l.mood ? `stare: ${l.mood}` : '', l.symptoms.length ? l.symptoms.map((s) => s.name + (s.intensity ? ` (${s.intensity}/3)` : '')).join(', ') : '', l.note ? `notă: ${l.note}` : ''].filter(Boolean).join('; ')}`),
    '', `_Zilele fără check-in nu înseamnă absența simptomelor. Raportul nu este un diagnostic._`,
  ];
  return lines.filter((l) => l !== '').join('\n').replace(/\n## /g, '\n\n## ') + '\n';
}

/* ---------- Notificări (discrete) ---------- */

export function cycleReminderItems(records: CycleRecord[], logs: SymptomLog[], s: CycleSettings, todayDate: LocalDate) {
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string }[] = [];
  const pred = predictNext(records);
  if (s.notifyBeforePeriod && pred) {
    const d = addDays(pred.earliest, -2);
    if (d >= todayDate && d <= addDays(todayDate, 3)) {
      out.push({ key: `cycle:soon:${pred.next}`, date: d, time: '09:00', title: s.discreetNotifications ? 'Un memento din Ora' : 'Menstruația s-ar putea apropia', body: s.discreetNotifications ? 'Deschide aplicația pentru detalii.' : `Estimare: în jurul datei de ${pred.next}. Poate verifici produsele de igienă.`, url: '/cycle' });
    }
  }
  if (s.checkInTime) {
    for (const d of [todayDate, addDays(todayDate, 1)]) {
      if (logFor(logs, d)) continue;
      out.push({ key: `cycle:checkin:${d}`, date: d, time: s.checkInTime, title: s.discreetNotifications ? 'Un memento din Ora' : 'Check-in zilnic', body: s.discreetNotifications ? 'Ai un minut pentru tine?' : 'Cum te simți azi?', url: '/cycle' });
    }
  }
  return out;
}
