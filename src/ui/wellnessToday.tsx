/**
 * Wellness · Today's Essentials, hidratare, somn și check-in-ul de duminică.
 * Calm, compact, fără presiune: nimic nu „se pierde”, nicio vină pentru o zi ratată.
 */
import { Pencil, Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { dayProgress } from '@/domain/dose';
import { addDays, localToInstant, toLocalDate, toLocalTime, weekday } from '@/domain/time';
import type { ActionLogEntry } from '@/data/store';
import type { HydrationLog, LocalDate, LocalTime, WellnessCheckin } from '@/domain/types';
import {
  addWater, CHECKIN, checkinDate, deleteWater, editWater, fmtHours, hydrationGoal, hydrationSettings, isDoubleTap, MOVE_GOALS, rampFrom, saveCheckin, saveSleep, saveWellnessSettings,
  sleepMinutes, sleepSettings, sleepStats, splitDay, undoWater, undoWaterAction, waterEntries, waterMessage, waterOn, waterStats, weekStartOf,
} from '@/domain/wellnessDaily';
import { waterLevel } from '@/domain/wellnessArt';
import { Button, StatusNote, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles, ProgressBar } from './kit';
import { TimeField } from './pickers';
import { colors, fonts, hairline, lining, radius, space } from './theme';
import { Carafe } from './wellnessArt';
import { DAY_SHORT, QuickNumber, useDoseData, useMovementData } from './wellnessUi';

export const BLUE = '#A9C2D6';
export const BLUE_DEEP = '#7FA2BE';
export const LAVENDER = '#BFB4D2';
const ROSE = '#D9AFA8';

const fmtMl = (n: number) => n.toLocaleString('ro-RO');

function useSettings() {
  return useCollection('wellnessSettings').filter((x) => !x.deletedAt)[0] ?? null;
}

/** Cifrele zilei (suplimente, apă, mișcare, somn) — o singură sursă pentru Home și Wellness. */
export function useWellnessDay(date: LocalDate) {
  const dd = useDoseData();
  const md = useMovementData();
  const water = useCollection('hydrationLogs');
  const sleep = useCollection('sleepLogs');
  const st = useSettings();
  return useMemo(() => {
    const dose = dayProgress(dd, date);
    const g = st?.moveGoals ?? MOVE_GOALS;
    const night = sleep.filter((s) => !s.deletedAt && s.date === date)[0] ?? null;
    return {
      dose, water: waterOn(water, date), waterGoal: hydrationGoal(st, date), move: splitDay(md.workouts, date, g.dailyMin), moveGoal: g.dailyMin,
      sleepMin: night ? sleepMinutes(night.bed, night.wake) : null, night,
    };
  }, [dd, md, water, sleep, st, date]);
}

/* ---------- Hidratare ---------- */

export function HydrationWidget({ date, compact }: { date: LocalDate; compact?: boolean }) {
  const store = useStore();
  const st = useSettings();
  const logs = useCollection('hydrationLogs');
  const h = hydrationSettings(st);
  const goal = hydrationGoal(st, date);
  const total = waterOn(logs, date);
  const level = waterLevel(total, goal);
  const [custom, setCustom] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const [history, setHistory] = useState(false);
  const { note, act, undo } = useWaterNote();
  const count = waterEntries(logs, date).length;
  const add = (ml: number) => { if (!isDoubleTap(date, ml)) void act(() => addWater(store, date, ml), `+${fmtMl(ml)} ml`); };
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <Carafe level={level} />
        <View style={{ flex: 1 }}>
          <T v="body" style={lining} accessibilityLabel={`${total} din ${goal} ml`}>{fmtMl(total)}{level != null ? ` / ${fmtMl(goal)}` : ''} ml</T>
          <View style={{ marginTop: space.sm }}><ProgressBar value={level} color={BLUE_DEEP} height={4} label="Hidratare" /></View>
          <View style={s.noteRow} accessibilityLiveRegion="polite">
            <T v="label" style={{ flex: 1, fontSize: 12, ...lining }}>{note?.text ?? (level == null ? 'Fără obiectiv setat' : total < goal ? `încă ${fmtMl(goal - total)} ml` : 'obiectiv atins')}</T>
            {note?.undo ? <SmallLink label="Anulează" onPress={undo} /> : count && !note ? <SmallLink quiet label="Istoric ›" a11y="Istoricul hidratării" onPress={() => setHistory(true)} /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space.md }}>
            <Pressable onPress={() => add(h.glassMl)} accessibilityRole="button" accessibilityLabel={`Adaugă ${h.glassMl} ml`} style={({ pressed }) => [s.hit, pressed && { opacity: 0.6 }]}><View style={s.add}><T v="label" style={{ color: colors.ink, fontFamily: fonts.sansMedium, ...lining }}>+{h.glassMl} ml</T></View></Pressable>
            <Pressable onPress={() => setMore(!more)} accessibilityRole="button" accessibilityState={{ expanded: more }} style={s.hit}><T v="label" style={{ color: colors.ink }}>{more ? 'Gata' : 'Altă cantitate'}</T></Pressable>
          </View>
        </View>
      </View>
      {!compact ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 16, color: colors.muted, marginTop: space.sm }}>{waterMessage(total, goal, date)}</T> : null}
      {more ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', marginTop: space.sm }}>
          <Chips>{[100, 200, 330, 500].map((ml) => <Chip key={ml} small selected={false} label={`${ml} ml`} onPress={() => add(ml)} />)}</Chips>
          <QuickNumber value={custom} onChange={setCustom} step={50} label="Mililitri" suffix="ml" width={52} />
          <Button label="Adaugă" variant="ghost" disabled={!custom} onPress={() => { add(custom ?? 0); setCustom(null); }} />
          {total ? <Pressable onPress={() => act(() => undoWater(store, date), 'Ultima înregistrare, ștearsă')} accessibilityRole="button" style={s.hit}><T v="label" style={{ fontSize: 13, color: colors.ink }}>Anulează ultima</T></Pressable> : null}
        </View>
      ) : null}
      {history ? <WaterHistory date={date} onClose={() => setHistory(false)} /> : null}
    </View>
  );
}

/** Mesajul scurt de după o înregistrare, cu „Anulează”; dispare singur. */
function useWaterNote() {
  const store = useStore();
  const [note, setNote] = useState<{ text: string; undo?: string } | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), note.undo ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [note]);
  const act = async (fn: () => Promise<ActionLogEntry | null>, text: string) => {
    try { const e = await fn(); if (e) setNote({ text, undo: e.id }); return true; } catch (e) { setNote({ text: (e as Error).message }); return false; }
  };
  const undo = async () => {
    const id = note?.undo;
    if (!id) return;
    setNote(null); // a doua atingere nu mai are ce anula
    try { await undoWaterAction(store, id); setNote({ text: 'Anulat' }); } catch (e) { setNote({ text: (e as Error).message }); }
  };
  return { note, act, undo };
}

function SmallLink({ label, onPress, quiet, a11y }: { label: string; onPress: () => void; quiet?: boolean; a11y?: string }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y ?? label} style={({ pressed }) => [s.smallLink, pressed && { opacity: 0.6 }]}><T v="label" style={{ fontSize: 12, color: quiet ? colors.muted : colors.ink, fontFamily: quiet ? fonts.sans : fonts.sansMedium }}>{label}</T></Pressable>;
}

/** Înregistrările unei zile: ora și cantitatea, fiecare cu editare și ștergere. */
export function WaterHistory({ date, onClose }: { date: LocalDate; onClose: () => void }) {
  const store = useStore();
  const tz = useProfile().timezone;
  const list = waterEntries(useCollection('hydrationLogs'), date);
  const goal = hydrationGoal(useSettings(), date);
  const total = list.reduce((n, x) => n + x.ml, 0);
  const { note, act, undo } = useWaterNote();
  const [edit, setEdit] = useState<{ id: string; ml: number | null; time: LocalTime | null } | null>(null);
  // o cantitate trecută mai târziu, pentru o zi încheiată, nu are o oră reală
  const timeOf = (x: HydrationLog) => (toLocalDate(x.at, tz) === date ? toLocalTime(x.at, tz) : null);
  const save = async (x: HydrationLog) => {
    if (!edit) return;
    const at = edit.time && edit.time !== timeOf(x) ? localToInstant(date, edit.time, tz).toISOString() : x.at;
    if (await act(() => editWater(store, x.id, { ml: edit.ml ?? 0, at }), 'Înregistrare corectată')) setEdit(null);
  };
  return (
    <BottomSheet title="Hydration" onClose={onClose}>
      <T v="label" style={lining}>{longDate(date)} · {fmtMl(total)}{goal > 0 ? ` / ${fmtMl(goal)}` : ''} ml</T>
      <View style={s.noteRow} accessibilityLiveRegion="polite">
        <T v="label" style={{ flex: 1, fontSize: 12 }}>{note?.text ?? ''}</T>
        {note?.undo ? <SmallLink label="Anulează" onPress={undo} /> : null}
      </View>
      {list.map((x) => (
        <View key={x.id} style={{ borderTopWidth: hairline, borderTopColor: colors.divider }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
            <T v="label" style={{ width: 64, ...lining }}>{timeOf(x) ?? 'ulterior'}</T>
            <T v="body" style={{ flex: 1, ...lining }}>{fmtMl(x.ml)} ml</T>
            <Pressable onPress={() => setEdit(edit?.id === x.id ? null : { id: x.id, ml: x.ml, time: timeOf(x) })} accessibilityRole="button" accessibilityLabel={`Editează ${x.ml} ml${timeOf(x) ? `, ${timeOf(x)}` : ''}`} style={kitStyles.iconBtn}><Pencil size={15} color={colors.muted} strokeWidth={1.5} /></Pressable>
            <Pressable onPress={() => { setEdit(null); void act(() => deleteWater(store, x.id), `${fmtMl(x.ml)} ml, șterși`); }} accessibilityRole="button" accessibilityLabel={`Șterge ${x.ml} ml${timeOf(x) ? `, ${timeOf(x)}` : ''}`} style={kitStyles.iconBtn}><Trash2 size={15} color={colors.muted} strokeWidth={1.5} /></Pressable>
          </View>
          {edit?.id === x.id ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, paddingBottom: space.md }}>
              <QuickNumber value={edit.ml} onChange={(ml) => setEdit({ ...edit, ml })} step={50} label="Mililitri" suffix="ml" width={52} />
              {timeOf(x) ? <View style={{ width: 138 }}><TimeField label="Ora" value={edit.time} onChange={(time) => setEdit({ ...edit, time })} /></View> : null}
              <SmallLink label="Salvează" a11y="Salvează corectura" onPress={() => void save(x)} />
            </View>
          ) : null}
        </View>
      ))}
      {!list.length ? <T v="label">Nicio înregistrare în această zi.</T> : null}
    </BottomSheet>
  );
}

export function HydrationSheet({ today, onClose }: { today: LocalDate; onClose: () => void }) {
  const store = useStore();
  const st = useSettings();
  const logs = useCollection('hydrationLogs');
  const h = hydrationSettings(st);
  const ws = weekStartOf(today);
  const week = waterStats(logs, ws, addDays(ws, 6), today);
  const month = waterStats(logs, `${today.slice(0, 8)}01`, today, today);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const max = Math.max(hydrationGoal(st, today), ...days.map((d) => waterOn(logs, d)));
  const [day, setDay] = useState<LocalDate | null>(null);
  const [goal, setGoal] = useState<number | null>(h.goalMl);
  const [r1, setR1] = useState<LocalTime | null>(h.reminders[0] ?? null);
  const [r2, setR2] = useState<LocalTime | null>(h.reminders[1] ?? null);
  const [ramp, setRamp] = useState(h.ramp.length > 0);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    await saveWellnessSettings(store, { hydration: { ...h, goalMl: Math.max(250, Math.round(goal ?? 2000)), reminders: [r1, r2].filter((x): x is string => !!x).slice(0, 2), ramp: ramp ? (h.ramp.length ? h.ramp : rampFrom(today)) : [] } }, 'Hidratare: setări');
    setMsg('Salvat.');
  };
  return (
    <BottomSheet title="Hydration" onClose={onClose} footer={<Button label="Salvează setările" onPress={save} />}>
      <View style={s.statsRow}>
        <Stat n={`${week.avg}`} l="ml/zi săptămâna asta" />
        <Stat n={`${month.avg}`} l="ml/zi luna asta" />
      </View>
      <View style={s.bars}>
        {days.map((d) => {
          const v = waterOn(logs, d);
          return (
            <Pressable key={d} onPress={() => setDay(d)} disabled={!v} style={{ flex: 1, alignItems: 'center' }} accessibilityRole="button" accessibilityLabel={`${longDate(d)}: ${v} ml`}>
              <View style={s.barTrack}><View style={[s.bar, { height: `${Math.round((v / max) * 100)}%`, backgroundColor: v >= hydrationGoal(st, d) ? BLUE_DEEP : BLUE }]} /></View>
              <T v="label" style={{ fontSize: 9, marginTop: 2 }}>{DAY_SHORT[weekday(d)].slice(0, 1)}</T>
            </Pressable>
          );
        })}
      </View>
      <T v="label" style={{ fontSize: 12 }}>Ultimele 14 zile. Mai închis = obiectivul zilei atins. Atinge o zi pentru înregistrările ei.</T>

      <T v="meta" style={{ marginTop: space.lg }}>Obiectiv</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
        <QuickNumber value={goal} onChange={setGoal} step={250} label="Obiectiv zilnic" suffix="ml" width={60} />
        <T v="label" style={{ fontSize: 12, flex: 1 }}>recomandat ~2000 ml</T>
      </View>
      <View style={[kitStyles.row, { marginTop: space.sm }]}>
        <View style={{ flex: 1 }}>
          <T v="body">Creștere treptată</T>
          <T v="label" style={{ fontSize: 12 }}>1000 → 1250 → 1500 → 2000 ml, câte o săptămână. Orientativ, nu o limită.</T>
        </View>
        <Switch value={ramp} onValueChange={setRamp} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Creștere treptată" />
      </View>
      {ramp && h.ramp.length ? <T v="label" style={{ fontSize: 12 }}>{h.ramp.map((x) => `${longDate(x.from).replace(/ \d{4}$/, '')}: ${x.ml} ml`).join(' · ')}</T> : null}
      <T v="meta" style={{ marginTop: space.lg }}>Notificări (maximum două, opțional)</T>
      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.sm }}>
        <View style={{ flex: 1 }}><TimeField label="Prima" value={r1} onChange={setR1} /></View>
        <View style={{ flex: 1 }}><TimeField label="A doua" value={r2} onChange={setR2} /></View>
      </View>
      <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Lasă gol ca să nu primești nimic. Nu vin dacă obiectivul e deja atins.</T>
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Program orientativ: 06:45, 09:00, 11:00, 13:00, 15:00, 17:00, 19:00, 21:00 — câte 250 ml.</T>
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      {day ? <WaterHistory date={day} onClose={() => setDay(null)} /> : null}
    </BottomSheet>
  );
}

function Stat({ n, l }: { n: string; l: string }) {
  return (
    <View style={{ flex: 1 }}>
      <T style={{ fontFamily: fonts.serif, fontSize: 26, color: colors.ink, ...lining }}>{n}</T>
      <T v="label" style={{ fontSize: 12 }}>{l}</T>
    </View>
  );
}

/* ---------- Somn ---------- */

export function Dots({ value, onChange, color = LAVENDER, label }: { value: number | null | undefined; onChange: (v: number) => void; color?: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={label}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable key={i} onPress={() => onChange(i)} accessibilityRole="radio" accessibilityState={{ selected: value === i }} accessibilityLabel={`${label} ${i} din 5`} hitSlop={4} style={s.dotHit}>
          <View style={[s.dot5, value != null && i <= value && { backgroundColor: color, borderColor: color }]} />
        </Pressable>
      ))}
    </View>
  );
}

/** În Evening Review: „Cum ai dormit azi-noapte?” — o atingere; orele vin din program. */
export function EveningWellness() {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const st = useSettings();
  const sl = sleepSettings(st);
  const night = useCollection('sleepLogs').filter((x) => !x.deletedAt && x.date === today)[0] ?? null;
  const [edit, setEdit] = useState(false);
  const [bed, setBed] = useState<string | null>(night?.bed ?? sl.bedtime);
  const [wake, setWake] = useState<string | null>(night?.wake ?? sl.wake);
  const [checkin, setCheckin] = useState(false);
  const sunday = weekday(today) === 0;
  const doneCheckin = useCollection('wellnessCheckins').some((c) => !c.deletedAt && c.date === today);
  return (
    <View style={{ marginTop: space.sm, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <T v="label" style={{ flex: 1, fontSize: 13 }}>Cum ai dormit azi-noapte?{night ? ` · ${fmtHours(sleepMinutes(night.bed, night.wake))}` : ''}</T>
        <Dots value={night?.quality} label="Calitatea somnului" onChange={(q) => saveSleep(store, { date: today, bed: night?.bed ?? bed ?? sl.bedtime, wake: night?.wake ?? wake ?? sl.wake, quality: q })} />
      </View>
      <Pressable onPress={() => setEdit(!edit)} accessibilityRole="button" style={{ minHeight: 28, justifyContent: 'center' }}>
        <T v="label" style={{ fontSize: 12 }}>{night ? `${night.bed} → ${night.wake}` : `${sl.bedtime} → ${sl.wake}`} · {edit ? 'gata' : 'altă oră'}</T>
      </Pressable>
      {edit ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}><TimeField label="Culcare" value={bed} onChange={setBed} /></View>
          <View style={{ flex: 1 }}><TimeField label="Trezire" value={wake} onChange={setWake} /></View>
          <Button label="Salvează" variant="ghost" disabled={!bed || !wake} onPress={async () => { await saveSleep(store, { date: today, bed: bed!, wake: wake!, quality: night?.quality ?? null }); setEdit(false); }} />
        </View>
      ) : null}
      <T v="label" style={{ fontSize: 12 }}>Skincare, lectură, relaxare — și ecranele deoparte. Somn pe la {sl.bedtime}.</T>
      {sunday ? (
        <Pressable onPress={() => setCheckin(true)} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}>
          <T v="label" style={{ color: colors.primary, fontFamily: fonts.sansSemi }}>{doneCheckin ? 'Weekly check-in ✓ · vezi' : 'Weekly check-in · 1 minut →'}</T>
        </Pressable>
      ) : null}
      {checkin ? <CheckinSheet date={checkinDate(today)} onClose={() => setCheckin(false)} /> : null}
    </View>
  );
}

export function SleepSheet({ today, onClose }: { today: LocalDate; onClose: () => void }) {
  const store = useStore();
  const st = useSettings();
  const sl = sleepSettings(st);
  const logs = useCollection('sleepLogs');
  const ws = weekStartOf(today);
  const week = sleepStats(logs, ws, addDays(ws, 6));
  const month = sleepStats(logs, `${today.slice(0, 8)}01`, today);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const [bed, setBed] = useState<string | null>(sl.bedtime);
  const [wake, setWake] = useState<string | null>(sl.wake);
  const [target, setTarget] = useState<number | null>(sl.targetHours);
  const [wind, setWind] = useState<string | null>(sl.windDown);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <BottomSheet title="Sleep & Recovery" onClose={onClose} footer={<Button label="Salvează" onPress={async () => { await saveWellnessSettings(store, { sleep: { targetHours: Math.max(5, Math.min(12, target ?? 8)), bedtime: bed ?? sl.bedtime, wake: wake ?? sl.wake, windDown: wind } }, 'Somn: setări'); setMsg('Salvat.'); }} />}>
      <View style={s.statsRow}>
        <Stat n={week.avgMin != null ? fmtHours(week.avgMin) : '—'} l="media săptămânii" />
        <Stat n={month.avgMin != null ? fmtHours(month.avgMin) : '—'} l="media lunii" />
        <Stat n={month.avgQuality != null ? month.avgQuality.toFixed(1).replace('.', ',') : '—'} l="calitate (1–5)" />
      </View>
      <View style={s.bars}>
        {days.map((d) => {
          const l = logs.find((x) => !x.deletedAt && x.date === d);
          const m = l ? sleepMinutes(l.bed, l.wake) : 0;
          return (
            <View key={d} style={{ flex: 1, alignItems: 'center' }} accessibilityLabel={`${longDate(d)}: ${l ? fmtHours(m) : 'fără date'}`}>
              <View style={s.barTrack}><View style={[s.bar, { height: `${Math.round(Math.min(1, m / 600) * 100)}%`, backgroundColor: m >= 420 ? colors.lavender : LAVENDER }]} /></View>
              <T v="label" style={{ fontSize: 9, marginTop: 2 }}>{DAY_SHORT[weekday(d)].slice(0, 1)}</T>
            </View>
          );
        })}
      </View>
      <T v="label" style={{ fontSize: 12 }}>{month.nights ? `${month.atLeast7} din ${month.nights} nopți cu cel puțin 7 ore luna asta.` : 'Notezi somnul seara, în Evening Review, dintr-o atingere.'}</T>
      <T v="meta" style={{ marginTop: space.lg }}>Programul tău</T>
      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.sm }}>
        <View style={{ flex: 1 }}><Field label="Culcare"><TimeField label="Culcare" value={bed} onChange={setBed} /></Field></View>
        <View style={{ flex: 1 }}><Field label="Trezire"><TimeField label="Trezire" value={wake} onChange={setWake} /></Field></View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <T v="label" style={{ flex: 1 }}>Obiectiv personal</T>
        <QuickNumber value={target} onChange={setTarget} step={0.5} label="Ore de somn" suffix="h" width={44} />
      </View>
      <Field label="Notificare pentru rutina de seară (opțional)" hint="Una singură, discretă. Gol = fără notificare."><TimeField label="Rutina de seară" value={wind} onChange={setWind} /></Field>
      {msg ? <StatusNote>{msg}</StatusNote> : null}
    </BottomSheet>
  );
}

/* ---------- Weekly check-in ---------- */

export function CheckinSheet({ date, onClose }: { date: LocalDate; onClose: () => void }) {
  const store = useStore();
  const list = useCollection('wellnessCheckins').filter((c) => !c.deletedAt);
  const cur = list.find((c) => c.date === date);
  const prev = list.filter((c) => c.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
  const [scores, setScores] = useState<WellnessCheckin['scores']>(cur?.scores ?? {});
  const [note, setNote] = useState(cur?.note ?? '');
  const [saved, setSaved] = useState(false);
  if (saved) {
    return (
      <BottomSheet title="Weekly check-in" onClose={onClose} footer={<Button label="Închide" onPress={onClose} />}>
        <T style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.ink }}>Small steps, meaningful changes.</T>
        <T v="label" style={{ marginTop: space.sm }}>Evoluția o vezi în Wellness › My Progress.</T>
      </BottomSheet>
    );
  }
  return (
    <BottomSheet title="Weekly check-in" onClose={onClose} footer={<Button label="Salvează" disabled={!Object.keys(scores).length} onPress={async () => { await saveCheckin(store, date, scores, note); setSaved(true); }} />}>
      <T v="label" style={{ marginBottom: space.sm }}>Săptămâna care se încheie pe {longDate(date)}. 1 = puțin · 5 = mult.</T>
      {CHECKIN.map((c) => (
        <View key={c.key} style={s.ciRow}>
          <View style={{ flex: 1 }}>
            <T v="body" style={{ fontSize: 15 }}>{c.label}</T>
            <T v="label" style={{ fontSize: 11 }}>{c.low} → {c.high}{prev?.scores[c.key] != null ? ` · data trecută: ${prev.scores[c.key]}` : ''}</T>
          </View>
          <Dots value={scores[c.key]} onChange={(v) => setScores({ ...scores, [c.key]: v })} color={c.key === 'digestion' || c.key === 'bloating' || c.key === 'stress' ? ROSE : colors.sage} label={c.label} />
        </View>
      ))}
      <Field label="Observații (opțional)"><Input value={note} onChangeText={setNote} multiline placeholder="ex. M-am trezit mai ușor dimineața." accessibilityLabel="Observații" /></Field>
      <T v="label" style={{ fontSize: 12 }}>Doar pentru tine. Ora nu interpretează medical răspunsurile.</T>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  noteRow: { flexDirection: 'row', alignItems: 'center', minHeight: 32, marginTop: 2 },
  smallLink: { minHeight: 44, marginVertical: -6, paddingLeft: space.sm, justifyContent: 'center' },
  hit: { minHeight: 44, justifyContent: 'center' },
  add: { height: 36, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.primary, justifyContent: 'center' },
  statsRow: { flexDirection: 'row', marginBottom: space.md },
  bars: { flexDirection: 'row', gap: 3, height: 80, alignItems: 'flex-end', marginBottom: space.xs },
  barTrack: { width: '100%', height: 64, justifyContent: 'flex-end', backgroundColor: '#F1EDE6', borderRadius: 3, overflow: 'hidden' },
  bar: { width: '100%', borderRadius: 3 },
  dotHit: { width: 26, height: 32, alignItems: 'center', justifyContent: 'center' },
  dot5: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.2, borderColor: colors.divider },
  ciRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 8, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
