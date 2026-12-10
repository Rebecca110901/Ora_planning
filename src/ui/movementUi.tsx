/**
 * Movement — Move with intention.
 * Pagina: calendarul săptămânii · Today's Movement · Weekly Goal · My Routines / Training Plan / Workout History.
 * Rutinele și planul se editează în sheet-uri; antrenamentul activ are ecranul lui (/wellness/workout).
 */
import { router } from 'expo-router';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { newId } from '@/data/ids';
import { useProfile, useStore } from '@/data/StoreProvider';
import {
  activeWorkout, addPlannedOn, dayKind, doneWorkouts, duplicateRoutine, isPlanDone, logActivity, missedRecently, movePlanned, plannedOn,
  QUICK_TYPES, saveRoutine, saveWellnessSettings, setPlan, setRoutineArchived, skipPlanned, startWorkout, TYPE_LABEL, weekProgress,
  type MovementData, type PlannedItem, type RoutineDraft,
} from '@/domain/movement';
import { addDays, toLocalDate, weekday } from '@/domain/time';
import { defaultIntensity, INTENSITY_LABEL, moveWeek, MOVE_GOALS, phaseFor, setupMovementPlan, splitDay } from '@/domain/wellnessDaily';
import type { ExerciseTemplate, Intensity, LocalDate, MovementType, PlanEntry, WorkoutRoutine } from '@/domain/types';
import { Button, StatusNote, T } from './components';
import { longDate, startOfWeek } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar } from './kit';
import { TimeField } from './pickers';
import { colors, fonts, hairline, lining, radius, space } from './theme';
import { DAY_SHORT, QuickNumber, SAGE, WeekRow } from './wellnessUi';

const DAY_LONG = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];

/** Cele două obiective, fără dublarea minutelor: 30 min/zi ușor-mediu · 120 min/săptămână mediu-intens. */
function MoveGoals({ d, sel, weekStart }: { d: MovementData; sel: LocalDate; weekStart: LocalDate }) {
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

export function MovementTab({ d }: { d: MovementData }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [sel, setSel] = useState(today);
  const [ws, setWs] = useState(startOfWeek(today, profile.weekStartsOn));
  const [sheet, setSheet] = useState<null | 'routines' | 'plan' | 'log' | 'pick'>(null);
  const [move, setMove] = useState<PlannedItem | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const active = activeWorkout(d);
  const planned = plannedOn(d, sel);
  const done = doneWorkouts(d, sel);
  const wp = weekProgress(d, startOfWeek(today, profile.weekStartsOn));
  const missed = sel === today ? missedRecently(d, today) : [];
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) setMsg(ok); } catch (e) { setMsg((e as Error).message); } };
  const start = async (p?: PlannedItem, routine?: WorkoutRoutine) => {
    await startWorkout(store, d, { date: today, routine: p?.routine ?? routine ?? null, planKey: p && p.date === today ? p.key : null });
    router.push('/wellness/workout');
  };

  return (
    <View>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.muted, marginBottom: space.md }}>Move with intention.</T>
      <WeekRow weekStart={ws} selected={sel} today={today} onSelect={setSel}
        onShift={(dir) => { const n = addDays(ws, 7 * dir); setWs(n); setSel(n <= today && today <= addDays(n, 6) ? today : n); }}
        mark={(x) => {
          const k = dayKind(d, x, today);
          return k === 'done' ? { fill: SAGE, label: 'antrenament făcut' } : k === 'planned' ? { ring: SAGE, label: 'antrenament planificat' } : k === 'missed' ? { ring: colors.divider, label: 'planificat, neînregistrat' } : { label: 'zi de odihnă' };
        }} />

      {active ? (
        <Pressable onPress={() => router.push('/wellness/workout')} accessibilityRole="button" style={[s.card, { borderColor: SAGE }]}>
          <T v="meta" style={{ color: SAGE }}>{active.status === 'paused' ? 'Pe pauză' : 'În desfășurare'}</T>
          <T style={s.cardTitle}>{active.name}</T>
          <T v="label">Continuă de unde ai rămas ›</T>
        </Pressable>
      ) : null}

      <T style={s.h}>{sel === today ? "Today's Movement" : `${DAY_LONG[weekday(sel)]}, ${longDate(sel).replace(/ \d{4}$/, '')}`}</T>
      {done.map((w) => (
        <View key={w.id} style={s.doneRow}>
          <T style={{ fontFamily: fonts.serif, fontSize: 20, color: colors.ink, flex: 1 }}>{w.name}</T>
          <T v="label">{w.minutes ? `${w.minutes} min · ` : ''}✓</T>
        </View>
      ))}
      {planned.filter((p) => !isPlanDone(d, p)).map((p) => (
        <View key={p.key} style={s.card}>
          <T style={s.cardTitle}>{p.routine.name}</T>
          <T v="label">{TYPE_LABEL[p.routine.type]} · intensitate {INTENSITY_LABEL[p.routine.intensity ?? defaultIntensity(p.routine.type)]}{p.routine.exercises.length ? ` · ${p.routine.exercises.length} exerciții` : ''}{p.routine.estMinutes ? ` · ~${p.routine.estMinutes} min` : ''}{p.time ? ` · ${p.time}` : ''}</T>
          {p.movedFrom ? <T v="label" style={{ fontSize: 12 }}>mutat de pe {longDate(p.movedFrom)}</T> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.md, flexWrap: 'wrap' }}>
            {sel <= today && !p.routine.exercises.length ? <Button label={`Gata · ${p.routine.estMinutes ?? 30} min`} onPress={() => run(() => logActivity(store, { type: p.routine.type, date: sel, minutes: p.routine.estMinutes ?? 30, intensity: p.routine.intensity ?? defaultIntensity(p.routine.type), planKey: p.key, name: p.routine.name }), 'Bravo! Notat.')} /> : null}
            {sel === today && !active && p.routine.exercises.length ? <Button label="Start workout" onPress={() => start(p)} /> : null}
            {sel >= today ? <Pressable onPress={() => setMove(p)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Mută</T></Pressable> : null}
            {sel >= today ? <Pressable onPress={() => run(() => skipPlanned(store, p), `${p.routine.name} omis doar pentru ${longDate(p.date)}.`)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Omite</T></Pressable> : null}
          </View>
        </View>
      ))}
      {!planned.length && !done.length ? (
        <View style={{ paddingVertical: space.sm }}>
          <T style={{ fontFamily: fonts.serifItalic, fontSize: 19, color: colors.muted }}>{sel >= today ? 'Make room for movement, or enjoy a little rest.' : 'O zi de odihnă.'}</T>
        </View>
      ) : null}
      {sel === today && !active ? (
        <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.sm }}>
          <Pressable onPress={() => setSheet('pick')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>{planned.some((p) => !isPlanDone(d, p)) ? 'Alt antrenament' : 'Start a workout'}</T></Pressable>
          <Pressable onPress={() => setSheet('log')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Log activity</T></Pressable>
        </View>
      ) : sel !== today ? (
        <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.sm }}>
          {sel > today ? <Pressable onPress={() => setSheet('pick')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Planifică o rutină aici</T></Pressable> : null}
          {sel <= today ? <Pressable onPress={() => setSheet('log')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Log activity</T></Pressable> : null}
        </View>
      ) : null}

      {missed.map((p) => (
        <View key={p.key} style={[kitStyles.box, { marginTop: space.lg }]}>
          <T v="label" style={{ color: colors.ink }}>{p.routine.name} de ieri nu e înregistrat. Îl muți sau îl lași?</T>
          <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.sm, flexWrap: 'wrap' }}>
            <Pressable onPress={() => run(() => movePlanned(store, p, today), `${p.routine.name} mutat pe azi.`)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Mută pe azi</T></Pressable>
            <Pressable onPress={() => setMove(p)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Altă zi</T></Pressable>
            <Pressable onPress={() => run(() => skipPlanned(store, p), 'Lăsat așa.')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Omite</T></Pressable>
          </View>
        </View>
      ))}

      <T style={s.h}>Weekly Goal</T>
      <MoveGoals d={d} sel={sel} weekStart={startOfWeek(sel, profile.weekStartsOn)} />
      {!d.settings?.planPhases?.length ? (
        <Pressable onPress={() => run(() => setupMovementPlan(store, today), 'Planul e pregătit: plimbări 30 min la 18:15 în decembrie, sală din ianuarie. Îl poți schimba din Training Plan.')} style={[kitStyles.box, { marginTop: space.md }]} accessibilityRole="button">
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Pregătește planul din consult</T>
          <T v="label" style={{ fontSize: 12 }}>Decembrie: plimbare 30 min la 18:15 · Din ianuarie: sală L/Mi/V + plimbări · editabil</T>
        </Pressable>
      ) : null}
      {wp.goal ? (
        <>
          <ProgressBar value={Math.min(1, wp.done / wp.goal)} color={SAGE} height={3} label="Obiectiv săptămânal" />
          <T v="label" style={{ marginTop: space.sm }}>{wp.done} of {wp.goal} workouts completed</T>
        </>
      ) : null}

      <View style={s.links}>
        {[['My Routines', () => setSheet('routines')], ['Training Plan', () => setSheet('plan')], ['Workout History', () => router.push('/wellness/history')]].map(([label, fn]) => (
          <Pressable key={label as string} onPress={fn as () => void} accessibilityRole="button" style={s.navRow}>
            <T v="body" style={{ flex: 1 }}>{label as string}</T><T v="label">›</T>
          </Pressable>
        ))}
      </View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {sheet === 'routines' ? <RoutinesSheet d={d} onClose={() => setSheet(null)} /> : null}
      {sheet === 'plan' ? <PlanSheet d={d} onClose={() => setSheet(null)} /> : null}
      {sheet === 'log' ? <LogActivitySheet date={sel <= today ? sel : today} onClose={() => setSheet(null)} onDone={setMsg} /> : null}
      {sheet === 'pick' ? (
        <BottomSheet title={sel === today ? 'Start a workout' : `Planifică pe ${longDate(sel)}`} onClose={() => setSheet(null)}>
          {d.routines.filter((r) => !r.archived).map((r) => (
            <Pressable key={r.id} onPress={async () => { setSheet(null); if (sel === today) await start(undefined, r); else await run(() => addPlannedOn(store, sel, r.id, null), `${r.name} planificat pe ${longDate(sel)}.`); }} accessibilityRole="button" style={kitStyles.row}>
              <View style={{ flex: 1 }}><T v="body">{r.name}</T><T v="label" style={{ fontSize: 12 }}>{TYPE_LABEL[r.type]} · {r.exercises.length} exerciții</T></View>
            </Pressable>
          ))}
          {sel === today ? <Pressable onPress={async () => { setSheet(null); await start(); }} accessibilityRole="button" style={kitStyles.row}><T v="body">Antrenament liber (fără rutină)</T></Pressable> : null}
          {!d.routines.some((r) => !r.archived) ? <T v="label" style={{ marginTop: space.sm }}>Nu ai încă rutine — creează una în My Routines.</T> : null}
        </BottomSheet>
      ) : null}
      {move ? <MoveSheet p={move} today={today} onClose={() => setMove(null)} onMove={(to, t) => run(async () => { await movePlanned(store, move, to, t); setMove(null); }, `${move.routine.name} mutat pe ${longDate(to)}.`)} /> : null}
    </View>
  );
}

function MoveSheet({ p, today, onClose, onMove }: { p: PlannedItem; today: LocalDate; onClose: () => void; onMove: (to: LocalDate, time: string | null) => void }) {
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

/* ---------- My Routines ---------- */

function RoutinesSheet({ d, onClose }: { d: MovementData; onClose: () => void }) {
  const store = useStore();
  const [edit, setEdit] = useState<WorkoutRoutine | 'new' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const list = d.routines.filter((r) => showArchived || !r.archived);
  return (
    <BottomSheet title="My Routines" onClose={onClose} footer={<Button label="Rutină nouă" onPress={() => setEdit('new')} />}>
      {list.map((r) => (
        <View key={r.id} style={[kitStyles.row, r.archived && { opacity: 0.55 }]}>
          <Pressable onPress={() => setEdit(r)} style={{ flex: 1 }} accessibilityRole="button">
            <T style={{ fontFamily: fonts.serif, fontSize: 19, color: colors.ink }}>{r.name}</T>
            <T v="label" style={{ fontSize: 12 }}>{TYPE_LABEL[r.type]} · {r.exercises.length} exerciții{r.estMinutes ? ` · ~${r.estMinutes} min` : ''}{r.archived ? ' · arhivată' : ''}</T>
          </Pressable>
          <Pressable onPress={() => duplicateRoutine(store, r)} accessibilityRole="button" accessibilityLabel={`Duplică ${r.name}`} style={kitStyles.iconBtn}><Copy size={17} color={colors.muted} strokeWidth={1.5} /></Pressable>
          <Pressable onPress={() => setRoutineArchived(store, r, !r.archived)} accessibilityRole="button" hitSlop={6}><T v="label">{r.archived ? 'Readu' : 'Arhivează'}</T></Pressable>
        </View>
      ))}
      {!d.routines.length ? <T v="label">Creează o rutină o singură dată (ex. Lower Body, Pilates) și o refolosești oricând. Exercițiile și greutățile se precompletează apoi singure.</T> : null}
      {d.routines.some((r) => r.archived) ? <Pressable onPress={() => setShowArchived((x) => !x)} style={s.link} accessibilityRole="button"><T v="label">{showArchived ? 'Ascunde arhivate' : 'Arată arhivate'}</T></Pressable> : null}
      {edit ? <RoutineForm routine={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
    </BottomSheet>
  );
}

const TYPES: MovementType[] = ['strength', 'pilates', 'cardio', 'stretching', 'yoga', 'other'];

function RoutineForm({ routine, onClose }: { routine: WorkoutRoutine | null; onClose: () => void }) {
  const store = useStore();
  const [f, setF] = useState<RoutineDraft>(() => routine ? { name: routine.name, type: routine.type, estMinutes: routine.estMinutes ?? null, intensity: routine.intensity ?? null, notes: routine.notes ?? null, exercises: routine.exercises.map((e) => ({ ...e })) } : { name: '', type: 'strength', estMinutes: null, notes: null, exercises: [] });
  const [err, setErr] = useState<string | null>(null);
  const setEx = (id: string, ch: Partial<ExerciseTemplate>) => setF((x) => ({ ...x, exercises: x.exercises.map((e) => (e.id === id ? { ...e, ...ch } : e)) }));
  const moveEx = (i: number, dir: -1 | 1) => setF((x) => { const xs = [...x.exercises]; const j = i + dir; if (j < 0 || j >= xs.length) return x; [xs[i], xs[j]] = [xs[j], xs[i]]; return { ...x, exercises: xs }; });
  return (
    <BottomSheet title={routine ? 'Editează rutina' : 'Rutină nouă'} onClose={onClose} footer={<Button label="Salvează" onPress={async () => { try { await saveRoutine(store, f, routine?.id); onClose(); } catch (e) { setErr((e as Error).message); } }} />}>
      <Field label="Denumire" error={err}><Input value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="ex. Lower Body" autoFocus={!routine} /></Field>
      <Field label="Tip"><Chips>{TYPES.map((t) => <Chip key={t} small label={TYPE_LABEL[t]} selected={f.type === t} onPress={() => setF({ ...f, type: t })} />)}</Chips></Field>
      <Field label="Intensitate"><Chips>{(['light', 'moderate', 'vigorous'] as Intensity[]).map((i) => <Chip key={i} small label={INTENSITY_LABEL[i]} selected={(f.intensity ?? defaultIntensity(f.type)) === i} onPress={() => setF({ ...f, intensity: i })} />)}</Chips></Field>
      <Field label="Durata estimată"><QuickNumber value={f.estMinutes} onChange={(v) => setF({ ...f, estMinutes: v ? Math.round(v) : null })} step={5} label="Minute" suffix="min" width={52} /></Field>
      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Exerciții</T>
      {f.exercises.map((e, i) => (
        <View key={e.id} style={s.exEdit}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <T v="label" style={{ width: 18, ...lining }}>{i + 1}</T>
            <View style={{ flex: 1 }}><Input value={e.name} onChangeText={(v) => setEx(e.id, { name: v })} placeholder="Exercițiu" accessibilityLabel={`Exercițiul ${i + 1}`} /></View>
            <Pressable onPress={() => moveEx(i, -1)} accessibilityRole="button" accessibilityLabel="Mută mai sus" hitSlop={6} style={s.mini}><ArrowUp size={16} color={colors.muted} strokeWidth={1.5} /></Pressable>
            <Pressable onPress={() => moveEx(i, 1)} accessibilityRole="button" accessibilityLabel="Mută mai jos" hitSlop={6} style={s.mini}><ArrowDown size={16} color={colors.muted} strokeWidth={1.5} /></Pressable>
            <Pressable onPress={() => setF((x) => ({ ...x, exercises: x.exercises.filter((y) => y.id !== e.id) }))} accessibilityRole="button" accessibilityLabel="Elimină exercițiul" hitSlop={6} style={s.mini}><Trash2 size={16} color={colors.muted} strokeWidth={1.5} /></Pressable>
          </View>
          <View style={s.exNums}>
            <Num label="Serii" el={<QuickNumber value={e.sets} onChange={(v) => setEx(e.id, { sets: Math.max(1, Math.round(v ?? 1)) })} step={1} min={1} label="Serii" width={34} />} />
            <Num label="Rep." el={<QuickNumber value={e.reps ?? null} onChange={(v) => setEx(e.id, { reps: v ? Math.round(v) : null })} step={1} label="Repetări" width={34} />} />
            <Num label="kg" el={<QuickNumber value={e.weight ?? null} onChange={(v) => setEx(e.id, { weight: v || null })} step={2.5} label="Greutate" width={44} />} />
            <Num label="Pauză (s)" el={<QuickNumber value={e.restSec ?? null} onChange={(v) => setEx(e.id, { restSec: v ? Math.round(v) : null })} step={15} label="Pauză" width={40} />} />
          </View>
          <Input value={e.notes ?? ''} onChangeText={(v) => setEx(e.id, { notes: v || null })} placeholder="Observații (opțional)" accessibilityLabel="Observații exercițiu" style={{ marginTop: space.sm }} />
        </View>
      ))}
      <Pressable onPress={() => setF((x) => ({ ...x, exercises: [...x.exercises, { id: newId(), name: '', sets: 3, reps: 10, weight: null, restSec: null }] }))} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center' }]}>
        <Plus size={16} color={colors.ink} strokeWidth={1.5} /><T v="label" style={s.linkText}>Adaugă exercițiu</T>
      </Pressable>
      <Field label="Observații (opțional)"><Input value={f.notes ?? ''} onChangeText={(v) => setF({ ...f, notes: v || null })} multiline /></Field>
    </BottomSheet>
  );
}

function Num({ label, el }: { label: string; el: React.ReactNode }) {
  return <View style={{ gap: 2 }}><T v="meta" style={{ fontSize: 9 }}>{label}</T>{el}</View>;
}

/* ---------- Training Plan ---------- */

function PlanSheet({ d, onClose }: { d: MovementData; onClose: () => void }) {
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
    <BottomSheet title="Training Plan" onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={save} /></View>}>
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
  h: { fontFamily: fonts.serifItalic, fontSize: 22, color: colors.ink, marginTop: space.xl, marginBottom: space.sm },
  card: { borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, padding: space.lg, marginTop: space.sm, backgroundColor: colors.surfaceRaised },
  cardTitle: { fontFamily: fonts.serif, fontSize: 26, lineHeight: 32, color: colors.ink },
  doneRow: { flexDirection: 'row', alignItems: 'baseline', paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  link: { minHeight: 40, justifyContent: 'center' },
  linkText: { color: colors.ink, fontFamily: fonts.sansMedium },
  links: { marginTop: space.xxl, borderTopWidth: hairline, borderTopColor: colors.divider },
  navRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  exEdit: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  exNums: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  mini: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  planDay: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
