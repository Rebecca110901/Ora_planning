/**
 * Daily Dose — Care from within.
 * O singură apăsare pentru confirmare; gestionarea, stocul și istoricul lunar stau în sheet-uri.
 * Ora nu recomandă doze, suplimente, combinații și nici recuperarea dozelor omise.
 */
import { Check, Plus, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { newId } from '@/data/ids';
import { useProfile, useStore } from '@/data/StoreProvider';
import {
  byMoment, canUndoMove, dayProgress, doseText, dayStatus, daysLeft, DOSE_UNITS, dosesOn, fmtQty, isPaused, markSkipped, MOMENT_LABEL, MOMENT_TIME, MOMENTS, movableMissed, moveMissedToToday, pauseSupplement,
  restock, resumeSupplement, saveSupplement, setArchived, snoozeGroup, stockAlerts, takeAll, toggleTaken, undoMove, type DoseData, type DoseItem, type SupplementDraft,
} from '@/domain/dose';
import { ensureWellnessSettings } from '@/domain/movement';
import { addDays, daysInMonth, toLocalDate, weekday } from '@/domain/time';
import { accentOf, isTreatment, shiftStart, spacingConflicts, treatmentProgress } from '@/domain/treatment';
import type { DoseMoment, LocalDate, Supplement } from '@/domain/types';
import { supplementArt } from '@/domain/wellnessArt';
import { Button, StatusNote, T } from './components';
import { longDate, monthName, startOfWeek } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar } from './kit';
import { TimeField } from './pickers';
import { colors, fonts, hairline, lining, space } from './theme';
import { TreatmentCards, TreatmentSheet } from './treatmentUi';
import { SupplementPicture } from './wellnessArt';
import { BEIGE, DAY_SHORT, QuickNumber, SAGE, WeekRow } from './wellnessUi';

const STATUS_FILL = { complete: SAGE, partial: BEIGE, none: '#E4E1DB', neutral: undefined } as const;

export function DoseTab({ d, focus }: { d: DoseData; focus?: { date?: string; time?: string; confirm?: boolean; snooze?: boolean } }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [sel, setSel] = useState<LocalDate>(focus?.date && /^\d{4}-\d{2}-\d{2}$/.test(focus.date) ? focus.date : today);
  const [ws, setWs] = useState(startOfWeek(sel, profile.weekStartsOn));
  const [sheet, setSheet] = useState<null | 'manage' | 'month'>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [skipFor, setSkipFor] = useState<DoseItem | null>(null);
  const [editFor, setEditFor] = useState<Supplement | null>(null);
  const handled = useRef(false);
  const items = dosesOn(d, sel);
  const prog = dayProgress(d, sel);
  const groups = byMoment(items);
  const focusTime = focus?.time && sel === focus.date ? focus.time : null;
  const focusItems = focusTime ? items.filter((x) => x.slot.time === focusTime) : [];
  const alerts = sel === today ? stockAlerts(d, today) : [];
  // Zile de pauză (ex. fierul o zi da, o zi nu) — nu sunt ratate.
  const rest = d.supplements.filter((x) => x.status === 'active' && !x.needsConfirmation && isTreatment(x) && x.frequency.kind !== 'daily' && sel >= x.startDate && sel <= x.endDate! && !items.some((i) => i.supplement.id === x.id));
  const forgotten = sel === today ? d.supplements.flatMap((x) => { const missed = movableMissed(x, d.logs, today); return missed ? [{ x, missed }] : []; }) : [];
  const moved = sel === today ? d.supplements.filter((x) => canUndoMove(x, d.logs, today)) : [];
  const spacing = spacingConflicts(d.supplements, sel);
  const notes = items.map((i) => i.supplement).filter((x, i, a) => x.spacing && a.findIndex((y) => y.id === x.id) === i);

  // Acțiunile din notificare (unde platforma le permite): confirmă grupul sau amână.
  useEffect(() => {
    if (handled.current || !focusTime) return;
    handled.current = true;
    if (focus?.confirm && focusItems.length) void takeAll(store, focusItems).then(() => setMsg(`Confirmat: ${focusItems.map((x) => x.supplement.name).join(', ')}.`));
    if (focus?.snooze) void snooze();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTime]);

  const snooze = async () => {
    if (!focusTime) return;
    const st = await ensureWellnessSettings(store);
    const until = await snoozeGroup(store, st.id, st.doseSnoozes, sel, focusTime, 30);
    setMsg(`Îți amintesc din nou la ${new Date(until).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: profile.timezone })}.`);
  };

  return (
    <View>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.muted, marginBottom: space.md }}>Care from within.</T>
      <TreatmentCards d={d} today={today} onEdit={setEditFor} />
      <WeekRow weekStart={ws} selected={sel} today={today} onSelect={setSel}
        onShift={(dir) => { const n = addDays(ws, 7 * dir); setWs(n); setSel(n <= today && today <= addDays(n, 6) ? today : n); }}
        mark={(x) => { const st = dayStatus(d, x, today); return { fill: STATUS_FILL[st], label: st === 'complete' ? 'toate confirmate' : st === 'partial' ? 'parțial' : st === 'none' ? 'neconfirmate' : 'fără administrări' }; }} />

      <T v="meta">{sel === today ? 'Azi' : DAY_SHORT[weekday(sel)]} · {longDate(sel)}</T>
      {prog.total ? (
        <View style={{ marginTop: space.sm }}>
          <ProgressBar value={prog.taken / prog.total} color={SAGE} height={3} label="Progresul zilei" />
          <T v="label" style={{ marginTop: space.sm }}>{prog.taken === prog.total ? 'Your daily ritual is complete.' : `${prog.taken} of ${prog.total} taken${sel === today ? ' today' : ''}`}</T>
        </View>
      ) : null}

      {focusItems.length && focusItems.some((x) => x.log?.status !== 'taken') ? (
        <View style={[kitStyles.box, { marginTop: space.lg }]}>
          <T v="label" style={{ color: colors.ink }}>Your {MOMENT_LABEL[focusItems[0].slot.moment].toLowerCase()} supplements · {focusTime}</T>
          <T v="label" style={{ fontSize: 12 }}>{focusItems.map((x) => x.supplement.name).join(', ')}</T>
          <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.sm, flexWrap: 'wrap', alignItems: 'center' }}>
            <Button label="Mark all as taken" onPress={async () => { await takeAll(store, focusItems); setMsg('Confirmat.'); }} />
            <Pressable onPress={snooze} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Remind me later</T></Pressable>
          </View>
          <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Sau bifează-le pe rând mai jos.</T>
        </View>
      ) : null}

      {forgotten.map(({ x, missed }) => (
        <View key={x.id} style={[kitStyles.box, { marginTop: space.lg }]}>
          <T v="label" style={{ color: colors.ink }}>{x.name}: doza din {longDate(missed)} nu e bifată</T>
          <T v="label" style={{ fontSize: 12 }}>O poți muta pe azi. Următoarea va fi pe {longDate(addDays(today, x.frequency.kind === 'every_n' ? x.frequency.n : 1))}. Nu dubla doza.</T>
          <View style={kitStyles.actions}><Button label="Mută pe azi" onPress={async () => { if (await moveMissedToToday(store, x.id, today)) setMsg(`${x.name}: mutat pe azi.`); }} /></View>
        </View>
      ))}
      {moved.map((x) => (
        <View key={x.id} style={[kitStyles.row, { marginTop: space.md }]}>
          <T v="label" style={{ flex: 1, fontSize: 12 }}>{x.name}: programul se numără de azi.</T>
          <Pressable onPress={async () => { if (await undoMove(store, x.id, today)) setMsg('Mutare anulată.'); }} accessibilityRole="button" accessibilityLabel={`Anulează mutarea ${x.name}`} style={s.link}><T v="label" style={s.linkText}>Anulează mutarea</T></Pressable>
        </View>
      ))}

      {groups.map((g) => (
        <View key={g.moment} style={{ marginTop: space.xl }}>
          <T style={s.moment}>{MOMENT_LABEL[g.moment]}</T>
          {g.items.map((it) => {
            const taken = it.log?.status === 'taken', skipped = it.log?.status === 'skipped';
            return (
              <View key={it.key} style={[s.row, (taken || skipped) && { opacity: 0.5 }]}>
                <Pressable onPress={() => toggleTaken(store, it)} accessibilityRole="checkbox" accessibilityState={{ checked: taken }} accessibilityLabel={`${it.supplement.name}, ${doseText(it.supplement.dose, it.supplement.doseUnit)}`} style={s.checkHit}>
                  <View style={[s.check, it.supplement.accent && { borderColor: accentOf(it.supplement) }, taken && { backgroundColor: it.supplement.accent ? accentOf(it.supplement) : SAGE, borderColor: it.supplement.accent ? accentOf(it.supplement) : SAGE }]}>{taken ? <Check size={15} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
                </Pressable>
                {!isTreatment(it.supplement) && supplementArt(it.supplement) ? <SupplementPicture s={it.supplement} size={34} /> : null}
                <Pressable onPress={() => toggleTaken(store, it)} onLongPress={() => setSkipFor(it)} style={{ flex: 1 }} accessibilityRole="button" accessibilityHint="Apasă lung pentru „omis”">
                  <T v="body" style={[{ fontFamily: fonts.sansMedium }, taken && { textDecorationLine: 'line-through' }]}>{it.supplement.name} <T v="body" style={{ color: colors.muted, ...lining }}>— {doseText(it.supplement.dose, it.supplement.doseUnit)}</T></T>
                  <T v="label" style={{ fontSize: 12, ...lining }} numberOfLines={2}>{it.slot.time}{it.supplement.instructions ? ` · ${it.supplement.instructions}` : ''}{skipped ? ' · omis' : ''}</T>
                </Pressable>
                <Pressable onPress={() => setSkipFor(it)} accessibilityRole="button" accessibilityLabel={`Opțiuni ${it.supplement.name}`} hitSlop={8} style={{ paddingHorizontal: 6, minHeight: 44, justifyContent: 'center' }}><T v="label">···</T></Pressable>
              </View>
            );
          })}
        </View>
      ))}
      {!items.length ? (
        <View style={{ paddingVertical: space.lg }}>
          <T style={{ fontFamily: fonts.serifItalic, fontSize: 19, color: colors.muted }}>{d.supplements.length ? 'Nimic programat în această zi.' : 'Adaugă suplimentele tale o singură dată — programul zilei apare apoi singur.'}</T>
        </View>
      ) : null}

      {rest.length ? <T v="label" style={{ marginTop: space.md, fontSize: 13 }}>Rest day: {rest.map((x) => x.name).join(', ')}</T> : null}
      {notes.map((x) => <T key={x.id} v="label" style={{ marginTop: space.sm, fontSize: 12 }}>{x.name}: fără {x.spacing!.avoid} cu ~{Math.round(x.spacing!.beforeMin / 60)} ore înainte și după.</T>)}
      {spacing.map((c, i) => <T key={i} v="label" style={{ marginTop: 4, fontSize: 12, color: colors.warning }}>{c.text} Verifică distanța recomandată.</T>)}

      {alerts.map((a) => (
        <View key={a.supplement.id + a.kind} style={[kitStyles.box, { marginTop: space.lg }]}>
          <T v="label" style={{ color: colors.ink }}>{a.text}</T>
          {a.kind === 'low' ? <RestockInline s={a.supplement} onDone={setMsg} /> : null}
        </View>
      ))}

      <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.xl }}>
        <Pressable onPress={() => setSheet('manage')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Manage supplements</T></Pressable>
        <Pressable onPress={() => setSheet('month')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Istoric lunar</T></Pressable>
      </View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {skipFor ? (
        <BottomSheet title={skipFor.supplement.name} onClose={() => setSkipFor(null)}>
          <T v="label">{longDate(skipFor.date)} · {skipFor.slot.time} · {doseText(skipFor.supplement.dose, skipFor.supplement.doseUnit)}</T>
          {skipFor.supplement.reason ? <T v="label" style={{ marginTop: 4 }}>{skipFor.supplement.reason}</T> : null}
          <View style={kitStyles.actions}>
            <Button label={skipFor.log?.status === 'taken' ? 'Anulează bifa' : 'Marchează ca luat'} variant="ghost" onPress={async () => { await toggleTaken(store, skipFor); setSkipFor(null); }} />
            <Button label={skipFor.log?.status === 'skipped' ? 'Anulează „omis”' : 'Marchează ca omis'} variant="ghost" onPress={async () => { await markSkipped(store, skipFor); setSkipFor(null); }} />
          </View>
          <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>„Omis” e diferit de „neînregistrat” și nu atinge stocul.</T>
        </BottomSheet>
      ) : null}
      {sheet === 'manage' ? <ManageSheet d={d} today={today} onClose={() => setSheet(null)} /> : null}
      {editFor ? <SupplementForm s0={d.supplements.find((x) => x.id === editFor.id) ?? editFor} today={today} onClose={() => setEditFor(null)} onRestock={() => setEditFor(null)} /> : null}
      {sheet === 'month' ? <MonthSheet d={d} today={today} weekStartsOn={profile.weekStartsOn} onPick={(x) => { setSel(x); setWs(startOfWeek(x, profile.weekStartsOn)); setSheet(null); }} onClose={() => setSheet(null)} /> : null}
    </View>
  );
}

function RestockInline({ s: sup, onDone }: { s: Supplement; onDone: (m: string) => void }) {
  const store = useStore();
  const [qty, setQty] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  if (!open) return <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Restock</T></Pressable>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm, flexWrap: 'wrap' }}>
      <QuickNumber value={qty} onChange={setQty} step={10} label="Cantitate adăugată" width={48} />
      <T v="label">{sup.stock?.unit}</T>
      <Button label="Adaugă" variant="ghost" disabled={!qty} onPress={async () => { try { await restock(store, sup, qty ?? 0); onDone(`${sup.name}: +${qty} ${sup.stock?.unit}.`); setOpen(false); } catch (e) { onDone((e as Error).message); } }} />
    </View>
  );
}

/* ---------- Manage supplements ---------- */

function ManageSheet({ d, today, onClose }: { d: DoseData; today: LocalDate; onClose: () => void }) {
  const store = useStore();
  const [edit, setEdit] = useState<Supplement | 'new' | null>(null);
  const [restockFor, setRestockFor] = useState<Supplement | null>(null);
  const [view, setView] = useState<Supplement | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const finished = d.supplements.filter((x) => x.endDate && x.endDate < today && !x.needsConfirmation);
  const active = d.supplements.filter((x) => x.status === 'active' && !finished.includes(x));
  const archived = d.supplements.filter((x) => x.status === 'archived' && !finished.includes(x));
  const row = (x: Supplement) => {
    const paused = isPaused(x, today);
    const left = daysLeft(x, today);
    return (
      <View key={x.id} style={[kitStyles.row, x.status === 'archived' && { opacity: 0.55 }]}>
        <Pressable onPress={() => setEdit(x)} style={{ flex: 1 }} accessibilityRole="button">
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>{x.name}{x.brand ? <T v="label"> · {x.brand}</T> : null}</T>
          <T v="label" style={{ fontSize: 12, ...lining }}>
            {doseText(x.dose, x.doseUnit)} · {x.slots.map((sl) => sl.time).join(', ')}{x.endDate ? ` · până pe ${longDate(x.endDate)}` : ''}{paused ? ' · pe pauză' : ''}
            {x.stock?.enabled ? ` · stoc ${fmtQty(x.stock.qty)} ${x.stock.unit}${left != null ? ` (~${left} zile)` : ''}` : ''}
          </T>
        </Pressable>
        {x.status === 'active' ? (
          <Pressable onPress={() => (paused ? resumeSupplement(store, x, today) : pauseSupplement(store, x, today))} accessibilityRole="button" hitSlop={6}><T v="label">{paused ? 'Reia' : 'Pauză'}</T></Pressable>
        ) : null}
      </View>
    );
  };
  return (
    <BottomSheet title="Manage supplements" onClose={onClose} footer={<Button label="Adaugă un supliment" onPress={() => setEdit('new')} />}>
      {active.map(row)}
      {!d.supplements.length ? <T v="label">Configurezi o singură dată: doza, momentul, zilele și, dacă vrei, stocul. Ora nu recomandă doze sau suplimente.</T> : null}
      {archived.length ? <><T v="meta" style={{ marginTop: space.lg }}>Bibliotecă</T><T v="label" style={{ fontSize: 12 }}>Nu apar în programul zilnic. Atinge ca să le reactivezi.</T>{archived.map(row)}</> : null}
      {finished.length ? <><T v="meta" style={{ marginTop: space.lg }}>Tratamente finalizate</T>{finished.map((x) => {
        const p = treatmentProgress(x, d.logs, today);
        return (
          <Pressable key={x.id} onPress={() => setView(x)} style={kitStyles.row} accessibilityRole="button">
            <T v="body" style={{ flex: 1 }}>{x.name}</T>
            <T v="label" style={{ fontSize: 12, ...lining }}>{p.taken}/{p.total} · {longDate(x.endDate!)}</T>
          </Pressable>
        );
      })}</> : null}
      {view ? <TreatmentSheet s={view} d={d} today={today} onClose={() => setView(null)} onEdit={(x) => { setView(null); setEdit(x); }} /> : null}
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      {edit ? <SupplementForm s0={edit === 'new' ? null : edit} today={today} onClose={() => setEdit(null)} onRestock={(x) => { setEdit(null); setRestockFor(x); }} /> : null}
      {restockFor ? (
        <BottomSheet title={`Restock · ${restockFor.name}`} onClose={() => setRestockFor(null)}>
          <T v="label">Acum: {fmtQty(restockFor.stock?.qty ?? 0)} {restockFor.stock?.unit}</T>
          <RestockInline s={restockFor} onDone={(m) => { setMsg(m); setRestockFor(null); }} />
        </BottomSheet>
      ) : null}
    </BottomSheet>
  );
}

function SupplementForm({ s0, today, onClose, onRestock }: { s0: Supplement | null; today: LocalDate; onClose: () => void; onRestock: (s: Supplement) => void }) {
  const store = useStore();
  const [f, setF] = useState<SupplementDraft>(() => s0 ? (({ id: _i, createdAt: _c, updatedAt: _u, version: _v, deletedAt: _d, source: _s, isDemo: _x, ...rest }) => rest)(s0) : {
    name: '', brand: '', dose: 1, doseUnit: 'capsulă', slots: [{ id: newId(), moment: 'morning', time: MOMENT_TIME.morning }], frequency: { kind: 'daily' },
    instructions: '', reason: '', startDate: today, endDate: null, notify: true, stock: null, status: 'active', pauses: [],
  });
  const [err, setErr] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [keepDuration, setKeepDuration] = useState(true);
  const startMoved = !!s0 && f.startDate !== s0.startDate && !!s0.endDate;
  const set = <K extends keyof SupplementDraft>(k: K, v: SupplementDraft[K]) => setF((x) => ({ ...x, [k]: v }));
  const stock = f.stock ?? { enabled: false, qty: 0, unit: 'capsule', perDose: f.dose, threshold: 0, alertDays: 7 };
  const freqDays = f.frequency.kind === 'weekdays' ? f.frequency.days : [];
  return (
    <BottomSheet title={s0 ? s0.name : 'Supliment nou'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={async () => {
        try {
          if (startMoved && keepDuration && s0) {
            await saveSupplement(store, { ...f, startDate: s0.startDate, endDate: s0.endDate }, s0.id);
            await shiftStart(store, store.get('supplements', s0.id)!, f.startDate, { keepDuration: true });
          } else await saveSupplement(store, f, s0?.id);
          onClose();
        } catch (e) { setErr((e as Error).message); }
      }} /></View>}>
      <Field label="Denumire"><Input value={f.name} onChangeText={(v) => set('name', v)} placeholder="ex. Vitamin D3" autoFocus={!s0} /></Field>
      <Field label="Brand (opțional)"><Input value={f.brand ?? ''} onChangeText={(v) => set('brand', v)} /></Field>
      <Field label="Doza (cum ți-a fost recomandată)">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <QuickNumber value={f.dose} onChange={(v) => set('dose', v ?? 0)} step={1} label="Doza" width={48} />
        </View>
        <View style={{ marginTop: space.sm }}><Chips>{DOSE_UNITS.map((u) => <Chip key={u} small label={u} selected={f.doseUnit === u} onPress={() => set('doseUnit', u)} />)}</Chips></View>
      </Field>
      <Field label="Când">
        {f.slots.map((sl) => (
          <View key={sl.id} style={{ marginBottom: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}><Chips>{MOMENTS.map((m) => <Chip key={m} small label={MOMENT_LABEL[m]} selected={sl.moment === m} onPress={() => set('slots', f.slots.map((x) => (x.id === sl.id ? { ...x, moment: m as DoseMoment, time: x.moment === m ? x.time : MOMENT_TIME[m] } : x)))} />)}</Chips></View>
              {f.slots.length > 1 ? <Pressable onPress={() => set('slots', f.slots.filter((x) => x.id !== sl.id))} accessibilityRole="button" accessibilityLabel="Elimină administrarea" style={{ padding: 8 }}><Trash2 size={16} color={colors.muted} strokeWidth={1.5} /></Pressable> : null}
            </View>
            <TimeField label="Ora" value={sl.time} onChange={(v) => v && set('slots', f.slots.map((x) => (x.id === sl.id ? { ...x, time: v } : x)))} />
          </View>
        ))}
        <Pressable onPress={() => set('slots', [...f.slots, { id: newId(), moment: 'evening', time: MOMENT_TIME.evening }])} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center' }]}><Plus size={15} color={colors.ink} strokeWidth={1.5} /><T v="label" style={s.linkText}>Încă o administrare pe zi</T></Pressable>
      </Field>
      <Field label="Frecvența">
        <Chips>
          <Chip small label="Zilnic" selected={f.frequency.kind === 'daily'} onPress={() => set('frequency', { kind: 'daily' })} />
          <Chip small label="Doar în anumite zile" selected={f.frequency.kind === 'weekdays'} onPress={() => set('frequency', { kind: 'weekdays', days: freqDays.length ? freqDays : [1, 3, 5] })} />
          <Chip small label="O dată la câteva zile" selected={f.frequency.kind === 'every_n'} onPress={() => set('frequency', { kind: 'every_n', n: 2 })} />
        </Chips>
        {f.frequency.kind === 'weekdays' ? <View style={{ marginTop: space.sm }}><Chips>{[1, 2, 3, 4, 5, 6, 0].map((wd) => <Chip key={wd} small label={DAY_SHORT[wd]} selected={freqDays.includes(wd)} onPress={() => set('frequency', { kind: 'weekdays', days: freqDays.includes(wd) ? freqDays.filter((x) => x !== wd) : [...freqDays, wd] })} />)}</Chips></View> : null}
        {f.frequency.kind === 'every_n' ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}><T v="label">o dată la</T><QuickNumber value={f.frequency.n} onChange={(v) => set('frequency', { kind: 'every_n', n: Math.max(2, Math.round(v ?? 2)) })} step={1} min={2} label="Zile" width={34} /><T v="label">zile</T></View> : null}
      </Field>
      <Field label="Început"><DateField label="Data începerii" value={f.startDate} onChange={(v) => v && set('startDate', v)} defaultDate={today} emptyLabel="Azi" /></Field>
      {startMoved ? (
        <View style={[kitStyles.row, { marginTop: -space.sm }]}>
          <T v="label" style={{ flex: 1, fontSize: 13 }}>Păstrează durata (mută și finalul, și etapa următoare)</T>
          <Switch value={keepDuration} onValueChange={setKeepDuration} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Păstrează durata" />
        </View>
      ) : null}
      <Field label="Final cură (opțional — gol = continuu)"><DateField label="Data finalizării" value={f.endDate ?? null} onChange={(v) => set('endDate', v)} defaultDate={addDays(today, 30)} emptyLabel="Continuu" /></Field>
      <Field label="Instrucțiuni (opțional)"><Input value={f.instructions ?? ''} onChangeText={(v) => set('instructions', v)} placeholder="ex. cu masa" /></Field>
      <Field label="Motiv (opțional)"><Input value={f.reason ?? ''} onChangeText={(v) => set('reason', v)} /></Field>
      <View style={[kitStyles.row, { marginTop: space.md }]}>
        <T v="body" style={{ flex: 1 }}>Notificări</T>
        <Switch value={f.notify} onValueChange={(v) => set('notify', v)} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Notificări" />
      </View>
      {f.notify ? <Field label="Textul notificării (opțional)"><Input value={f.notifyText ?? ''} onChangeText={(v) => set('notifyText', v || null)} placeholder="ex. A little sunshine for your day. Time for your vitamin D." accessibilityLabel="Textul notificării" /></Field> : null}
      <View style={kitStyles.row}>
        <T v="body" style={{ flex: 1 }}>Urmărește stocul</T>
        <Switch value={!!f.stock?.enabled} onValueChange={(v) => set('stock', { ...stock, enabled: v })} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Urmărește stocul" />
      </View>
      {f.stock?.enabled ? (
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}><T v="label" style={{ width: 120 }}>Cantitate acum</T><QuickNumber value={stock.qty} onChange={(v) => set('stock', { ...stock, qty: v ?? 0 })} step={10} label="Cantitate" width={52} /></View>
          <Chips>{['capsule', 'tablete', 'ml', 'g', 'picături', 'plicuri', 'doze'].map((u) => <Chip key={u} small label={u} selected={stock.unit === u} onPress={() => set('stock', { ...stock, unit: u })} />)}</Chips>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}><T v="label" style={{ width: 120 }}>1 doză =</T><QuickNumber value={stock.perDose} onChange={(v) => set('stock', { ...stock, perDose: v ?? 0 })} step={1} label="Unități pe doză" width={48} /><T v="label">{stock.unit}</T></View>
          <Chips><Chip small label="Anunță-mă cu ~7 zile înainte" selected={stock.alertDays === 7} onPress={() => set('stock', { ...stock, alertDays: stock.alertDays === 7 ? null : 7 })} /></Chips>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}><T v="label" style={{ width: 120 }}>…sau sub</T><QuickNumber value={stock.threshold} onChange={(v) => set('stock', { ...stock, threshold: v ?? 0 })} step={5} label="Prag" width={48} /><T v="label">{stock.unit}</T></View>
          {s0?.stock?.enabled ? <Pressable onPress={() => onRestock(s0)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Restock (am cumpărat un ambalaj nou)</T></Pressable> : null}
        </View>
      ) : null}
      {s0 ? (
        <View style={{ marginTop: space.xl }}>
          {!confirmArchive ? (
            <Pressable onPress={() => (s0.status === 'archived' ? setArchived(store, s0, false).then(onClose) : setConfirmArchive(true))} accessibilityRole="button" style={s.link}><T v="label">{s0.status === 'archived' ? 'Reactivează (în programul zilnic)' : 'Mută în bibliotecă (istoricul rămâne)'}</T></Pressable>
          ) : (
            <View style={kitStyles.actions}>
              <Button label="Da, mută în bibliotecă" variant="ghost" onPress={async () => { await setArchived(store, s0, true); onClose(); }} />
              <Button label="Renunță" variant="ghost" onPress={() => setConfirmArchive(false)} />
            </View>
          )}
        </View>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Istoric lunar ---------- */

function MonthSheet({ d, today, weekStartsOn, onPick, onClose }: { d: DoseData; today: LocalDate; weekStartsOn: 0 | 1; onPick: (x: LocalDate) => void; onClose: () => void }) {
  const [ym, setYm] = useState(today.slice(0, 7));
  const [y, m] = ym.split('-').map(Number);
  const n = daysInMonth(y, m);
  const first = `${ym}-01`;
  const lead = (weekday(first) - weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const shift = (dir: number) => { const dt = new Date(Date.UTC(y, m - 1 + dir, 1)); setYm(dt.toISOString().slice(0, 7)); };
  let taken = 0, total = 0;
  for (let i = 1; i <= n; i++) { const x = `${ym}-${String(i).padStart(2, '0')}`; if (x > today) break; const p = dayProgress(d, x); taken += p.taken; total += p.total; }
  return (
    <BottomSheet title="Istoric lunar" onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><T v="heading">‹</T></Pressable>
        <T v="body" style={{ flex: 1, textAlign: 'center' }}>{monthName(m)} {y}</T>
        <Pressable onPress={() => shift(1)} disabled={ym >= today.slice(0, 7)} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, ym >= today.slice(0, 7) && { opacity: 0.3 }]}><T v="heading">›</T></Pressable>
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((c, i) => {
            const st = c ? dayStatus(d, c, today) : 'neutral';
            return (
              <Pressable key={i} disabled={!c} onPress={() => c && onPick(c)} style={{ flex: 1, alignItems: 'center', paddingVertical: 3 }} accessibilityRole="button" accessibilityLabel={c ? `${Number(c.slice(8))}` : undefined}>
                {c ? <View style={[s.mDay, STATUS_FILL[st] ? { backgroundColor: STATUS_FILL[st] } : null, c === today && { borderWidth: 1.2, borderColor: colors.ink }]}><T v="label" style={{ fontSize: 12, color: c > today ? colors.faint : colors.ink, ...lining }}>{Number(c.slice(8))}</T></View> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <T v="label" style={{ marginTop: space.md, ...lining }}>{total ? `${taken} din ${total} administrări confirmate în ${monthName(m)}.` : 'Nicio administrare programată în această lună.'}</T>
      <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Verde = toate · bej = parțial · gri = neconfirmate. Atinge o zi ca s-o vezi sau s-o corectezi.</T>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  moment: { fontFamily: fonts.serifItalic, fontSize: 21, color: colors.ink, marginBottom: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  checkHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  check: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.2, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 40, justifyContent: 'center' },
  linkText: { color: colors.ink, fontFamily: fonts.sansMedium },
  mDay: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
