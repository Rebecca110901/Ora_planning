/**
 * Movement — piese comune: datele, ilustrațiile tale (decupate pe cadre), câmpul numeric, seriile și
 * alegerea unui exercițiu din bibliotecă. Fără iconițe în locul ilustrațiilor.
 */
import { Image } from 'expo-image';
import { Activity, Bike, Check, Dumbbell, Flower2, Footprints, HeartPulse, Minus, MoreVertical, Plus, RotateCcw, SlidersHorizontal, Square, Timer, type LucideIcon } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { cleanSet, editSet, lastElsewhere, lastNote, lastOnMachine, patchWorkout, toggleSet, updateExercises, type LastUse, type MovementData, type StartContext } from '@/domain/movement';
import { addCustomExercise, addLocation, CATEGORY_LABEL, editCustomExercise, EQUIPMENT, filterExercises, hasWeight, isCardio, isHold, LOAD_LABEL, muscleGroups, MUSCLES, seriesKey, type CustomDraft, type LibraryFilter } from '@/domain/movementLibrary';
import type { Energy } from '@/domain/movementMinutes';
import { toLocalDate } from '@/domain/time';
import type { ExerciseDefinition, ExerciseIllustration, ExerciseLog, ID, LoadMode, MovementType, SetLog, Workout } from '@/domain/types';
import { Button, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles } from './kit';
import { NoArtSprig } from './movementArt';
import { useTaskSheet } from './TaskSheet';
import { colors, fonts, hairline, lining, pastel, radius, space } from './theme';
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
  'illustrations/sumo-squat.svg': require('../../assets/movement/illustrations/sumo-squat.svg'),
  'illustrations/reverse-lunge.svg': require('../../assets/movement/illustrations/reverse-lunge.svg'),
  'illustrations/dumbbell-row.svg': require('../../assets/movement/illustrations/dumbbell-row.svg'),
  'illustrations/biceps-curl.svg': require('../../assets/movement/illustrations/biceps-curl.svg'),
  'illustrations/triceps-pushdown.svg': require('../../assets/movement/illustrations/triceps-pushdown.svg'),
  'illustrations/overhead-triceps-extension.svg': require('../../assets/movement/illustrations/overhead-triceps-extension.svg'),
  'illustrations/side-plank.svg': require('../../assets/movement/illustrations/side-plank.svg'),
  'illustrations/heel-taps.svg': require('../../assets/movement/illustrations/heel-taps.svg'),
  'illustrations/reverse-crunch.svg': require('../../assets/movement/illustrations/reverse-crunch.svg'),
  'illustrations/crunch.svg': require('../../assets/movement/illustrations/crunch.svg'),
  'illustrations/bent-knee-leg-raise.svg': require('../../assets/movement/illustrations/bent-knee-leg-raise.svg'),
  'illustrations/bicycle-crunch.svg': require('../../assets/movement/illustrations/bicycle-crunch.svg'),
  'illustrations/elliptical.svg': require('../../assets/movement/illustrations/elliptical.svg'),
  'illustrations/cat-cow.svg': require('../../assets/movement/illustrations/cat-cow.svg'),
  'illustrations/hip-flexor-stretch.svg': require('../../assets/movement/illustrations/hip-flexor-stretch.svg'),
  'illustrations/butterfly-stretch.svg': require('../../assets/movement/illustrations/butterfly-stretch.svg'),
  'illustrations/thoracic-rotation.svg': require('../../assets/movement/illustrations/thoracic-rotation.svg'),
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
        <NoArtSprig size={frame === undefined ? 74 : '64%'} />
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

/** „30 kg · 12 / 12 / 10 repetări”, cu felul greutății acolo unde contează (pe ganteră). */
export function usedText(u: Pick<LastUse, 'sets' | 'loadMode'>) {
  const xs = u.sets;
  if (isCardio(u.loadMode)) return `${xs.reduce((n, x) => n + (x.minutes ?? 0), 0)} min`;
  if (isHold(u.loadMode)) return `${xs.map((x) => x.seconds ?? '–').join(' / ')} s`;
  const kg = [...new Set(xs.map((x) => x.weight).filter((x): x is number => x != null))];
  const reps = `${xs.map((x) => x.reps ?? '–').join(' / ')} repetări`;
  return kg.length && hasWeight(u.loadMode) ? `${(kg.length === 1 ? kg : xs.map((x) => x.weight ?? 0)).map(num).join(' / ')} ${u.loadMode === 'dumbbell_each_kg' ? 'kg pe ganteră' : 'kg'} · ${reps}` : reps;
}

/** Last time: ce ai făcut ultima dată pe același aparat; pe altul, doar ca informație. Fără recomandări. */
export function LastInfo({ m, e, locationId, exceptId }: { m: Movement; e: ExerciseLog; locationId?: ID | null; exceptId?: ID }) {
  const [open, setOpen] = useState(false);
  const here = lastOnMachine(m.d, seriesKey(e, locationId), exceptId);
  const other = here ? null : hasWeight(e.loadMode) ? lastElsewhere(m.d, e, locationId, exceptId) : null;
  const u = here ?? other;
  if (!u) return null;
  const note = lastNote(m.d, e, exceptId);
  const where = other ? [m.machineName(other.machineProfileId), m.locName(other.locationId)].filter(Boolean).join(', ') || 'alt aparat' : '';
  return (
    <View style={{ marginTop: 4 }}>
      <T v="label" style={s.small}>Last time, {shortDate(u.date)}{where ? `, ${where}` : ''}</T>
      <T v="label" style={[s.small, { color: colors.ink }]}>{usedText(u)}</T>
      {note ? <Pressable onPress={() => setOpen((x) => !x)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={8}><T v="label" style={[s.small, open ? { fontFamily: fonts.serifItalic, fontSize: 16, lineHeight: 21, color: colors.ink } : { textDecorationLine: 'underline' }]}>{open ? note.text : 'Vezi notița'}</T></Pressable> : null}
    </View>
  );
}

export function SetCircle({ n, done, onPress, label }: { n: number; done: boolean; onPress?: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled: !onPress }} accessibilityLabel={label} style={s.circleHit}>
      <View style={[s.circle, done && { backgroundColor: SAGE, borderColor: SAGE }]}>{done ? <Check size={17} color={colors.onPrimary} strokeWidth={2.2} /> : <T v="label" style={lining}>{n}</T>}</View>
    </Pressable>
  );
}

export interface SetOps { edit: (i: number, ch: Partial<SetLog>) => void; add: () => void; remove: (i: number) => void; /** lipsește înainte de începere: nu e nimic de bifat încă */ toggle?: (i: number) => void }

/** Operațiile pe un antrenament salvat (deschis sau din istoric). Fiecare atingere se scrie imediat. */
export function useSetOps(m: Movement, e: ExerciseLog | undefined, w: Workout | null, onErr: (x: string) => void): SetOps | null {
  const store = useStore();
  if (!e || !w) return null;
  const run = (fn: (w: Workout) => Promise<unknown>) => { const cur = store.get('workouts', w.id); if (cur) fn(cur).catch((x: Error) => onErr(x.message)); };
  const sets = (fn: (xs: SetLog[]) => SetLog[]) => run((x) => updateExercises(store, x, (xs) => xs.map((y) => (y.id === e.id ? { ...y, sets: fn(y.sets) } : y))));
  const rest = w.status === 'active' && m.d.settings?.autoRest && !isCardio(e.loadMode) ? (e.restSec ?? m.d.settings.defaultRestSec) : null;
  return {
    // în istoric se corectează doar seria atinsă; în timpul antrenamentului valoarea trece și la seriile următoare
    edit: (i, ch) => (w.status === 'done' ? sets((xs) => xs.map((y, k) => (k === i ? { ...y, ...cleanSet(ch) } : y))) : run((x) => editSet(store, x, e.id, e.sets[i].id, ch))),
    add: () => sets((xs) => (xs.length >= 20 ? xs : [...xs, { ...xs.at(-1)!, id: newId(), done: w.status === 'done', doneAt: null }])),
    remove: (i) => sets((xs) => (xs.length > 1 ? xs.filter((_, k) => k !== i) : xs)),
    toggle: (i) => run((x) => toggleSet(store, x, e.id, e.sets[i].id, new Date(), rest)),
  };
}

export function SetRows({ e, ops }: { e: ExerciseLog; ops: SetOps }) {
  const cardio = isCardio(e.loadMode), hold = isHold(e.loadMode), kg = hasWeight(e.loadMode);
  return (
    <View>
      {kg ? <T v="label" style={[s.small, { marginTop: space.sm }]}>Greutatea: {e.loadMode ? LOAD_LABEL[e.loadMode] : 'kg'}{e.perSide ? ' · repetări pe fiecare parte' : ''}</T> : e.perSide ? <T v="label" style={[s.small, { marginTop: space.sm }]}>Repetări pe fiecare parte</T> : null}
      {e.sets.map((st, i) => (
        <View key={st.id} style={[s.set, st.done && { backgroundColor: '#EEF1EA' }]}>
          {cardio ? null : <T v="label" style={{ width: 14, textAlign: 'center', ...lining }}>{i + 1}</T>}
          {kg ? <NumInput width={60} decimal value={st.weight} onChange={(v) => ops.edit(i, { weight: v })} label={`Greutate, seria ${i + 1}`} unit="kg" /> : null}
          {cardio ? <NumInput value={st.minutes} onChange={(v) => ops.edit(i, { minutes: v })} label="Minute efective" unit="minute" /> : hold ? <NumInput value={st.seconds} onChange={(v) => ops.edit(i, { seconds: v })} label={`Secunde, seria ${i + 1}`} unit="secunde" /> : <NumInput width={60} value={st.reps} onChange={(v) => ops.edit(i, { reps: v })} label={`Repetări, seria ${i + 1}`} unit="repetări" />}
          <View style={{ flex: 1 }} />
          {e.sets.length > 1 ? <Pressable onPress={() => ops.remove(i)} accessibilityRole="button" accessibilityLabel={`Scoate seria ${i + 1}`} style={s.minus}><Minus size={16} color={colors.muted} strokeWidth={1.6} /></Pressable> : null}
          {ops.toggle ? (
            <Pressable onPress={() => ops.toggle!(i)} accessibilityRole="checkbox" accessibilityState={{ checked: st.done }} accessibilityLabel={cardio ? `${e.name} gata` : `Seria ${i + 1} gata`} style={[s.check, st.done && { backgroundColor: SAGE, borderColor: SAGE }]}>
              <Check size={20} color={st.done ? colors.onPrimary : colors.faint} strokeWidth={2.2} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {cardio ? null : <LinkBtn label="Încă o serie" icon={<Plus size={14} color={colors.muted} strokeWidth={1.5} />} onPress={ops.add} />}
    </View>
  );
}

/** O serie, pe scurt: număr, valoare, stare. Atingerea o bifează sau o debifează. */
export function SetPill({ n, st, mode, label, onPress }: { n: number; st: SetLog; mode?: LoadMode | null; label: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="checkbox" accessibilityState={{ checked: st.done, disabled: !onPress }} accessibilityLabel={`${label}, ${setText(st, mode)}`} style={[s.pill, st.done && { backgroundColor: '#E6EBE0', borderColor: '#C5D0BC' }]}>
      <T v="label" style={{ fontSize: 12.5, width: 12, ...lining }}>{n}</T>
      <T v="label" numberOfLines={1} style={{ flex: 1, color: colors.ink, fontSize: 13.5, ...lining }}>{setText(st, mode)}</T>
      <View style={[s.pillDot, st.done && { backgroundColor: SAGE, borderColor: SAGE }]}>{st.done ? <Check size={12} color={colors.onPrimary} strokeWidth={2.6} /> : null}</View>
    </Pressable>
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

/* ---------- Biblioteca ---------- */

export const CAT_LABEL = (c: ExerciseDefinition['category']) => (c === 'other' ? 'Altele' : CATEGORY_LABEL[c]);
const CATS = Object.keys(CATEGORY_LABEL) as ExerciseDefinition['category'][];

export function ExerciseRow({ e, onPress, right }: { e: ExerciseDefinition; onPress: () => void; right?: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[kitStyles.row, { paddingVertical: space.sm }]}>
      <Art ill={e.illustration} name={e.name} frame={0} width={56} />
      <View style={{ flex: 1 }}><T v="body">{e.name}</T><T v="label" style={s.small} numberOfLines={1}>{[e.nameRo, e.custom ? 'al tău' : '', muscleGroups(e).slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</T></View>
      {right}
    </Pressable>
  );
}

/** Căutare și filtre, apoi lista pe categorii. Aceeași listă în bibliotecă și la alegerea unui exercițiu. */
export function ExerciseBrowser({ m, suggested = [], onPick, right }: { m: Movement; suggested?: ID[]; onPick: (e: ExerciseDefinition) => void; right?: (e: ExerciseDefinition) => React.ReactNode }) {
  const [f, setF] = useState<LibraryFilter>({});
  const [show, setShow] = useState(false);
  const found = filterExercises(m.list, f);
  const on = [f.muscle, f.equipment, f.category, f.mine].filter(Boolean).length;
  const alt = f.q?.trim() || on ? [] : suggested.map((id) => m.byId.get(id)).filter((e): e is ExerciseDefinition => !!e);
  const pick = <K extends keyof LibraryFilter>(k: K, v: LibraryFilter[K]) => setF((x) => ({ ...x, [k]: x[k] === v ? null : v }));
  return (
    <View>
      <Input value={f.q ?? ''} onChangeText={(q) => setF((x) => ({ ...x, q }))} placeholder="Caută: presă, fesieri, cablu…" accessibilityLabel="Caută un exercițiu" />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <LinkBtn label={`Filtre${on ? ` · ${on}` : ''}`} icon={<SlidersHorizontal size={15} color={colors.muted} strokeWidth={1.5} />} onPress={() => setShow((x) => !x)} />
        {on ? <LinkBtn label="Șterge filtrele" onPress={() => setF((x) => ({ q: x.q }))} /> : null}
      </View>
      {show ? (
        <View style={{ gap: space.sm, marginBottom: space.sm }}>
          <T v="meta">Grupe musculare</T><Chips>{MUSCLES.map((x) => <Chip key={x} small label={x} selected={f.muscle === x} onPress={() => pick('muscle', x)} />)}</Chips>
          <T v="meta" style={{ marginTop: space.sm }}>Echipament</T><Chips>{EQUIPMENT.map((x) => <Chip key={x} small label={x} selected={f.equipment === x} onPress={() => pick('equipment', x)} />)}</Chips>
          <T v="meta" style={{ marginTop: space.sm }}>Tip</T><Chips>{CATS.map((x) => <Chip key={x} small label={CAT_LABEL(x)} selected={f.category === x} onPress={() => pick('category', x)} />)}<Chip small label="Create de mine" selected={!!f.mine} onPress={() => setF((x) => ({ ...x, mine: !x.mine }))} /></Chips>
        </View>
      ) : null}
      {alt.length ? <><T v="meta" style={s.group}>Alternative</T>{alt.map((e) => <ExerciseRow key={`a${e.id}`} e={e} onPress={() => onPick(e)} right={right?.(e)} />)}<T v="label" style={[s.small, { marginTop: space.sm }]}>Accent muscular apropiat, nu echivalente perfecte.</T></> : null}
      {CATS.map((c) => { const xs = found.filter((e) => e.category === c); return xs.length ? <View key={c}><T v="meta" style={s.group}>{CAT_LABEL(c)}</T>{xs.map((e) => <ExerciseRow key={e.id} e={e} onPress={() => onPick(e)} right={right?.(e)} />)}</View> : null; })}
      {!found.length ? <T v="label" style={{ marginTop: space.lg }}>{f.mine ? 'Niciun exercițiu creat de tine încă.' : 'Niciun exercițiu găsit.'}</T> : null}
    </View>
  );
}

export function ExercisePicker({ m, title, suggested, onPick, onClose }: { m: Movement; title: string; suggested?: ID[]; onPick: (e: ExerciseDefinition) => void; onClose: () => void }) {
  const [custom, setCustom] = useState(false);
  return (
    <BottomSheet title={title} onClose={onClose}>
      <LinkBtn strong label="Creează un exercițiu" icon={<Plus size={16} color={colors.ink} strokeWidth={1.5} />} onPress={() => setCustom(true)} />
      <ExerciseBrowser m={m} suggested={suggested} onPick={onPick} />
      {custom ? <ExerciseForm onClose={() => setCustom(false)} onSaved={(e) => { setCustom(false); onPick(e); }} /> : null}
    </BottomSheet>
  );
}

const MODES: LoadMode[] = ['machine_displayed_kg', 'cable_stack_kg', 'dumbbell_each_kg', 'single_dumbbell_kg', 'total_kg', 'plate_total_kg', 'bodyweight_reps', 'bodyweight_hold', 'cardio_time'];
const MODE_NAME: Record<LoadMode, string> = { machine_displayed_kg: 'Aparat', cable_stack_kg: 'Cablu', dumbbell_each_kg: 'Două gantere', single_dumbbell_kg: 'O ganteră', total_kg: 'Bară sau greutate totală', plate_total_kg: 'Aparat cu discuri', bodyweight_reps: 'Fără greutate', bodyweight_hold: 'Menținere', cardio_time: 'Cardio' };
/** Exercițiul tău: doar numele e obligatoriu. Instrucțiunile sunt cele scrise de tine, aplicația nu adaugă altele. */
export function ExerciseForm({ exercise, onClose, onSaved }: { exercise?: ExerciseDefinition; onClose: () => void; onSaved: (e: ExerciseDefinition) => void }) {
  const store = useStore();
  const [f, setF] = useState<CustomDraft>(() => (exercise ? { name: exercise.name, nameRo: exercise.nameRo, category: exercise.category, loadMode: exercise.loadMode, muscles: muscleGroups(exercise), equipment: exercise.equipment, notes: exercise.execution.join('\n'), tips: exercise.commonMistakes.join('\n') } : { name: '', nameRo: '', category: 'lower', loadMode: 'dumbbell_each_kg', muscles: [], equipment: '', notes: '', tips: '' }));
  const [err, setErr] = useState<string | null>(null);
  const up = (ch: Partial<CustomDraft>) => { setErr(null); setF((x) => ({ ...x, ...ch })); };
  return (
    <BottomSheet title={exercise ? 'Editează exercițiul' : 'Exercițiu nou'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={async () => { try { onSaved(exercise ? await editCustomExercise(store, exercise, f) : await addCustomExercise(store, f)); } catch (e) { setErr((e as Error).message); } }} /></View>}>
      <Field label="Denumire"><Input value={f.name} onChangeText={(name) => up({ name })} placeholder="ex. Hip Hinge" accessibilityLabel="Denumirea exercițiului" /></Field>
      <Field label="În română (opțional)"><Input value={f.nameRo} onChangeText={(nameRo) => up({ nameRo })} accessibilityLabel="Denumirea în română" /></Field>
      <Field label="Tip"><Chips>{CATS.map((c) => <Chip key={c} small label={CAT_LABEL(c)} selected={f.category === c} onPress={() => up({ category: c })} />)}</Chips></Field>
      <Field label="Cu ce lucrezi" hint={exercise && exercise.loadMode !== f.loadMode ? 'Sesiunile vechi rămân cu greutatea citită ca înainte.' : `Se notează în: ${LOAD_LABEL[f.loadMode]}`}><Chips>{MODES.map((x) => <Chip key={x} small label={MODE_NAME[x]} selected={f.loadMode === x} onPress={() => up({ loadMode: x })} />)}</Chips></Field>
      <Field label="Grupe musculare (opțional)"><Chips>{MUSCLES.map((x) => <Chip key={x} small label={x} selected={!!f.muscles?.includes(x)} onPress={() => up({ muscles: f.muscles?.includes(x) ? f.muscles.filter((y) => y !== x) : [...(f.muscles ?? []), x] })} />)}</Chips></Field>
      <Field label="Echipament (opțional)"><Input value={f.equipment} onChangeText={(equipment) => up({ equipment })} placeholder="ex. bandă elastică" accessibilityLabel="Echipament" /></Field>
      <Field label="Cum îl faci (opțional)" hint="Câte un pas pe rând"><Input value={f.notes} onChangeText={(notes) => up({ notes })} multiline accessibilityLabel="Cum îl faci" /></Field>
      <Field label="La ce ești atentă (opțional)"><Input value={f.tips} onChangeText={(tips) => up({ tips })} multiline accessibilityLabel="La ce ești atentă" /></Field>
    </BottomSheet>
  );
}

/* ---------- Mici piese ---------- */

/** O acțiune cu mesaj temporar și „Anulează”. Erorile apar în același loc. */
export function useAct() {
  const store = useStore();
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<unknown>, msg?: string, undo = true): Promise<boolean> => {
    const before = new Set(store.history(30).map((a) => a.id));
    try {
      await fn();
      const mine = store.history(30).filter((a) => !before.has(a.id) && a.actor === 'user');
      if (msg) notify(msg, undo && mine.length === 1 ? mine[0].id : undefined);
      return true;
    } catch (e) { notify((e as Error).message); return false; }
  };
}

export function MenuRow({ label, onPress, danger, hint }: { label: string; onPress: () => void; danger?: boolean; hint?: string }) {
  return <Pressable onPress={onPress} accessibilityRole="button" style={[kitStyles.row, { minHeight: 48, paddingVertical: space.sm }]}><View style={{ flex: 1 }}><T v="body" style={danger && { color: colors.warning }}>{label}</T>{hint ? <T v="label" style={s.small}>{hint}</T> : null}</View></Pressable>;
}
export function Dots({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={s.dots}><MoreVertical size={19} color={colors.muted} strokeWidth={1.6} /></Pressable>;
}
export const kcalText = (e: Energy | null) => (e ? `${e.estimated ? '≈ ' : ''}${e.kcal} kcal` : '');
export const estText = (r: [number, number]) => `${r[0] === r[1] ? '~' : `${r[0]}–`}${r[1]} min`;

const TYPE_ICON: Record<MovementType, LucideIcon> = { strength: Dumbbell, pilates: Flower2, yoga: Flower2, stretching: Flower2, mobility: Flower2, cardio: HeartPulse, walking: Footprints, running: Footprints, cycling: Bike, other: Activity };
/** Trei familii, ca în calendar: forță, mers și cardio, altele. */
export const FAMILY = { strength: { label: 'Forță', color: SAGE }, cardio: { label: 'Mers și cardio', color: colors.softBlue }, other: { label: 'Alte activități', color: '#CBA8A0' } } as const;
export const familyOf = (t: MovementType): keyof typeof FAMILY => (t === 'strength' ? 'strength' : ['walking', 'running', 'cycling', 'cardio'].includes(t) ? 'cardio' : 'other');
export function TypeMark({ type, size = 38 }: { type: MovementType; size?: number }) {
  const I = TYPE_ICON[type];
  return <View aria-hidden style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: pastel(FAMILY[familyOf(type)].color, 0.28, colors.surfaceRaised) }}><I size={size * 0.46} color={colors.ink} strokeWidth={1.4} /></View>;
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
  set: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, padding: space.xs, borderRadius: radius.sm },
  minus: { width: 30, height: 44, alignItems: 'center', justifyContent: 'center' },
  dots: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  pill: { flexBasis: '47%', flexGrow: 1, maxWidth: '50%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 10, paddingRight: 8, borderRadius: radius.sm, borderWidth: hairline, borderColor: colors.divider },
  pillDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.2, borderColor: '#C9C2B4', alignItems: 'center', justifyContent: 'center' },
  check: { width: 46, height: 46, borderRadius: radius.sm, borderWidth: 1.2, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  circleHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.2, borderColor: '#C9C2B4', alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 44, flexDirection: 'row', gap: 6, alignItems: 'center' },
  rest: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.md, marginVertical: space.sm, borderRadius: radius.md, backgroundColor: '#EEF1EA' },
  group: { marginTop: space.xl, marginBottom: space.xs },
});
