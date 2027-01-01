/**
 * Treatment & Supplements — tratamentele active (cu progres și calendar), etapele de confirmat
 * și planul din consult adăugat dintr-o apăsare.
 */
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { daysLeft, doseText, fmtQty, restock, type DoseData } from '@/domain/dose';
import { addDays, daysInMonth, weekday } from '@/domain/time';
import {
  accentOf, confirmPhase, consultPlanExists, isTreatment, pendingPhases, setupConsultPlan, STATUS_LABEL, treatmentDayStatus, treatmentProgress, type DoseStatus,
} from '@/domain/treatment';
import type { LocalDate, Supplement } from '@/domain/types';
import { Button, StatusNote, T } from './components';
import { longDate, monthName } from './format';
import { BottomSheet, Field, Input, kitStyles, ProgressBar } from './kit';
import { colors, fonts, hairline, lining, space } from './theme';
import { SupplementPicture } from './wellnessArt';
import { DAY_SHORT, QuickNumber } from './wellnessUi';

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);

/** Cardurile compacte ale tratamentelor în curs + etapele de confirmat + planul din consult. */
export function TreatmentCards({ d, today, onEdit }: { d: DoseData; today: LocalDate; onEdit: (s: Supplement) => void }) {
  const [open, setOpen] = useState<Supplement | null>(null);
  const [setup, setSetup] = useState(false);
  const [confirm, setConfirm] = useState<Supplement | null>(null);
  const running = d.supplements.filter((s) => s.status === 'active' && isTreatment(s) && !s.needsConfirmation && s.endDate! >= today && s.startDate <= addDays(today, 30));
  const pending = pendingPhases(d.supplements, today);
  const have = consultPlanExists(d.supplements);
  const showSetup = (!have.iron || !have.d3k2) && today <= '2027-03-10';
  if (!running.length && !pending.length && !showSetup) return null;
  return (
    <View style={{ marginBottom: space.lg }}>
      <T v="meta" style={{ marginBottom: space.xs }}>Treatment</T>
      {showSetup ? (
        <Pressable onPress={() => setSetup(true)} style={[kitStyles.box, { marginBottom: space.sm }]} accessibilityRole="button">
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Adaugă tratamentul din consult</T>
          <T v="label" style={{ fontSize: 12 }}>SiderAL Forte la 16:00, o zi da, o zi nu · D3 + K2 la 13:00 · din 11 decembrie</T>
        </Pressable>
      ) : null}
      {running.map((s) => {
        const p = treatmentProgress(s, d.logs, today);
        const st = treatmentDayStatus(s, d.logs, today, today);
        return (
          <Pressable key={s.id} onPress={() => setOpen(s)} style={st2.card} accessibilityRole="button" accessibilityLabel={`${s.name}, ${p.taken} din ${p.total} administrări`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <SupplementPicture s={s} size={38} color={accentOf(s)} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <T v="body" style={{ flex: 1, fontFamily: fonts.sansMedium }} numberOfLines={2}>{s.name}</T>
              <T v="label" style={{ fontSize: 12 }}>{s.startDate > today ? `din ${longDate(s.startDate)}` : STATUS_LABEL[st]}</T>
            </View>
            <View style={{ marginTop: 8 }}><ProgressBar value={p.total ? p.taken / p.total : 0} color={accentOf(s)} height={3} label={`Progres ${s.name}`} /></View>
            <T v="label" style={{ fontSize: 12, marginTop: 6, ...lining }}>{p.taken} din {p.total} · {p.remaining} rămase · până pe {longDate(s.endDate!)}</T>
            </View>
            </View>
          </Pressable>
        );
      })}
      {pending.map((s) => (
        <View key={s.id} style={[kitStyles.box, { marginTop: space.sm }]}>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>{s.name} · din {longDate(s.startDate)}</T>
          <T v="label" style={{ fontSize: 12 }}>Etapa următoare e pregătită. Confirmă produsul cumpărat ca să intre în program.</T>
          <Pressable onPress={() => setConfirm(s)} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink, fontFamily: fonts.sansMedium }}>Confirmă produsul</T></Pressable>
        </View>
      ))}
      {open ? <TreatmentSheet s={d.supplements.find((x) => x.id === open.id) ?? open} d={d} today={today} onClose={() => setOpen(null)} onEdit={(x) => { setOpen(null); onEdit(x); }} /> : null}
      {setup ? <ConsultSetupSheet d={d} onClose={() => setSetup(false)} /> : null}
      {confirm ? <ConfirmPhaseSheet s={confirm} onClose={() => setConfirm(null)} /> : null}
    </View>
  );
}

/* ---------- Detaliul unui tratament ---------- */

const CELL: Record<DoseStatus, (accent: string) => object> = {
  taken: (a) => ({ backgroundColor: a }),
  missed: () => ({ borderWidth: 1, borderColor: '#CFC6BB', borderStyle: 'dashed' }),
  upcoming: (a) => ({ borderWidth: 1.2, borderColor: a }),
  rest: () => ({}),
  completed: (a) => ({ backgroundColor: a }),
  none: () => ({}),
};

export function TreatmentSheet({ s, d, today, onClose, onEdit }: { s: Supplement; d: DoseData; today: LocalDate; onClose: () => void; onEdit: (s: Supplement) => void }) {
  const store = useStore();
  const a = accentOf(s);
  const p = treatmentProgress(s, d.logs, today);
  const startYm = (today < s.startDate ? s.startDate : today > (s.endDate ?? today) ? s.endDate! : today).slice(0, 7);
  const [ym, setYm] = useState(startYm);
  const [msg, setMsg] = useState<string | null>(null);
  const [y, m] = ym.split('-').map(Number);
  const n = daysInMonth(y, m);
  const first = `${ym}-01`;
  const lead = (weekday(first) + 6) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const shift = (dir: number) => { const dt = new Date(Date.UTC(y, m - 1 + dir, 1)); setYm(dt.toISOString().slice(0, 7)); };
  const minYm = s.startDate.slice(0, 7), maxYm = (s.endDate ?? today).slice(0, 7);
  const left = daysLeft(s, today);
  const box = s.stock?.unit === 'capsule' ? 30 : null;
  return (
    <BottomSheet title={s.name} onClose={onClose}>
      <T v="label">{[s.category, doseText(s.dose, s.doseUnit), s.slots.map((x) => x.time).join(', '), s.frequency.kind === 'every_n' ? (s.frequency.n === 2 ? 'o zi da, o zi nu' : `o dată la ${s.frequency.n} zile`) : s.frequency.kind === 'daily' ? 'zilnic' : 'în anumite zile'].filter(Boolean).join(' · ')}</T>
      <T v="label" style={{ fontSize: 12, marginTop: 2 }}>{longDate(s.startDate)} – {longDate(s.endDate!)}{p.finished ? ' · Completed' : ''}</T>
      <View style={{ marginTop: space.md }}><ProgressBar value={p.total ? p.taken / p.total : 0} color={a} height={4} label="Progres" /></View>
      <View style={st2.stats}>
        <Stat n={p.taken} l="administrate" />
        <Stat n={p.remaining} l="rămase" />
        <Stat n={pct(p.consistency)} l="consecvență" />
      </View>
      <T v="label" style={{ fontSize: 12, ...lining }}>{p.lastDate ? `Ultima administrare estimată: ${longDate(p.lastDate)}.` : ''}{p.missed ? ` ${p.missed} ${p.missed === 1 ? 'doză omisă' : 'doze omise'} — nu se dublează.` : ''}</T>

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.lg }}>
        <Pressable onPress={() => shift(-1)} disabled={ym <= minYm} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={[kitStyles.iconBtn, ym <= minYm && { opacity: 0.3 }]}><T v="heading">‹</T></Pressable>
        <T v="body" style={{ flex: 1, textAlign: 'center' }}>{monthName(m)} {y}</T>
        <Pressable onPress={() => shift(1)} disabled={ym >= maxYm} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, ym >= maxYm && { opacity: 0.3 }]}><T v="heading">›</T></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>{[1, 2, 3, 4, 5, 6, 0].map((w) => <T key={w} v="meta" style={{ flex: 1, textAlign: 'center', fontSize: 10 }}>{DAY_SHORT[w]}</T>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((c, i) => {
            const stt = c ? treatmentDayStatus(s, d.logs, c, today) : 'none';
            return (
              <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: 3 }} accessibilityLabel={c ? `${Number(c.slice(8))}: ${STATUS_LABEL[stt] || 'în afara tratamentului'}` : undefined}>
                {c ? (
                  <View style={[st2.mDay, CELL[stt](a), c === today && { borderWidth: 1.4, borderColor: colors.ink, borderStyle: 'solid' }]}>
                    {stt === 'taken' ? <Check size={13} color={colors.ink} strokeWidth={2} /> : <T v="label" style={{ fontSize: 12, color: stt === 'none' || stt === 'rest' ? colors.faint : colors.ink, ...lining }}>{Number(c.slice(8))}</T>}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
      <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Plin = Taken · contur = Upcoming · punctat = Missed · estompat = Rest day (nu contează la consecvență).</T>

      {s.instructions ? <T v="body" style={{ marginTop: space.lg, fontSize: 15 }}>{s.instructions}</T> : null}
      {s.stock?.enabled ? (
        <View style={[kitStyles.row, { marginTop: space.md }]}>
          <T v="label" style={{ flex: 1, ...lining }}>Stoc: {fmtQty(s.stock.qty)} {s.stock.unit}{left != null ? ` · ~${left} zile` : ''}</T>
          {box ? <Pressable onPress={async () => { await restock(store, s, box); setMsg(`+${box} ${s.stock!.unit}.`); }} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink, fontFamily: fonts.sansMedium }}>+ cutie nouă ({box})</T></Pressable> : null}
        </View>
      ) : (
        <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Stocul nu e urmărit. Îl poți porni din Editează (introduci tu câte capsule ai).</T>
      )}
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      <View style={kitStyles.actions}><Button label="Editează (oră, început, stoc)" variant="ghost" onPress={() => onEdit(s)} /></View>
    </BottomSheet>
  );
}

function Stat({ n, l }: { n: number | string; l: string }) {
  return (
    <View style={{ flex: 1 }}>
      <T style={{ fontFamily: fonts.serif, fontSize: 24, color: colors.ink, ...lining }}>{n}</T>
      <T v="label" style={{ fontSize: 12 }}>{l}</T>
    </View>
  );
}

/* ---------- Planul din consult ---------- */

function ConsultSetupSheet({ d, onClose }: { d: DoseData; onClose: () => void }) {
  const store = useStore();
  const have = consultPlanExists(d.supplements);
  const others = d.supplements.filter((s) => s.status === 'active' && !/sideral|zenyth|2000 ui/i.test(s.name));
  const [iron, setIron] = useState<number | null>(null);
  const [d3, setD3] = useState<number | null>(null);
  const [lib, setLib] = useState<string[]>(others.map((s) => s.id));
  const [done, setDone] = useState(false);
  if (done) {
    return (
      <BottomSheet title="Tratament adăugat" onClose={onClose} footer={<Button label="Închide" onPress={onClose} />}>
        <T style={{ fontFamily: fonts.serif, fontSize: 21, color: colors.ink }}>Totul e programat din 11 decembrie.</T>
        <T v="label" style={{ marginTop: space.sm }}>Notificări: 13:00 vitamina D, 16:00 fierul doar în zilele lui. Etapa de D3 2000 UI apare pe 11 martie, după ce confirmi produsul.</T>
      </BottomSheet>
    );
  }
  return (
    <BottomSheet title="Tratamentul din consult" onClose={onClose} footer={<Button label="Adaugă tratamentul" onPress={async () => { await setupConsultPlan(store, { ironStock: iron, d3Stock: d3, toLibrary: lib }); setDone(true); }} />}>
      {!have.iron ? <Line c="#D9AFA8" t="SiderAL Forte INT" s="2 capsule · 16:00 · o zi da, o zi nu · 11 dec 2026 – 10 mar 2027" /> : null}
      {!have.d3k2 ? <>
        <Line c="#D8BE84" t="Zenyth Vitamin D3 + K2 Forte" s="1 capsulă · 13:00, la prânz · zilnic · 11 dec 2026 – 10 mar 2027" />
        <Line c="#D8BE84" t="Vitamina D3 2000 UI" s="13:00 · zilnic · 11 mar – 30 apr 2027 · confirmi produsul înainte" />
      </> : null}
      <T v="meta" style={{ marginTop: space.lg }}>Stoc (opțional)</T>
      <T v="label" style={{ fontSize: 12, marginBottom: space.sm }}>Câte capsule ai acum? Lasă gol dacă nu vrei să urmărești stocul.</T>
      {!have.iron ? <View style={st2.qty}><T v="label" style={{ flex: 1 }}>SiderAL Forte</T><QuickNumber value={iron} onChange={setIron} step={30} label="Capsule SiderAL" width={52} /></View> : null}
      {!have.d3k2 ? <View style={st2.qty}><T v="label" style={{ flex: 1 }}>Zenyth D3 + K2</T><QuickNumber value={d3} onChange={setD3} step={30} label="Capsule Zenyth" width={52} /></View> : null}
      {others.length ? <>
        <T v="meta" style={{ marginTop: space.lg }}>Celelalte suplimente</T>
        <T v="label" style={{ fontSize: 12, marginBottom: space.xs }}>Rămân în bibliotecă, dar nu mai apar în programul zilnic. Le poți reactiva oricând.</T>
        {others.map((s) => {
          const on = lib.includes(s.id);
          return (
            <Pressable key={s.id} onPress={() => setLib(on ? lib.filter((x) => x !== s.id) : [...lib, s.id])} style={[kitStyles.row, { minHeight: 44 }]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <T v="body" style={{ flex: 1 }}>{s.name}</T>
              <T v="label" style={{ color: on ? colors.ink : colors.muted }}>{on ? 'în bibliotecă' : 'rămâne activ'}</T>
            </Pressable>
          );
        })}
      </> : null}
      <T v="label" style={{ fontSize: 12, marginTop: space.lg }}>Ora nu schimbă dozele și nu reprogramează singură dozele omise.</T>
    </BottomSheet>
  );
}

function Line({ c, t, s }: { c: string; t: string; s: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider }}>
      <View style={[st2.dot, { backgroundColor: c, marginTop: 7 }]} />
      <View style={{ flex: 1 }}><T v="body" style={{ fontFamily: fonts.sansMedium }}>{t}</T><T v="label" style={{ fontSize: 12 }}>{s}</T></View>
    </View>
  );
}

function ConfirmPhaseSheet({ s, onClose }: { s: Supplement; onClose: () => void }) {
  const store = useStore();
  const [name, setName] = useState(s.name);
  const [brand, setBrand] = useState(s.brand ?? '');
  const [qty, setQty] = useState<number | null>(null);
  return (
    <BottomSheet title="Confirmă produsul" onClose={onClose} footer={<Button label="Confirmă" disabled={!name.trim()} onPress={async () => {
      await confirmPhase(store, s, { name: name.trim(), brand: brand.trim() || null, stock: qty != null ? { enabled: true, qty, unit: 'doze', perDose: 1, threshold: 0, alertDays: 7 } : s.stock ?? null });
      onClose();
    }} />}>
      <T v="label">Începe pe {longDate(s.startDate)} · 2000 UI zilnic la 13:00, până pe {longDate(s.endDate!)}.</T>
      <Field label="Produsul cumpărat"><Input value={name} onChangeText={setName} accessibilityLabel="Denumire" /></Field>
      <Field label="Brand (opțional)"><Input value={brand} onChangeText={setBrand} accessibilityLabel="Brand" /></Field>
      <View style={st2.qty}><T v="label" style={{ flex: 1 }}>Câte doze ai (opțional)</T><QuickNumber value={qty} onChange={setQty} step={30} label="Doze" width={52} /></View>
      <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Doza o iei conform produsului; Ora doar îți amintește.</T>
    </BottomSheet>
  );
}

const st2 = StyleSheet.create({
  card: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  dot: { width: 8, height: 8, borderRadius: 4 },
  stats: { flexDirection: 'row', marginTop: space.md, marginBottom: space.sm },
  mDay: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  qty: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
});
