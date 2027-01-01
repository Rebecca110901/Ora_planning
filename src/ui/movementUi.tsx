/**
 * Movement — planul săptămânal recurent (plimbări, rutine pe zile), activitățile rapide și obiectivele de mișcare.
 * Ecranul secțiunii e în src/app/movement; rutinele recurente funcționează ca înainte, alături de program.
 */
import { Trash2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { newId } from '@/data/ids';
import { useProfile, useStore } from '@/data/StoreProvider';
import { isPlanDone, logActivity, movePlanned, plannedOn, QUICK_TYPES, saveWellnessSettings, setPlan, skipPlanned, TYPE_LABEL, type MovementData, type PlannedItem } from '@/domain/movement';
import { addDays, toLocalDate, weekday } from '@/domain/time';
import { defaultIntensity, INTENSITY_LABEL, moveWeek, MOVE_GOALS, phaseFor, splitDay } from '@/domain/wellnessDaily';
import type { Intensity, LocalDate, MovementType, PlanEntry } from '@/domain/types';
import { Button, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, kitStyles, ProgressBar } from './kit';
import { TimeField } from './pickers';
import { colors, fonts, hairline, lining, space } from './theme';
import { DAY_SHORT, QuickNumber, SAGE } from './wellnessUi';

const DAY_LONG = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];

/** Cele două obiective, fără dublarea minutelor: 30 min/zi ușor-mediu · 120 min/săptămână mediu-intens. */
export function MoveGoals({ d, sel, weekStart }: { d: MovementData; sel: LocalDate; weekStart: LocalDate }) {
  const g = d.settings?.moveGoals ?? MOVE_GOALS;
  const day = splitDay(d.workouts, sel, g.dailyMin);
  const wk = moveWeek(d.workouts, weekStart, g);
  return (
    <View style={{ gap: space.sm }}>
      <View>
        <View style={{ flexDirection: 'row' }}><T v="label" style={{ flex: 1, color: colors.ink }}>Mișcare zilnică</T><T v="label" style={lining}>{day.daily}/{g.dailyMin} min</T></View>
        <ProgressBar value={day.daily / g.dailyMin} color={SAGE} height={3} label="Mișcare zilnică" />
      </View>
      <View>
        <View style={{ flexDirection: 'row' }}><T v="label" style={{ flex: 1, color: colors.ink }}>Efort mediu-intens săptămâna asta</T><T v="label" style={lining}>{wk.intense}/{g.weeklyIntenseMin} min</T></View>
        <ProgressBar value={wk.intense / g.weeklyIntenseMin} color="#8FA487" height={3} label="Efort săptămânal" />
      </View>
      <T v="label" style={{ fontSize: 12 }}>{wk.activeDays} {wk.activeDays === 1 ? 'zi' : 'zile'} cu 30 de minute de mișcare săptămâna asta. Fiecare minut se numără o singură dată.</T>
    </View>
  );
}

/** Rutinele recurente ale unei zile (ex. plimbarea de la 18:15), cu Gata / Mută / Omite. */
export function PlannedRows({ d, date, today, onStart, onMsg, compact }: { compact?: boolean; d: MovementData; date: LocalDate; today: LocalDate; onStart: (p: PlannedItem) => void; onMsg: (x: string) => void }) {
  const store = useStore();
  const [move, setMove] = useState<PlannedItem | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); onMsg(ok); } catch (e) { onMsg((e as Error).message); } };
  return (
    <>
      {plannedOn(d, date).map((p) => {
        const done = isPlanDone(d, p);
        const min = p.routine.estMinutes ?? 30;
        return (
          <View key={p.key} style={compact ? null : s.planned}>
            <Pressable disabled={!compact || done} onPress={() => setOpenKey(openKey === p.key ? null : p.key)} accessibilityRole={compact ? 'button' : undefined} style={{ flexDirection: 'row', alignItems: compact ? 'center' : 'baseline', gap: space.sm, minHeight: compact ? 44 : undefined }}>
              <T style={{ flex: 1, fontFamily: fonts.serif, fontSize: compact ? 18 : 20, lineHeight: 25, color: colors.ink }}>{p.routine.name}</T>
              <T v="label" style={lining}>{done ? 'făcut ✓' : [p.time, `${min} min`].filter(Boolean).join(' · ')}</T>
            </Pressable>
            {!done && (!compact || openKey === p.key) ? (
              <View style={{ flexDirection: 'row', gap: space.xl }}>
                {date <= today ? (p.routine.exercises.length ? (date === today ? <Act label="Începe" onPress={() => onStart(p)} /> : null) : <Act label={`Gata · ${min} min`} onPress={() => run(() => logActivity(store, { type: p.routine.type, date, minutes: min, intensity: p.routine.intensity ?? defaultIntensity(p.routine.type), planKey: p.key, name: p.routine.name }), 'Notat.')} />) : null}
                <Act quiet label="Mută" onPress={() => setMove(p)} />
                <Act quiet label="Omite" onPress={() => run(() => skipPlanned(store, p), `${p.routine.name}: omis doar pe ${longDate(p.date)}.`)} />
              </View>
            ) : null}
          </View>
        );
      })}
      {move ? <MoveSheet p={move} today={today} onClose={() => setMove(null)} onMove={(to, t) => run(async () => { await movePlanned(store, move, to, t); setMove(null); }, `${move.routine.name}: mutat pe ${longDate(to)}.`)} /> : null}
    </>
  );
}
function Act({ label, onPress, quiet }: { label: string; onPress: () => void; quiet?: boolean }) {
  return <Pressable onPress={onPress} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><T v="label" style={quiet ? undefined : s.linkText}>{label}</T></Pressable>;
}

export function MoveSheet({ p, today, onClose, onMove }: { p: PlannedItem; today: LocalDate; onClose: () => void; onMove: (to: LocalDate, time: string | null) => void }) {
  const [to, setTo] = useState<LocalDate | null>(p.date < today ? today : addDays(p.date, 1));
  const [time, setTime] = useState<string | null>(p.time);
  return (
    <BottomSheet title={`Mută ${p.routine.name}`} onClose={onClose} footer={<Button label="Mută" disabled={!to} onPress={() => to && onMove(to, time)} />}>
      <T v="label">Se schimbă doar această dată; planul săptămânal rămâne la fel.</T>
      <Field label="Ziua"><Chips>{Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((x) => <Chip key={x} small label={`${DAY_SHORT[weekday(x)]} ${Number(x.slice(8))}`} selected={to === x} onPress={() => setTo(x)} />)}</Chips></Field>
      <Field label="Altă dată"><DateField label="Data" value={to} onChange={setTo} defaultDate={today} emptyLabel="—" /></Field>
      <TimeField label="Ora (opțional)" value={time} onChange={setTime} />
    </BottomSheet>
  );
}

/* ---------- Log activity ---------- */

export function LogActivitySheet({ date, onClose, onDone }: { date: LocalDate; onClose: () => void; onDone?: (m: string) => void }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [type, setType] = useState<MovementType>('walking');
  const [d, setD] = useState<LocalDate | null>(date);
  const [min, setMin] = useState<number | null>(null);
  const [intensity, setIntensity] = useState<Intensity | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const inten = intensity ?? defaultIntensity(type);
  return (
    <BottomSheet title="Log activity" onClose={onClose} footer={<Button label="Salvează" onPress={async () => {
      try { await logActivity(store, { type, date: d ?? today, minutes: min, intensity: inten }); onDone?.(`${TYPE_LABEL[type]} înregistrat.`); onClose(); } catch (e) { setErr((e as Error).message); }
    }} />}>
      <Chips>{QUICK_TYPES.map((t) => <Chip key={t} label={TYPE_LABEL[t]} selected={type === t} onPress={() => setType(t)} />)}</Chips>
      <Field label="Durata (opțional)">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
          <QuickNumber value={min} onChange={setMin} step={5} label="Minute" suffix="min" width={52} />
          <Chips>{[15, 30, 45, 60].map((m) => <Chip key={m} small label={`${m} min`} selected={min === m} onPress={() => setMin(m)} />)}</Chips>
        </View>
      </Field>
      <Field label="Intensitate" hint="Ușoară/medie → cele 30 min zilnice · medie/intensă → cele 120 min săptămânale">
        <Chips>{(['light', 'moderate', 'vigorous'] as Intensity[]).map((i) => <Chip key={i} small label={INTENSITY_LABEL[i]} selected={inten === i} onPress={() => setIntensity(i)} />)}</Chips>
      </Field>
      <Field label="Data"><DateField label="Data" value={d} onChange={setD} defaultDate={today} emptyLabel="Azi" /></Field>
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }}>{err}</T> : null}
    </BottomSheet>
  );
}

/* ---------- Training Plan ---------- */

export function PlanSheet({ d, onClose }: { d: MovementData; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const phases = [...(d.settings?.planPhases ?? [])].sort((a, b) => a.from.localeCompare(b.from));
  const todayL = toLocalDate(new Date(), profile.timezone);
  const [phaseId, setPhaseId] = useState<string | null>(phaseFor(d.settings, todayL)?.id ?? phases[0]?.id ?? null);
  const phasePlan = (id: string | null) => phases.find((p) => p.id === id)?.plan ?? d.settings?.plan ?? [];
  const [plan, setPlanState] = useState<PlanEntry[]>(phasePlan(phaseId));
  const [goal, setGoal] = useState<number | null>(d.settings?.weeklyGoal ?? null);
  const [reminder, setReminder] = useState<string | null>(d.settings?.workoutReminder ?? null);
  const [autoRest, setAutoRest] = useState(!!d.settings?.autoRest);
  const [rest, setRest] = useState<number | null>(d.settings?.defaultRestSec ?? 90);
  const [add, setAdd] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPlanState(phasePlan(phaseId)); }, [d.settings?.plan, d.settings?.planPhases, phaseId]);
  const order = profile.weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const routines = d.routines.filter((r) => !r.archived);
  const set = (id: string, ch: Partial<PlanEntry>) => setPlanState((xs) => xs.map((x) => (x.id === id ? { ...x, ...ch } : x)));
  const save = async () => {
    try {
      await setPlan(store, plan, phaseId);
      await saveWellnessSettings(store, { weeklyGoal: goal ? Math.round(goal) : null, workoutReminder: reminder, autoRest, defaultRestSec: Math.max(10, Math.round(rest ?? 90)) });
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <BottomSheet title="Plan săptămânal" onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={save} /></View>}>
      {phases.length > 1 ? (
        <View style={{ marginBottom: space.sm }}>
          <Chips>{phases.map((ph) => <Chip key={ph.id} small label={`${ph.label} · din ${longDate(ph.from).replace(/ \d{4}$/, '')}`} selected={phaseId === ph.id} onPress={async () => { await setPlan(store, plan, phaseId); setPhaseId(ph.id); }} />)}</Chips>
        </View>
      ) : null}
      <T v="label">Rutinele se repetă săptămânal. Mutarea sau omiterea unei zile o faci din calendar și nu schimbă săptămânile următoare.</T>
      {order.map((wd) => {
        const items = plan.filter((p) => p.weekday === wd);
        return (
          <View key={wd} style={s.planDay}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <T v="body" style={{ flex: 1, fontFamily: fonts.sansMedium }}>{DAY_LONG[wd]}</T>
              {routines.length ? <Pressable onPress={() => setAdd(wd)} accessibilityRole="button" hitSlop={8}><T v="label" style={s.linkText}>+ rutină</T></Pressable> : null}
            </View>
            {!items.length ? <T v="label" style={{ fontSize: 12 }}>Odihnă</T> : null}
            {items.map((p) => {
              const r = d.routines.find((x) => x.id === p.routineId);
              return (
                <View key={p.id} style={{ marginTop: space.sm, gap: space.xs }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <T style={{ flex: 1, fontFamily: fonts.serif, fontSize: 18, color: colors.ink }}>{r?.name ?? 'Rutină ștearsă'}</T>
                    <Pressable onPress={() => setPlanState((xs) => xs.filter((x) => x.id !== p.id))} accessibilityRole="button" accessibilityLabel="Scoate din plan" style={s.mini}><Trash2 size={16} color={colors.muted} strokeWidth={1.5} /></Pressable>
                  </View>
                  <TimeField label="Ora (opțional)" value={p.time ?? null} onChange={(v) => set(p.id, { time: v })} />
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <T v="label" style={{ flex: 1 }}>Apare în programul zilei (planner)</T>
                    <Switch value={p.showInPlanner} onValueChange={(v) => set(p.id, { showInPlanner: v })} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Apare în planner" />
                  </View>
                </View>
              );
            })}
          </View>
        );
      })}
      <T v="meta" style={{ marginTop: space.xl }}>Weekly goal (opțional)</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
        <QuickNumber value={goal} onChange={(v) => setGoal(v ? Math.min(21, Math.round(v)) : null)} step={1} label="Antrenamente pe săptămână" width={36} />
        <T v="label">antrenamente / activități pe săptămână</T>
      </View>
      <T v="meta" style={{ marginTop: space.xl }}>Memento (opțional)</T>
      <TimeField label="În zilele cu antrenament planificat" value={reminder} onChange={setReminder} />
      <T v="meta" style={{ marginTop: space.xl }}>Cronometru de odihnă</T>
      <View style={[kitStyles.row, { borderBottomWidth: 0 }]}>
        <T v="body" style={{ flex: 1 }}>Pornește automat după fiecare serie</T>
        <Switch value={autoRest} onValueChange={setAutoRest} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Odihnă automată" />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <QuickNumber value={rest} onChange={setRest} step={15} label="Secunde de odihnă" width={44} />
        <T v="label">secunde (implicit; un exercițiu poate avea propria pauză)</T>
      </View>
      {add != null ? (
        <BottomSheet title={`${DAY_LONG[add]} · alege rutina`} onClose={() => setAdd(null)}>
          {routines.map((r) => (
            <Pressable key={r.id} onPress={() => { setPlanState((xs) => [...xs, { id: newId(), weekday: add, routineId: r.id, time: null, showInPlanner: false }]); setAdd(null); }} accessibilityRole="button" style={kitStyles.row}>
              <T v="body">{r.name}</T>
            </Pressable>
          ))}
        </BottomSheet>
      ) : null}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  linkText: { color: colors.ink, fontFamily: fonts.sansMedium },
  mini: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  planDay: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  planned: { paddingTop: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider, paddingBottom: space.xs },
});
