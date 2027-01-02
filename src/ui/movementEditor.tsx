/**
 * Movement — editorul unei sesiuni sau al unui șablon: aceleași rânduri, din aceeași bibliotecă.
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useStore } from '@/data/StoreProvider';
import { saveRoutine, TYPE_LABEL } from '@/domain/movement';
import { entryFor, hasWeight, isCardio, isHold, muscleGroups, MUSCLES } from '@/domain/movementLibrary';
import { editSession, hasSeries, validateEntries } from '@/domain/movementProgram';
import type { EntrySection, ExerciseTemplate, MovementType, PlannedSession, WorkoutCategory, WorkoutRoutine } from '@/domain/types';
import { CATEGORIES } from '@/domain/workoutLibrary';
import { Button, T } from './components';
import { BottomSheet, Chip, Chips, Field, Input } from './kit';
import { Art, ExercisePicker, LinkBtn, mStyles, NumInput, useAct, type Movement } from './movementKit';
import { colors, fonts, hairline, space } from './theme';

export const SECTIONS: { id: EntrySection; label: string }[] = [{ id: 'warmup', label: 'Warm up' }, { id: 'main', label: 'Strength training' }, { id: 'cooldown', label: 'Cool down' }];
/** Partea principală, după ce conține: la cardio și mobilitate nu scrie „Strength training”. */
export function mainLabel(m: Movement, entries: Pick<ExerciseTemplate, 'exerciseId' | 'section'>[]) {
  const cats = new Set(entries.filter((e) => (e.section ?? 'main') === 'main').map((e) => m.byId.get(e.exerciseId ?? '')?.category));
  const only = (...x: string[]) => cats.size > 0 && [...cats].every((c) => !!c && x.includes(c));
  return only('cardio') ? 'Cardio' : only('core') ? 'Abs & core' : only('cardio', 'recovery') ? 'Slow movement' : 'Strength training';
}
const secOf = (e: ExerciseTemplate): EntrySection => e.section ?? 'main';

export function EntryEditor({ m, entries, onChange, weights }: { m: Movement; entries: ExerciseTemplate[]; onChange: (xs: ExerciseTemplate[]) => void; weights?: boolean }) {
  const [pick, setPick] = useState<{ section: EntrySection; replace?: ExerciseTemplate } | null>(null);
  const set = (id: string, ch: Partial<ExerciseTemplate>) => onChange(entries.map((e) => (e.id === id ? { ...e, ...ch, setPlan: null } : e)));
  const move = (e: ExerciseTemplate, dir: -1 | 1) => {
    const same = entries.filter((x) => secOf(x) === secOf(e));
    const other = same[same.indexOf(e) + dir];
    if (!other) return;
    onChange(entries.map((x) => (x === e ? other : x === other ? e : x)));
  };
  return (
    <View>
      {SECTIONS.map((sec) => {
        const xs = entries.filter((e) => secOf(e) === sec.id);
        return (
          <View key={sec.id}>
            <T style={mStyles.h}>{sec.id === 'main' ? mainLabel(m, entries) : sec.label}</T>
            {xs.map((e) => {
              const def = e.exerciseId ? m.byId.get(e.exerciseId) : undefined;
              const range = (a: keyof ExerciseTemplate, b: keyof ExerciseTemplate, unit: string) => (
                <>
                  <NumInput width={50} value={e[a] as number | null} onChange={(v) => set(e.id, { [a]: v, ...(v != null && ((e[b] as number | null) ?? 0) < v ? { [b]: v } : {}) })} label={`${e.name}: ${unit} minim`} unit={`${unit} min.`} />
                  <NumInput width={50} value={(e[b] ?? e[a]) as number | null} onChange={(v) => set(e.id, { [b]: v })} label={`${e.name}: ${unit} maxim`} unit="max." />
                </>
              );
              return (
                <View key={e.id} style={s.item}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <Art ill={def?.illustration} name={e.name || '?'} frame={0} width={52} />
                    <Pressable onPress={() => setPick({ section: sec.id, replace: e })} accessibilityRole="button" accessibilityHint="Înlocuiește exercițiul" style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>
                      <T style={{ fontFamily: fonts.serif, fontSize: 19, lineHeight: 23, color: colors.ink }}>{e.name}</T>
                      <T v="label" style={{ fontSize: 12.5 }}>Înlocuiește</T>
                    </Pressable>
                    <Pressable onPress={() => move(e, -1)} accessibilityRole="button" accessibilityLabel={`${e.name}: mai sus`} style={s.mini}><ArrowUp size={17} color={colors.muted} strokeWidth={1.5} /></Pressable>
                    <Pressable onPress={() => move(e, 1)} accessibilityRole="button" accessibilityLabel={`${e.name}: mai jos`} style={s.mini}><ArrowDown size={17} color={colors.muted} strokeWidth={1.5} /></Pressable>
                    <Pressable onPress={() => onChange(entries.filter((x) => x.id !== e.id))} accessibilityRole="button" accessibilityLabel={`Scoate ${e.name}`} style={s.mini}><Trash2 size={17} color={colors.muted} strokeWidth={1.5} /></Pressable>
                  </View>
                  <View style={s.nums}>
                    {isCardio(e.loadMode) || e.minutesMin != null ? range('minutesMin', 'minutesMax', 'minute') : (
                      <>
                        <NumInput width={50} value={e.sets} onChange={(v) => set(e.id, { sets: Math.max(1, v ?? 1) })} label={`${e.name}: serii`} unit="serii" />
                        {isHold(e.loadMode) || e.secondsMin != null ? range('secondsMin', 'secondsMax', 'sec.') : range('reps', 'repsMax', 'rep.')}
                        {weights && hasWeight(e.loadMode) ? <NumInput decimal width={58} value={e.weight} onChange={(v) => set(e.id, { weight: v })} label={`${e.name}: greutate`} unit="kg" /> : null}
                        {weights ? <NumInput width={50} value={e.restSec} onChange={(v) => set(e.id, { restSec: v, restMaxSec: null })} label={`${e.name}: pauza`} unit="pauză, s" /> : null}
                      </>
                    )}
                  </View>
                </View>
              );
            })}
            <LinkBtn strong label={xs.length ? 'Adaugă' : `Adaugă ${sec.id === 'main' ? 'un exercițiu' : 'cardio ușor'}`} icon={<Plus size={16} color={colors.ink} strokeWidth={1.5} />} onPress={() => setPick({ section: sec.id })} />
          </View>
        );
      })}
      {pick ? (
        <ExercisePicker m={m} title={pick.replace ? `În loc de ${pick.replace.name}` : 'Adaugă un exercițiu'} suggested={pick.replace ? [...new Set([...(pick.replace.alternativeIds ?? []), ...(m.byId.get(pick.replace.exerciseId ?? '')?.alternativeIds ?? [])])] : []} onClose={() => setPick(null)}
          onPick={(def) => {
            const fresh = entryFor(def, pick.section, pick.replace);
            onChange(pick.replace ? entries.map((e) => (e.id === pick.replace!.id ? { ...fresh, id: e.id } : e)) : insert(entries, fresh));
            setPick(null);
          }} />
      ) : null}
    </View>
  );
}
const rank: Record<EntrySection, number> = { warmup: 0, main: 1, cooldown: 2 };
function insert(xs: ExerciseTemplate[], e: ExerciseTemplate) {
  const at = xs.findIndex((x) => rank[secOf(x)] > rank[secOf(e)]);
  return at < 0 ? [...xs, e] : [...xs.slice(0, at), e, ...xs.slice(at)];
}

/* ---------- Doar acum sau și de acum înainte ---------- */

export function ScopeSheet({ onPick, onClose }: { onPick: (x: 'this' | 'future') => void; onClose: () => void }) {
  return (
    <BottomSheet title="Unde aplic schimbarea?" onClose={onClose} footer={<View style={{ gap: space.sm }}><Button label="Doar azi" onPress={() => onPick('this')} /><Button label="Și în viitoarele, de același tip" variant="ghost" onPress={() => onPick('future')} /></View>}>
      <T v="label" style={{ lineHeight: 20 }}>Antrenamentele terminate nu se schimbă. În sesiunile viitoare duc doar ce ai modificat; restul fiecărei săptămâni rămâne.</T>
    </BottomSheet>
  );
}

export function SessionEditor({ m, session, onClose }: { m: Movement; session: PlannedSession; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const [title, setTitle] = useState(session.title);
  const [entries, setEntries] = useState(session.entries);
  const [scope, setScope] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (x: 'this' | 'future') => {
    setScope(false); onClose();
    await act(() => editSession(store, session, { title: title !== session.title ? title : undefined, entries }, x, m.today), x === 'future' ? 'Modificat aici și în viitoarele.' : 'Sesiunea e modificată.');
  };
  const next = () => { const e = !title.trim() ? 'Dă un nume sesiunii.' : validateEntries(entries); if (e) return setErr(e); if (hasSeries(session)) setScope(true); else void save('this'); };
  return (
    <BottomSheet title="Editează sesiunea" onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={next} /></View>}>
      <Field label="Denumire"><Input value={title} onChangeText={setTitle} /></Field>
      <EntryEditor m={m} entries={entries} onChange={(x) => { setErr(null); setEntries(x); }} />
      {scope ? <ScopeSheet onPick={save} onClose={() => setScope(false)} /> : null}
    </BottomSheet>
  );
}

/* ---------- My Workouts: formularul ---------- */

const TYPES: MovementType[] = ['strength', 'pilates', 'yoga', 'stretching', 'mobility', 'cardio', 'walking', 'cycling', 'other'];

export function WorkoutForm({ m, routine, initial, category: c0, onClose }: { m: Movement; category?: WorkoutCategory | null; routine?: WorkoutRoutine | null; initial?: { name: string; entries: ExerciseTemplate[]; estMinutes?: number | null }; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const [name, setName] = useState(routine?.name ?? initial?.name ?? '');
  const [type, setType] = useState<MovementType>(routine?.type ?? 'strength');
  const [est, setEst] = useState<number | null>(routine?.estMinutes ?? initial?.estMinutes ?? null);
  const [xs, setXs] = useState<ExerciseTemplate[]>(routine?.exercises ?? initial?.entries.map((e) => ({ ...e, id: newId() })) ?? []);
  const [muscles, setMuscles] = useState<string[] | null>(routine?.muscles ?? null);
  const [cat, setCat] = useState<WorkoutCategory | null>(routine?.category ?? c0 ?? null);
  const [cover, setCover] = useState<string | null>(routine?.coverExerciseId ?? null);
  const [notes, setNotes] = useState(routine?.notes ?? '');
  const [err, setErr] = useState<string | null>(null);
  const auto = routineMuscles(m, { muscles: null, exercises: xs });
  const shown = muscles ?? auto;
  const covers = [...new Map(xs.map((e) => m.byId.get(e.exerciseId ?? '')).filter((x) => !!x?.illustration).map((x) => [x!.id, x!])).values()];
  const save = async () => {
    const e = !name.trim() ? 'Dă un nume antrenamentului.' : xs.length ? validateEntries(xs) : null;
    if (e) return setErr(e);
    if (await act(() => saveRoutine(store, { name, type, estMinutes: est, intensity: routine?.intensity ?? null, muscles, notes: notes.trim() || null, category: cat, coverExerciseId: covers.some((x) => x.id === cover) ? cover : null, exercises: xs }, routine?.id), routine ? 'Antrenamentul e modificat. Ce ai făcut deja rămâne la fel.' : `${name.trim()} e în My Workouts.`)) onClose();
  };
  return (
    <BottomSheet title={routine ? 'Editează antrenamentul' : 'Antrenament nou'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={save} /></View>}>
      <Field label="Denumire"><Input value={name} onChangeText={(x) => { setErr(null); setName(x); }} placeholder="ex. Glute Day" accessibilityLabel="Denumirea antrenamentului" /></Field>
      <Field label="Categoria"><Chips>{CATEGORIES.map((x) => <Chip key={x.id} small label={x.label} selected={cat === x.id} onPress={() => { const on = cat === x.id ? null : x.id; setCat(on); if (!routine && on) setType(on === 'cardio' ? 'cardio' : on === 'recovery' ? 'mobility' : 'strength'); }} />)}</Chips></Field>
      <Field label="Tip"><Chips>{TYPES.map((t) => <Chip key={t} small label={TYPE_LABEL[t]} selected={type === t} onPress={() => setType(t)} />)}</Chips></Field>
      <Field label="Durata estimată (opțional)"><View style={{ alignSelf: 'flex-start' }}><NumInput value={est} onChange={(v) => setEst(v || null)} label="Durata estimată" unit="minute" /></View></Field>
      <EntryEditor m={m} entries={xs} onChange={(x) => { setErr(null); setXs(x); }} weights />
      {covers.length > 1 ? <Field label="Ilustrația cardului"><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{covers.map((x) => { const on = (covers.some((y) => y.id === cover) ? cover : covers[0].id) === x.id; return <Pressable key={x.id} onPress={() => setCover(x.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={x.name} style={{ padding: 4, borderRadius: 10, borderWidth: 1.2, borderColor: on ? colors.ink : 'transparent' }}><Art ill={x.illustration} name={x.name} frame={0} width={58} /></Pressable>; })}</View></Field> : null}
      <Field label="Grupe musculare" hint={muscles ? undefined : 'Deduse din exerciții; le poți schimba.'}><Chips>{MUSCLES.map((x) => <Chip key={x} small label={x} selected={shown.includes(x)} onPress={() => setMuscles(shown.includes(x) ? shown.filter((y) => y !== x) : [...shown, x])} />)}</Chips></Field>
      <Field label="Notițe (opțional)"><Input value={notes} onChangeText={setNotes} multiline accessibilityLabel="Notițe" /></Field>
    </BottomSheet>
  );
}
export const routineMuscles = (m: Movement, r: Pick<WorkoutRoutine, 'muscles' | 'exercises'>) => r.muscles ?? [...new Set(r.exercises.flatMap((e) => { const d = m.byId.get(e.exerciseId ?? ''); return d ? muscleGroups(d) : []; }))];

const s = StyleSheet.create({
  item: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  mini: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  nums: { flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' },
});
