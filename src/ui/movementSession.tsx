/**
 * Movement — sesiunile făcute: rezumatul („A little stronger.”), detaliile pe serii, corectarea și ștergerea,
 * plus notarea unei activități. Tot ce se vede aici vine din aceeași înregistrare, deci orice corectură
 * se vede imediat în Progress, Challenges și Insights.
 */
import { router, type Href } from 'expo-router';
import { Leaf as LeafIcon } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import { deleteWorkout, editLog, logActivity, QUICK_TYPES, saveWellnessSettings, setCounts, TYPE_LABEL, updateExercises, type LogEdit } from '@/domain/movement';
import { ensureMovementSettings, LOAD_LABEL } from '@/domain/movementLibrary';
import { energyOf, workoutMinutes } from '@/domain/movementMinutes';
import { victories } from '@/domain/movementStats';
import { localToInstant, toLocalTime } from '@/domain/time';
import type { ExerciseLog, Intensity, LocalDate, MovementType, Workout } from '@/domain/types';
import { defaultIntensity, INTENSITY_LABEL, MOVE_GOALS } from '@/domain/wellnessDaily';
import { CalendarPicker } from './CalendarPicker';
import { Button, T } from './components';
import { longDate, startOfWeek } from './format';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles } from './kit';
import { Wreath } from './movementArt';
import { Art, kcalText, LinkBtn, MenuRow, mStyles, NumInput, SetRows, setText, shortDate, TypeMark, useAct, useSetOps, type Movement } from './movementKit';
import { TimeField } from './pickers';
import { useTaskSheet } from './TaskSheet';
import { colors, fonts, hairline, lining, space } from './theme';
import { QuickNumber, SAGE } from './wellnessUi';

export const openSession = (id: string) => router.push({ pathname: '/movement/session/[id]', params: { id } } as unknown as Href);
export const FEEL = [['😩', 'Greu'], ['😮‍💨', 'Obositor'], ['🙂', 'Bine'], ['😊', 'Foarte bine'], ['💪', 'Excelent']] as const;

const TITLES: Record<string, [string, string]> = {
  strength: ['A little stronger.', 'One more promise kept to yourself.'], walking: ['A little lighter.', 'Every step was yours.'], stretching: ['A little softer.', 'You made room to breathe.'],
  cardio: ['A little brighter.', 'Your heart says thank you.'], other: ['A little more you.', 'One more promise kept to yourself.'],
};
const titleFor = (w: Workout) => TITLES[w.type === 'strength' || w.type === 'walking' ? w.type : ['running', 'cycling', 'cardio'].includes(w.type) ? 'cardio' : ['stretching', 'mobility', 'yoga', 'pilates'].includes(w.type) ? 'stretching' : 'other'];

/* ---------- Rezumatul ---------- */

export function SessionSummary({ m, w, fresh, onDeleted }: { m: Movement; w: Workout; fresh?: boolean; onDeleted: () => void }) {
  const store = useStore();
  const act = useAct();
  const [sheet, setSheet] = useState<null | 'details' | 'edit' | 'delete' | 'weight'>(null);
  const [note, setNote] = useState(w.notes ?? '');
  const [title, sub] = titleFor(w);
  const min = workoutMinutes(w);
  const energy = energyOf(w, m.mset?.bodyWeightKg);
  const n = setCounts(w);
  const xs = w.exercises.filter((e) => !e.skipped && e.sets.some((x) => x.done)).length;
  const wins = useMemo(() => victories(m.d, w, { challenges: m.challenges, mset: m.mset, weekStart: startOfWeek(w.date, m.weekStartsOn) }), [m, w]);
  const noteDirty = (note.trim() || null) !== (w.notes ?? null);
  return (
    <View>
      <View style={{ alignItems: 'center', marginTop: space.sm }}>
        <Wreath size={138} soft={!!w.partial} />
        <T accessibilityRole="header" style={s.title}>{title}</T>
        <T v="label" style={{ textAlign: 'center' }}>{sub}</T>
        <T style={s.name}>{w.name}</T>
        <T v="label" style={{ textAlign: 'center', fontSize: 13, ...lining }}>{[longDate(w.date), m.locName(w.locationId), w.partial ? 'sesiune parțială' : ''].filter(Boolean).join(' · ')}</T>
      </View>

      <View style={s.stats}>
        <Big v={min ? String(min) : '—'} l={min === 1 ? 'minut' : 'minute'} />
        {energy ? <Big v={`${energy.estimated ? '≈ ' : ''}${energy.kcal}`} l={energy.estimated ? 'kcal active, estimate' : 'kcal active'} /> : w.distanceKm ? <Big v={String(w.distanceKm).replace('.', ',')} l="km" /> : null}
      </View>
      {n.done || (energy && w.distanceKm) ? <T v="label" style={{ textAlign: 'center', ...lining }}>{[xs ? `${xs} ${xs === 1 ? 'exercițiu' : 'exerciții'}` : '', n.done ? `${n.done} ${n.done === 1 ? 'serie' : 'serii'}` : '', energy && w.distanceKm ? `${String(w.distanceKm).replace('.', ',')} km` : ''].filter(Boolean).join(' · ')}</T> : null}
      {!energy && min && w.type !== 'other' && !w.fromTask ? <View style={{ alignItems: 'center' }}><LinkBtn label="Estimează caloriile" onPress={() => setSheet('weight')} /></View> : null}

      {wins.length ? (
        <View style={s.wins}>
          <T style={s.small}>Little victories</T>
          {wins.map((x) => <View key={x} style={{ flexDirection: 'row', gap: space.sm, marginTop: 6, alignItems: 'center' }}><LeafIcon size={15} color={SAGE} strokeWidth={1.6} /><T v="body" style={{ flex: 1, fontSize: 15, lineHeight: 20, ...lining }}>{x}</T></View>)}
        </View>
      ) : null}

      <T style={[s.small, { marginTop: space.xl }]}>How did it feel?</T>
      <View style={{ flexDirection: 'row', marginTop: space.sm, marginHorizontal: -4 }}>
        {FEEL.map(([icon, label], i) => {
          const on = w.feel === i + 1;
          return (
            <Pressable key={label} onPress={() => act(() => editLog(store, w, { feel: on ? null : i + 1 }))} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} style={[s.feel, on && { backgroundColor: '#E6EBE0', borderColor: '#C5D0BC' }]}>
              <T style={{ fontSize: 23, lineHeight: 29 }}>{icon}</T>
              <T v="label" numberOfLines={2} style={{ fontSize: 11, lineHeight: 13, textAlign: 'center', color: on ? colors.ink : colors.muted }}>{label}</T>
            </Pressable>
          );
        })}
      </View>
      <View style={{ marginTop: space.md }}><Input value={note} onChangeText={setNote} onBlur={() => { if (noteDirty) void act(() => editLog(store, w, { notes: note })); }} placeholder="O notiță, dacă vrei" accessibilityLabel="Notiță" multiline style={{ minHeight: 52 }} /></View>

      <View style={{ marginTop: space.lg }}><Button label={fresh ? 'Gata' : 'Înapoi'} onPress={async () => { if (noteDirty) await act(() => editLog(store, w, { notes: note })); if (!fresh && router.canGoBack()) router.back(); else router.replace('/movement'); }} /></View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.xl, flexWrap: 'wrap', marginTop: space.sm }}>
        {w.exercises.length ? <LinkBtn label="Detalii pe serii" onPress={() => setSheet('details')} /> : null}
        <LinkBtn label="Corectează" onPress={() => setSheet('edit')} />
        <LinkBtn label="Șterge" onPress={() => setSheet('delete')} />
      </View>

      {sheet === 'details' ? <DetailsSheet m={m} w={w} onClose={() => setSheet(null)} /> : null}
      {sheet === 'edit' ? <LogSheet m={m} date={w.date} log={w} onClose={() => setSheet(null)} /> : null}
      {sheet === 'weight' ? <GoalsSheet m={m} only="weight" onClose={() => setSheet(null)} /> : null}
      {sheet === 'delete' ? <DeleteSheet w={w} onClose={() => setSheet(null)} onDeleted={onDeleted} /> : null}
    </View>
  );
}
function Big({ v, l }: { v: string; l: string }) {
  return <View style={{ alignItems: 'center', minWidth: 104 }} accessible accessibilityLabel={`${v} ${l}`}><T style={{ fontFamily: fonts.serif, fontSize: 46, lineHeight: 52, color: colors.ink, ...lining }}>{v}</T><T v="label" style={{ fontSize: 13 }}>{l}</T></View>;
}

export function DeleteSheet({ w, onClose, onDeleted }: { w: Workout; onClose: () => void; onDeleted: () => void }) {
  const store = useStore();
  const act = useAct();
  return (
    <BottomSheet title="Ștergi din istoric?" onClose={onClose} footer={<View style={{ gap: space.sm }}><Button label="Șterge" variant="danger" onPress={async () => { onClose(); onDeleted(); await act(() => deleteWorkout(store, w), `${w.name}: șters din istoric.`); }} /><Button label="Păstrează" variant="ghost" onPress={onClose} /></View>}>
      <T v="body">{w.name}, {longDate(w.date)}</T>
      <T v="label" style={{ marginTop: space.sm, lineHeight: 20 }}>Totalurile, provocările și Insights se recalculează fără ea.{w.plannedSessionId || w.planKey ? ' Sesiunea din plan redevine neîncepută.' : ''}</T>
    </BottomSheet>
  );
}

/* ---------- Detaliile, la cerere; aceeași foaie corectează seriile ---------- */

function DetailsSheet({ m, w, onClose }: { m: Movement; w: Workout; onClose: () => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  return (
    <BottomSheet title="Detalii" onClose={onClose}>
      {w.exercises.map((e) => (edit === e.id ? <EditSets key={e.id} m={m} w={w} e={e} onDone={() => setEdit(null)} /> : (
        <Pressable key={e.id} onPress={() => setEdit(e.id)} accessibilityRole="button" accessibilityHint="Corectează seriile" style={[kitStyles.row, { paddingVertical: space.sm }, e.skipped && { opacity: 0.55 }]}>
          <Art ill={e.exerciseId ? m.byId.get(e.exerciseId)?.illustration : null} name={e.name} frame={0} width={52} />
          <View style={{ flex: 1 }}>
            <T v="body">{e.name}</T>
            <T v="label" style={{ fontSize: 13, color: colors.ink, ...lining }}>{e.skipped ? 'omis' : e.sets.filter((x) => x.done).map((x) => setText(x, e.loadMode)).join(', ') || 'nicio serie bifată'}</T>
            {e.loadMode && e.sets.some((x) => x.weight != null) ? <T v="label" style={{ fontSize: 12 }}>{[m.machineName(e.machineProfileId), LOAD_LABEL[e.loadMode]].filter(Boolean).join(', ')}</T> : null}
            {e.note ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 16, lineHeight: 21, color: colors.ink }}>{e.note}</T> : null}
          </View>
        </Pressable>
      )))}
      <T v="label" style={{ fontSize: 12.5, marginTop: space.md }}>Atinge un exercițiu ca să corectezi seriile.</T>
    </BottomSheet>
  );
}
function EditSets({ m, w, e, onDone }: { m: Movement; w: Workout; e: ExerciseLog; onDone: () => void }) {
  const store = useStore();
  const { notify } = useTaskSheet();
  const ops = useSetOps(m, e, w, notify);
  const [note, setNote] = useState(e.note ?? '');
  const save = () => { if ((note.trim() || null) !== (e.note ?? null)) void updateExercises(store, store.get('workouts', w.id)!, (xs) => xs.map((x) => (x.id === e.id ? { ...x, note: note.trim() || null } : x))); };
  return (
    <View style={{ paddingVertical: space.md, ...mStyles.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}><T v="itemTitle" style={{ flex: 1 }}>{e.name}</T><LinkBtn strong label="Gata" onPress={() => { save(); onDone(); }} /></View>
      {ops ? <SetRows e={e} ops={ops} /> : null}
      <Input value={note} onChangeText={setNote} onBlur={save} placeholder="Notiță la exercițiu" accessibilityLabel={`Notiță la ${e.name}`} />
    </View>
  );
}

/* ---------- Notează sau corectează ---------- */

export function LogSheet({ m, date, type: t0 = 'walking', log, onClose }: { m: Movement; date: LocalDate; type?: MovementType; log?: Workout; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const tz = useProfile().timezone;
  const activity = !log || log.kind === 'activity';
  const [type, setType] = useState<MovementType>(log?.type ?? t0);
  const [name, setName] = useState(log && log.name !== TYPE_LABEL[log.type] ? log.name : '');
  const [d, setD] = useState<LocalDate>(log?.date ?? date);
  const [cal, setCal] = useState(false);
  const [min, setMin] = useState<number | null>(log ? workoutMinutes(log) || null : null);
  const [intensity, setIntensity] = useState<Intensity | null>(log?.intensity ?? null);
  const [time, setTime] = useState<string | null>(log?.startedAt ? toLocalTime(log.startedAt, tz) : null);
  const [km, setKm] = useState<number | null>(log?.distanceKm ?? null);
  const [kcal, setKcal] = useState<number | null>(log?.calories ?? null);
  const [notes, setNotes] = useState(log?.notes ?? '');
  const [more, setMore] = useState(!!(log && (log.distanceKm || log.calories || log.notes || log.startedAt)));
  const [err, setErr] = useState<string | null>(null);
  const inten = intensity ?? (type === 'strength' ? null : defaultIntensity(type));
  const est = kcal == null ? energyOf({ ...(log ?? { exercises: [], kind: 'activity' }), type, intensity: inten, minutes: min, calories: null, fromTask: false } as unknown as Workout, m.mset?.bodyWeightKg) : null;
  const distance = ['walking', 'running', 'cycling', 'cardio', 'other'].includes(type);
  const save = async () => {
    setErr(null);
    if (!min) return setErr('Alege durata.');
    if (d > m.today) return setErr('Se notează doar ce s-a întâmplat deja. Pentru zilele care vin, adaugă în Plan.');
    const startedAt = time ? localToInstant(d, time, tz).toISOString() : null;
    const before = log?.startedAt ? toLocalTime(log.startedAt, tz) : null;
    const fields: LogEdit = { type, date: d, minutes: min, intensity: inten, distanceKm: distance ? km : null, calories: kcal, notes, name: name.trim() || (activity ? TYPE_LABEL[type] : log!.name) };
    try {
      if (log) { if (!(await act(() => editLog(store, log, { ...fields, ...(time !== before ? { startedAt } : {}) }), 'Corectat. Totalurile s-au actualizat.'))) return; }
      else if (!(await act(() => logActivity(store, { ...fields, type, date: d, minutes: min, startedAt }), `${name.trim() || TYPE_LABEL[type]} · ${min} min, ${d === m.today ? 'azi' : shortDate(d)}.`))) return;
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <BottomSheet title={log ? 'Corectează' : 'Notează o activitate'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }} accessibilityLiveRegion="polite">{err}</T> : null}<Button label="Salvează" onPress={save} /></View>}>
      {activity ? <Chips>{QUICK_TYPES.map((x) => <Chip key={x} small label={x === 'other' ? 'Altceva' : TYPE_LABEL[x]} selected={type === x} onPress={() => { setType(x); setIntensity(null); }} />)}</Chips> : null}
      {type === 'other' || !activity || name ? <Field label={activity ? 'Cum se numește' : 'Denumire'}><Input value={name} onChangeText={setName} placeholder={activity ? 'ex. Dans, drumeție' : log?.name} accessibilityLabel="Denumirea activității" /></Field> : null}
      <Field label="Durata">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
          <QuickNumber value={min} onChange={setMin} step={5} label="Minute" suffix="min" width={52} />
          <Chips>{[15, 30, 45, 60].map((x) => <Chip key={x} small label={`${x}`} selected={min === x} onPress={() => setMin(x)} />)}</Chips>
        </View>
      </Field>
      <Field label="Intensitate"><Chips>{(['light', 'moderate', 'vigorous'] as Intensity[]).map((i) => <Chip key={i} small label={INTENSITY_LABEL[i]} selected={inten === i} onPress={() => setIntensity(i)} />)}</Chips></Field>
      <Field label="Data">
        <Chips><Chip small label="Azi" selected={d === m.today} onPress={() => { setD(m.today); setCal(false); }} /><Chip small label={d === m.today ? 'Altă zi' : shortDate(d)} selected={d !== m.today} onPress={() => setCal((x) => !x)} /></Chips>
        {cal ? <CalendarPicker value={d} onChange={(x) => { setD(x); setCal(false); }} /> : null}
      </Field>
      {more ? (
        <>
          <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
            {distance ? <Field label="Distanța"><NumInput decimal width={80} value={km} onChange={setKm} label="Distanța în kilometri" unit="km" /></Field> : null}
            <Field label="Calorii active"><NumInput width={80} value={kcal} onChange={setKcal} label="Calorii active" unit={est ? `≈ ${est.kcal} estimate` : 'kcal'} /></Field>
          </View>
          <Field label="Ora de început" hint="Dacă se suprapune cu altă înregistrare, minutele comune se numără o dată."><TimeField label="Ora de început" value={time} onChange={setTime} /></Field>
          <Field label="Notiță"><Input value={notes} onChangeText={setNotes} multiline accessibilityLabel="Notiță" /></Field>
        </>
      ) : <LinkBtn strong label="Distanță, calorii, oră, notiță" onPress={() => setMore(true)} />}
    </BottomSheet>
  );
}

/* ---------- Obiectivele de mișcare și greutatea pentru estimare ---------- */

export function GoalsSheet({ m, only, onClose }: { m: Movement; only?: 'weight'; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const g = m.d.settings?.moveGoals ?? MOVE_GOALS;
  const [day, setDay] = useState<number | null>(g.dailyMin);
  const [week, setWeek] = useState<number | null>(g.weeklyIntenseMin);
  const [kg, setKg] = useState<number | null>(m.mset?.bodyWeightKg ?? null);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (!only && (!day || day > 600 || !week || week > 3000)) return setErr('Minutele zilnice sunt între 1 și 600, cele săptămânale între 1 și 3000.');
    if (kg != null && (kg < 25 || kg > 300)) return setErr('Greutatea e între 25 și 300 kg.');
    const ok = await act(async () => {
      if (!only && (day !== g.dailyMin || week !== g.weeklyIntenseMin)) await saveWellnessSettings(store, { moveGoals: { dailyMin: day!, weeklyIntenseMin: week! } }, 'Obiective de mișcare');
      if (kg !== (m.mset?.bodyWeightKg ?? null)) { const st = await ensureMovementSettings(store); await store.commit({ actor: 'user', kind: 'movement.settings', description: 'Greutate pentru estimarea caloriilor', ops: [{ type: 'patch', collection: 'movementSettings', id: st.id, changes: { bodyWeightKg: kg } }] }); }
    }, 'Salvat.');
    if (ok) onClose();
  };
  return (
    <BottomSheet title={only ? 'Caloriile, estimate' : 'Obiectivele de mișcare'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={save} /></View>}>
      {only ? null : (
        <>
          <Field label="Mișcare în fiecare zi" hint="Ușoară sau medie"><View style={{ alignSelf: 'flex-start' }}><QuickNumber value={day} onChange={setDay} step={5} label="Minute pe zi" suffix="min" width={56} /></View></Field>
          <Field label="Efort mediu-intens, pe săptămână"><View style={{ alignSelf: 'flex-start' }}><QuickNumber value={week} onChange={setWeek} step={10} label="Minute pe săptămână" suffix="min" width={56} /></View></Field>
        </>
      )}
      <Field label={only ? 'Greutatea ta' : 'Greutatea ta, pentru calorii (opțional)'}><View style={{ alignSelf: 'flex-start' }}><NumInput decimal width={84} value={kg} onChange={setKg} label="Greutatea corporală" unit="kg" /></View></Field>
      <T v="label" style={{ marginTop: space.md, lineHeight: 19, fontSize: 13 }}>Estimarea folosește durata, tipul, intensitatea și greutatea. Apare mereu cu „≈”, iar valoarea introdusă de tine o înlocuiește. Fără greutate nu se estimează nimic.</T>
    </BottomSheet>
  );
}

/* ---------- Un rând din istoric ---------- */

export function SessionRow({ m, w, onPress, noDate }: { m: Movement; w: Workout; onPress?: () => void; noDate?: boolean }) {
  const n = setCounts(w).done, min = workoutMinutes(w);
  return (
    <Pressable onPress={onPress ?? (() => openSession(w.id))} accessibilityRole="button" style={[kitStyles.row, { minHeight: 56, paddingVertical: space.sm }]}>
      <TypeMark type={w.type} />
      <View style={{ flex: 1 }}>
        <T style={{ fontFamily: fonts.serif, fontSize: 19, lineHeight: 23, color: colors.ink }} numberOfLines={1}>{w.name}</T>
        <T v="label" style={{ fontSize: 13, ...lining }}>{[noDate ? '' : shortDate(w.date), n ? `${n} ${n === 1 ? 'serie' : 'serii'}` : '', w.distanceKm ? `${String(w.distanceKm).replace('.', ',')} km` : '', w.partial ? 'parțială' : ''].filter(Boolean).join(' · ')}</T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T v="label" style={{ color: colors.ink, ...lining }}>{min ? `${min} min` : w.fromTask ? 'bifată' : ''}</T>
        <T v="label" style={{ fontSize: 12, lineHeight: 15, ...lining }}>{kcalText(energyOf(w, m.mset?.bodyWeightKg))}</T>
      </View>
    </Pressable>
  );
}
export { MenuRow };

const s = StyleSheet.create({
  title: { fontFamily: fonts.serifItalic, fontSize: 36, lineHeight: 42, color: colors.ink, marginTop: space.sm, textAlign: 'center' },
  name: { fontFamily: fonts.serif, fontSize: 23, lineHeight: 28, color: colors.ink, marginTop: space.lg, textAlign: 'center' },
  stats: { flexDirection: 'row', justifyContent: 'center', gap: space.xxl, marginTop: space.lg, paddingTop: space.md, paddingBottom: space.sm, borderTopWidth: hairline, borderTopColor: colors.divider },
  wins: { marginTop: space.lg, paddingTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider },
  small: { fontFamily: fonts.serifItalic, fontSize: 21, lineHeight: 26, color: colors.ink },
  feel: { flex: 1, alignItems: 'center', paddingVertical: 7, marginHorizontal: 2, borderRadius: 14, borderWidth: hairline, borderColor: 'transparent', minHeight: 64 },
});
