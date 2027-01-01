/**
 * Movement — piese comune: datele, ilustrațiile tale (decupate pe cadre), câmpul numeric, seriile și
 * alegerea unui exercițiu din bibliotecă. Fără iconițe în locul ilustrațiilor.
 */
import { Image } from 'expo-image';
import { Check, Plus, RotateCcw, Square, Timer } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { editSet, lastElsewhere, lastOnMachine, patchWorkout, toggleSet, updateExercises, type LastUse, type MovementData, type StartContext } from '@/domain/movement';
import { addCustomExercise, addLocation, CATEGORY_LABEL, hasWeight, isCardio, isHold, LOAD_LABEL, searchExercises, seriesKey } from '@/domain/movementLibrary';
import { toLocalDate } from '@/domain/time';
import type { ExerciseDefinition, ExerciseIllustration, ExerciseLog, ID, LoadMode, SetLog, Workout } from '@/domain/types';
import { Button, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles } from './kit';
import { colors, fonts, hairline, lining, radius, space } from './theme';
import { SAGE, useMovementData } from './wellnessUi';

const ART: Record<string, number> = {
  'illustrations/cable-kickback.svg': require('../../assets/movement/illustrations/cable-kickback.svg'),
  'illustrations/chest-press.svg': require('../../assets/movement/illustrations/chest-press.svg'),
  'illustrations/dead-bug.svg': require('../../assets/movement/illustrations/dead-bug.svg'),
  'illustrations/goblet-squat.svg': require('../../assets/movement/illustrations/goblet-squat.svg'),
  'illustrations/hip-abductor.svg': require('../../assets/movement/illustrations/hip-abductor.svg'),
  'illustrations/hip-adductor.svg': require('../../assets/movement/illustrations/hip-adductor.svg'),
  'illustrations/hip-thrust.svg': require('../../assets/movement/illustrations/hip-thrust.svg'),
  'illustrations/lat-pulldown.svg': require('../../assets/movement/illustrations/lat-pulldown.svg'),
  'illustrations/lateral-raises.svg': require('../../assets/movement/illustrations/lateral-raises.svg'),
  'illustrations/leg-extension.svg': require('../../assets/movement/illustrations/leg-extension.svg'),
  'illustrations/leg-press.svg': require('../../assets/movement/illustrations/leg-press.svg'),
  'illustrations/plank.svg': require('../../assets/movement/illustrations/plank.svg'),
  'illustrations/romanian-deadlift.svg': require('../../assets/movement/illustrations/romanian-deadlift.svg'),
  'illustrations/seated-leg-curl.svg': require('../../assets/movement/illustrations/seated-leg-curl.svg'),
  'illustrations/seated-row.svg': require('../../assets/movement/illustrations/seated-row.svg'),
  'illustrations/stairmaster.svg': require('../../assets/movement/illustrations/stairmaster.svg'),
  'illustrations/stationary-bike.svg': require('../../assets/movement/illustrations/stationary-bike.svg'),
  'illustrations/treadmill.svg': require('../../assets/movement/illustrations/treadmill.svg'),
  'illustrations/back-extension.svg': require('../../assets/movement/illustrations/back-extension.svg'),
  'illustrations/bird-dog.svg': require('../../assets/movement/illustrations/bird-dog.svg'),
  'illustrations/bulgarian-split-squat.svg': require('../../assets/movement/illustrations/bulgarian-split-squat.svg'),
  'illustrations/face-pull.svg': require('../../assets/movement/illustrations/face-pull.svg'),
  'illustrations/glute-bridge.svg': require('../../assets/movement/illustrations/glute-bridge.svg'),
  'illustrations/incline-leg-press.svg': require('../../assets/movement/illustrations/incline-leg-press.svg'),
  'illustrations/lying-leg-curl.svg': require('../../assets/movement/illustrations/lying-leg-curl.svg'),
  'illustrations/reverse-pec-deck.svg': require('../../assets/movement/illustrations/reverse-pec-deck.svg'),
  'illustrations/shoulder-press.svg': require('../../assets/movement/illustrations/shoulder-press.svg'),
  'illustrations/smith-squat.svg': require('../../assets/movement/illustrations/smith-squat.svg'),
  'illustrations/standing-calf-raise.svg': require('../../assets/movement/illustrations/standing-calf-raise.svg'),
  'illustrations/step-up.svg': require('../../assets/movement/illustrations/step-up.svg'),
};
/** Cadre pregătite separat, acolo unde decupajele se suprapun și ar prinde o bucată din poziția vecină. */
const FRAME_ART: Record<string, number[]> = {
  'illustrations/dead-bug.svg': [require('../../assets/movement/illustrations/dead-bug-frame-1.svg')],
  'illustrations/bird-dog.svg': [require('../../assets/movement/illustrations/bird-dog-frame-1.svg'), require('../../assets/movement/illustrations/bird-dog-frame-2.svg')],
};

/* ---------- Date ---------- */

export function useMovement() {
  const d = useMovementData();
  const list = useCollection('exercises');
  const profiles = useCollection('machineProfiles');
  const mset = useCollection('movementSettings')[0] ?? null;
  const challenges = useCollection('movementChallenges');
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  return useMemo(() => {
    const byId = new Map(list.map((e) => [e.id, e]));
    const ctx: StartContext = { profiles, mset };
    return { d, list, byId, profiles, mset, challenges, ctx, today, weekStartsOn: profile.weekStartsOn, locName: (id?: ID | null) => mset?.locations.find((l) => l.id === id)?.name ?? null, machineName: (id?: ID | null) => profiles.find((p) => p.id === id)?.name ?? null };
  }, [d, list, profiles, mset, challenges, today, profile.weekStartsOn]);
}
export type Movement = ReturnType<typeof useMovement>;

export const num = (n: number) => String(n).replace('.', ',');
export const shortDate = (x: string) => longDate(x).replace(/ \d{4}$/, '');

/* ---------- Ilustrații ---------- */

/** `frame` = un singur cadru (fără deformare); fără `frame` = ilustrația întreagă, cu ambele poziții. */
export function Art({ ill, name, frame, width = '100%' }: { ill?: ExerciseIllustration | null; name: string; frame?: number; width?: number | `${number}%` }) {
  const [failed, setFailed] = useState(false);
  const src = ill ? ART[ill.asset] : undefined;
  const f = ill && frame !== undefined ? (ill.frames[frame] ?? ill.frames[0]) : null;
  if (!ill || !src || failed) {
    return (
      <View style={[s.noArt, { width, aspectRatio: frame === undefined ? 2 : 1 }]} accessible accessibilityLabel={`${name}, fără ilustrație`}>
        <T style={{ fontFamily: fonts.serifItalic, fontSize: 26, lineHeight: 32, color: colors.faint }}>{name.slice(0, 1)}</T>
      </View>
    );
  }
  const own = f && frame !== undefined ? FRAME_ART[ill.asset]?.[frame] : undefined;
  const box = f ?? { x: 0, y: 0, width: ill.width, height: ill.height, label: '' };
  return (
    <View style={{ width, aspectRatio: box.width / box.height, overflow: 'hidden' }}>
      <Image source={own ?? src} onError={() => setFailed(true)} contentFit="fill" accessibilityLabel={f ? `${name}: ${f.label.toLowerCase()}` : `${name}: ${ill.frames.map((x) => x.label.toLowerCase()).join(', ')}`}
        style={own ? { position: 'absolute', width: '100%', height: '100%', left: 0, top: 0 } : { position: 'absolute', width: `${(ill.width / box.width) * 100}%`, height: `${(ill.height / box.height) * 100}%`, left: `${(-box.x / box.width) * 100}%`, top: `${(-box.y / box.height) * 100}%` }} />
    </View>
  );
}

/* ---------- Câmp numeric ---------- */

/** Păstrează ce scrii (inclusiv virgula) până ieși din câmp; gol rămâne gol. */
export function NumInput({ value, onChange, label, unit, width = 64, decimal }: { value: number | null | undefined; onChange: (v: number | null) => void; label: string; unit?: string; width?: number; decimal?: boolean }) {
  const shown = value == null ? '' : num(value);
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const t = text.trim().replace(',', '.');
    setText(null);
    if (t === '') { if (value != null) onChange(null); return; }
    const n = Number(t);
    if (Number.isFinite(n) && n >= 0) { const v = decimal ? n : Math.round(n); if (v !== value) onChange(v); }
  };
  return (
    <View style={{ alignItems: 'center' }}>
      <TextInput value={text ?? shown} onFocus={() => setText(shown)} onChangeText={setText} onBlur={commit} onSubmitEditing={commit} keyboardType={decimal ? 'decimal-pad' : 'number-pad'} selectTextOnFocus
        accessibilityLabel={label} placeholder="–" placeholderTextColor={colors.faint} style={[s.num, { width }]} />
      {unit ? <T v="label" style={{ fontSize: 11, lineHeight: 15 }}>{unit}</T> : null}
    </View>
  );
}

/* ---------- Serii ---------- */

export function setText(st: SetLog, mode?: LoadMode | null) {
  if (isCardio(mode)) return st.minutes != null ? `${st.minutes} min` : '–';
  if (isHold(mode)) return st.seconds != null ? `${st.seconds} s` : '–';
  const kg = hasWeight(mode) && st.weight != null ? `${num(st.weight)} kg` : '';
  if (!kg) return st.reps != null ? `${st.reps} rep.` : '–';
  return [kg, st.reps != null ? String(st.reps) : ''].filter(Boolean).join(' × ');
}

export const usedText = (u: LastUse) => u.sets.map((x) => setText(x, u.loadMode)).join(', ');

/** „Ultima dată aici…” sau, doar ca informație, ce ai folosit în altă parte. */
export function LastInfo({ m, e, locationId, exceptId }: { m: Movement; e: ExerciseLog; locationId?: ID | null; exceptId?: ID }) {
  if (isCardio(e.loadMode)) return null;
  const here = lastOnMachine(m.d, seriesKey(e, locationId), exceptId);
  if (here) return <T v="label" style={s.small}>Ultima dată ({shortDate(here.date)}): {usedText(here)}</T>;
  const other = hasWeight(e.loadMode) ? lastElsewhere(m.d, e, locationId, exceptId) : null;
  if (!other) return <T v="label" style={s.small}>Prima dată{hasWeight(e.loadMode) ? '. Începe ușor.' : ''}</T>;
  const where = [m.machineName(other.machineProfileId), m.locName(other.locationId)].filter(Boolean).join(', ') || 'istoric anterior';
  return <T v="label" style={s.small}>Alt aparat ({where}, {shortDate(other.date)}): {usedText(other)}. Nu e neapărat echivalent.</T>;
}

export function SetCircle({ n, done, onPress, label }: { n: number; done: boolean; onPress?: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled: !onPress }} accessibilityLabel={label} style={s.circleHit}>
      <View style={[s.circle, done && { backgroundColor: SAGE, borderColor: SAGE }]}>{done ? <Check size={17} color={colors.onPrimary} strokeWidth={2.2} /> : <T v="label" style={lining}>{n}</T>}</View>
    </Pressable>
  );
}

/** Seriile unui exercițiu, cu valorile efective. `ensure` pornește sesiunea dacă nu e începută. */
export function SetRows({ m, e, index, ensure, onMsg }: { m: Movement; e: ExerciseLog; index: number; ensure: () => Promise<Workout>; onMsg: (x: string) => void }) {
  const store = useStore();
  const run = async (fn: (w: Workout, ex: ExerciseLog) => Promise<unknown>) => { try { const w = await ensure(); await fn(w, w.exercises.find((x) => x.id === e.id) ?? w.exercises[index]); } catch (x) { onMsg((x as Error).message); } };
  const cardio = isCardio(e.loadMode), hold = isHold(e.loadMode), kg = hasWeight(e.loadMode);
  return (
    <View>
      {kg ? <T v="label" style={[s.small, { marginTop: space.sm }]}>Greutatea: {e.loadMode ? LOAD_LABEL[e.loadMode] : 'kg'}{e.perSide ? ' · repetări pe fiecare parte' : ''}</T> : e.perSide ? <T v="label" style={[s.small, { marginTop: space.sm }]}>Repetări pe fiecare parte</T> : null}
      {e.sets.map((st, i) => {
        const edit = (ch: Partial<SetLog>) => run((w, x) => editSet(store, w, x.id, x.sets[i].id, ch));
        return (
          <View key={st.id} style={[s.set, st.done && { backgroundColor: '#EEF1EA' }]}>
            {cardio ? null : <T v="label" style={{ width: 16, ...lining }}>{i + 1}</T>}
            {kg ? <NumInput decimal value={st.weight} onChange={(v) => edit({ weight: v })} label={`Greutate, seria ${i + 1}`} unit="kg" /> : null}
            {cardio ? <NumInput value={st.minutes} onChange={(v) => edit({ minutes: v })} label="Minute efective" unit="minute" /> : hold ? <NumInput value={st.seconds} onChange={(v) => edit({ seconds: v })} label={`Secunde, seria ${i + 1}`} unit="secunde" /> : <NumInput value={st.reps} onChange={(v) => edit({ reps: v })} label={`Repetări, seria ${i + 1}`} unit="repetări" />}
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => run((w, x) => toggleSet(store, w, x.id, x.sets[i].id, new Date(), m.d.settings?.autoRest && !cardio ? (x.restSec ?? m.d.settings.defaultRestSec) : null))} accessibilityRole="checkbox" accessibilityState={{ checked: st.done }} accessibilityLabel={cardio ? `${e.name} gata` : `Seria ${i + 1} gata`} style={[s.check, st.done && { backgroundColor: SAGE, borderColor: SAGE }]}>
              <Check size={21} color={st.done ? colors.onPrimary : colors.faint} strokeWidth={2.2} />
            </Pressable>
          </View>
        );
      })}
      {cardio ? null : (
        <View style={{ flexDirection: 'row', gap: space.xl }}>
          <LinkBtn label="Încă o serie" icon={<Plus size={14} color={colors.muted} strokeWidth={1.5} />} onPress={() => run((w, x) => updateExercises(store, w, (xs) => xs.map((y) => (y.id !== x.id || y.sets.length >= 20 ? y : { ...y, sets: [...y.sets, { ...y.sets.at(-1)!, id: newId(), done: false, doneAt: null }] }))))} />
          {e.sets.length > 1 && !e.sets.at(-1)!.done ? <LinkBtn label="Scoate ultima" onPress={() => run((w, x) => updateExercises(store, w, (xs) => xs.map((y) => (y.id !== x.id ? y : { ...y, sets: y.sets.slice(0, -1) }))))} /> : null}
        </View>
      )}
    </View>
  );
}

export function LinkBtn({ label, onPress, icon, strong, danger }: { label: string; onPress: () => void; icon?: React.ReactNode; strong?: boolean; danger?: boolean }) {
  return <Pressable onPress={onPress} accessibilityRole="button" style={s.link}>{icon}<T v="label" style={[strong && { color: colors.ink, fontFamily: fonts.sansMedium }, danger && { color: colors.warning }]}>{label}</T></Pressable>;
}

/* ---------- Pauza dintre serii ---------- */

export const mmss = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return `${h ? `${h}:` : ''}${h ? String(m).padStart(2, '0') : m}:${String(x).padStart(2, '0')}`; };
export function useSecond(on = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return now;
}

/** Pornește doar la cererea ta (sau automat, dacă ai ales asta în planul săptămânal). */
export function RestTimer({ w, seconds }: { w: Workout; seconds: number }) {
  const store = useStore();
  const now = useSecond();
  const left = w.restUntil ? Date.parse(w.restUntil) - now : 0;
  const over = !!w.restUntil && left <= 0;
  const start = () => patchWorkout(store, w, { restUntil: new Date(Date.now() + seconds * 1000).toISOString() }, 'Pauză');
  useEffect(() => {
    if (!over) return;
    try { (navigator as Navigator & { vibrate?: (n: number) => void }).vibrate?.(250); } catch { /* nu e suportat */ }
    void patchWorkout(store, w, { restUntil: null }, 'Pauză încheiată');
  }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  if (left <= 0) return <LinkBtn label={`Pornește pauza · ${seconds} s`} icon={<Timer size={16} color={colors.muted} strokeWidth={1.5} />} onPress={start} />;
  return (
    <View style={s.rest}>
      <Timer size={18} color={colors.ink} strokeWidth={1.5} />
      <T style={{ flex: 1, fontFamily: fonts.sansMedium, fontSize: 18, color: colors.ink, ...lining }} accessibilityLiveRegion="none">Pauză {mmss(left)}</T>
      <Pressable onPress={start} accessibilityRole="button" accessibilityLabel="Reia pauza de la început" style={kitStyles.iconBtn}><RotateCcw size={18} color={colors.ink} strokeWidth={1.6} /></Pressable>
      <Pressable onPress={() => patchWorkout(store, w, { restUntil: null }, 'Pauză oprită')} accessibilityRole="button" accessibilityLabel="Oprește pauza" style={kitStyles.iconBtn}><Square size={17} color={colors.ink} strokeWidth={1.6} /></Pressable>
    </View>
  );
}

/* ---------- Locația ---------- */

export function LocationSheet({ m, value, onPick, onClose }: { m: Movement; value: ID | null; onPick: (id: ID) => void; onClose: () => void }) {
  const store = useStore();
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <BottomSheet title="Unde te antrenezi?" onClose={onClose}>
      {(m.mset?.locations ?? []).map((l) => (
        <Pressable key={l.id} onPress={() => { onPick(l.id); onClose(); }} accessibilityRole="radio" accessibilityState={{ checked: value === l.id }} style={kitStyles.row}>
          <T v="body" style={{ flex: 1 }}>{l.name}</T>{value === l.id ? <Check size={18} color={SAGE} strokeWidth={2} /> : null}
        </Pressable>
      ))}
      <Field label="Altă locație" error={err}><Input value={name} onChangeText={setName} placeholder="ex. Sala din Bacău" /></Field>
      {name.trim() ? <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Adaugă" variant="ghost" onPress={async () => { try { onPick(await addLocation(store, name)); onClose(); } catch (e) { setErr((e as Error).message); } }} /></View> : null}
    </BottomSheet>
  );
}

/* ---------- Alege un exercițiu ---------- */

export function ExercisePicker({ m, title, suggested = [], onPick, onClose }: { m: Movement; title: string; suggested?: ID[]; onPick: (e: ExerciseDefinition) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [custom, setCustom] = useState(false);
  const found = searchExercises(m.list, q);
  const alt = q.trim() ? [] : suggested.map((id) => m.byId.get(id)).filter((e): e is ExerciseDefinition => !!e);
  const row = (e: ExerciseDefinition, k = '') => (
    <Pressable key={k + e.id} onPress={() => onPick(e)} accessibilityRole="button" style={[kitStyles.row, { paddingVertical: space.sm }]}>
      <Art ill={e.illustration} name={e.name} frame={0} width={56} />
      <View style={{ flex: 1 }}><T v="body">{e.name}</T>{e.nameRo || e.custom ? <T v="label" style={s.small}>{[e.nameRo, e.custom ? 'exercițiul tău' : ''].filter(Boolean).join(' · ')}</T> : null}</View>
    </Pressable>
  );
  return (
    <BottomSheet title={title} onClose={onClose}>
      <Input value={q} onChangeText={setQ} placeholder="Caută: presă, fesieri, cablu…" accessibilityLabel="Caută un exercițiu" />
      {alt.length ? <><T v="meta" style={s.group}>Alternative</T>{alt.map((e) => row(e, 'a'))}<T v="label" style={[s.small, { marginTop: space.sm }]}>Accent muscular apropiat, nu echivalente perfecte.</T></> : null}
      {(Object.keys(CATEGORY_LABEL) as ExerciseDefinition['category'][]).map((c) => {
        const xs = found.filter((e) => e.category === c);
        return xs.length ? <View key={c}><T v="meta" style={s.group}>{CATEGORY_LABEL[c]}</T>{xs.map((e) => row(e))}</View> : null;
      })}
      {!found.length ? <T v="label" style={{ marginTop: space.lg }}>Niciun exercițiu găsit.</T> : null}
      <LinkBtn strong label="Creează un exercițiu propriu" icon={<Plus size={16} color={colors.ink} strokeWidth={1.5} />} onPress={() => setCustom(true)} />
      {custom ? <CustomSheet initial={q} onClose={() => setCustom(false)} onSaved={(e) => { setCustom(false); onPick(e); }} /> : null}
    </BottomSheet>
  );
}

const MODES: LoadMode[] = ['machine_displayed_kg', 'cable_stack_kg', 'dumbbell_each_kg', 'single_dumbbell_kg', 'total_kg', 'plate_total_kg', 'bodyweight_reps', 'bodyweight_hold', 'cardio_time'];
const MODE_NAME: Record<LoadMode, string> = { machine_displayed_kg: 'Aparat', cable_stack_kg: 'Cablu', dumbbell_each_kg: 'Două gantere', single_dumbbell_kg: 'O ganteră', total_kg: 'Bară sau greutate totală', plate_total_kg: 'Aparat cu discuri', bodyweight_reps: 'Fără greutate', bodyweight_hold: 'Menținere', cardio_time: 'Cardio' };
function CustomSheet({ initial, onClose, onSaved }: { initial: string; onClose: () => void; onSaved: (e: ExerciseDefinition) => void }) {
  const store = useStore();
  const [name, setName] = useState(initial);
  const [cat, setCat] = useState<ExerciseDefinition['category']>('lower');
  const [mode, setMode] = useState<LoadMode>('dumbbell_each_kg');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <BottomSheet title="Exercițiu propriu" onClose={onClose} footer={<Button label="Salvează" onPress={async () => { try { onSaved(await addCustomExercise(store, { name, category: cat, loadMode: mode, notes })); } catch (e) { setErr((e as Error).message); } }} />}>
      <Field label="Denumire" error={err}><Input value={name} onChangeText={setName} autoFocus placeholder="ex. Bulgarian Split Squat" /></Field>
      <Field label="Grupa"><Chips>{(Object.keys(CATEGORY_LABEL) as ExerciseDefinition['category'][]).map((c) => <Chip key={c} small label={c === 'other' ? 'Altele' : CATEGORY_LABEL[c]} selected={cat === c} onPress={() => setCat(c)} />)}</Chips></Field>
      <Field label="Cu ce lucrezi" hint={`Se notează în: ${LOAD_LABEL[mode]}`}><Chips>{MODES.map((x) => <Chip key={x} small label={MODE_NAME[x]} selected={mode === x} onPress={() => setMode(x)} />)}</Chips></Field>
      <Field label="Note (opțional)"><Input value={notes} onChangeText={setNotes} multiline /></Field>
    </BottomSheet>
  );
}

export type { MovementData };
export const mStyles = StyleSheet.create({
  h: { fontFamily: fonts.serifItalic, fontSize: 24, lineHeight: 30, color: colors.ink, marginTop: space.xxl, marginBottom: space.xs },
  nav: { marginTop: space.xxl, borderTopWidth: hairline, borderTopColor: colors.divider },
  navRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  line: { borderBottomWidth: hairline, borderBottomColor: colors.divider },
});

const s = StyleSheet.create({
  noArt: { backgroundColor: '#F3EDE3', borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  num: { ...lining, height: 44, textAlign: 'center', fontFamily: fonts.sansMedium, fontSize: 17, color: colors.ink, borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised } as object,
  small: { fontSize: 12.5, lineHeight: 17, ...lining },
  set: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm, padding: space.xs, borderRadius: radius.sm },
  check: { width: 52, height: 48, borderRadius: radius.sm, borderWidth: 1.2, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  circleHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.2, borderColor: '#C9C2B4', alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 44, flexDirection: 'row', gap: 6, alignItems: 'center' },
  rest: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.md, marginVertical: space.sm, borderRadius: radius.md, backgroundColor: '#EEF1EA' },
  group: { marginTop: space.xl, marginBottom: space.xs },
});
