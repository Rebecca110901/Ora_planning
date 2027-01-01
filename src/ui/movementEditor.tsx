/**
 * Movement — editorul unei sesiuni sau al unui șablon: aceleași rânduri, din aceeași bibliotecă.
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { duplicateRoutine, saveRoutine, setRoutineArchived, TYPE_LABEL } from '@/domain/movement';
import { entryFor, hasWeight, isCardio, isHold } from '@/domain/movementLibrary';
import { editSession, validateEntries } from '@/domain/movementProgram';
import type { EntrySection, ExerciseTemplate, MovementType, PlannedSession, WorkoutRoutine } from '@/domain/types';
import { Button, T } from './components';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles } from './kit';
import { Art, ExercisePicker, LinkBtn, mStyles, NumInput, type Movement } from './movementKit';
import { colors, fonts, hairline, space } from './theme';

export const SECTIONS: { id: EntrySection; label: string }[] = [{ id: 'warmup', label: 'Warm up' }, { id: 'main', label: 'Strength training' }, { id: 'cooldown', label: 'Cool down' }];
const secOf = (e: ExerciseTemplate): EntrySection => e.section ?? 'main';

export function EntryEditor({ m, entries, onChange, weights }: { m: Movement; entries: ExerciseTemplate[]; onChange: (xs: ExerciseTemplate[]) => void; weights?: boolean }) {
  const [pick, setPick] = useState<{ section: EntrySection; replace?: ExerciseTemplate } | null>(null);
  const set = (id: string, ch: Partial<ExerciseTemplate>) => onChange(entries.map((e) => (e.id === id ? { ...e, ...ch } : e)));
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
            <T style={mStyles.h}>{sec.label}</T>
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

export function ScopeSheet({ code, onPick, onClose }: { code: string | null; onPick: (x: 'this' | 'future') => void; onClose: () => void }) {
  return (
    <BottomSheet title="Unde aplic schimbarea?" onClose={onClose} footer={<View style={{ gap: space.sm }}><Button label="Doar în sesiunea asta" onPress={() => onPick('this')} /><Button label={`Și în sesiunile ${code ?? ''} viitoare`} variant="ghost" onPress={() => onPick('future')} /></View>}>
      <T v="label">Antrenamentele terminate nu se schimbă. În sesiunile viitoare duc doar ce ai modificat; seriile și repetările fiecărei săptămâni rămân.</T>
    </BottomSheet>
  );
}

export function SessionEditor({ m, session, onClose, onDone }: { m: Movement; session: PlannedSession; onClose: () => void; onDone: (x: string) => void }) {
  const store = useStore();
  const [title, setTitle] = useState(session.title);
  const [entries, setEntries] = useState(session.entries);
  const [scope, setScope] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (x: 'this' | 'future') => {
    try { const n = await editSession(store, session, { title: title !== session.title ? title : undefined, entries }, x, m.today); onDone(n > 1 ? `Modificat în ${n} sesiuni.` : 'Sesiunea e modificată.'); onClose(); } catch (e) { setScope(false); setErr((e as Error).message); }
  };
  const next = () => { const e = !title.trim() ? 'Dă un nume sesiunii.' : validateEntries(entries); if (e) return setErr(e); if (session.programId) setScope(true); else void save('this'); };
  return (
    <BottomSheet title="Editează sesiunea" onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={next} /></View>}>
      <Field label="Denumire"><Input value={title} onChangeText={setTitle} /></Field>
      <EntryEditor m={m} entries={entries} onChange={(x) => { setErr(null); setEntries(x); }} />
      {scope ? <ScopeSheet code={session.code} onPick={save} onClose={() => setScope(false)} /> : null}
    </BottomSheet>
  );
}

/* ---------- Șabloanele mele ---------- */

const TYPES: MovementType[] = ['strength', 'pilates', 'cardio', 'walking', 'stretching', 'yoga', 'other'];

export function TemplatesSheet({ m, onClose, initial }: { m: Movement; onClose: () => void; initial?: ExerciseTemplate[] }) {
  const store = useStore();
  const [edit, setEdit] = useState<WorkoutRoutine | 'new' | null>(initial ? 'new' : null);
  const [archived, setArchived] = useState(false);
  const list = m.d.routines.filter((r) => archived || !r.archived);
  return (
    <BottomSheet title="Șabloanele mele" onClose={onClose} footer={<Button label="Șablon nou" onPress={() => setEdit('new')} />}>
      {list.map((r) => (
        <View key={r.id} style={[kitStyles.row, { flexWrap: 'wrap', gap: 0 }, r.archived && { opacity: 0.6 }]}>
          <Pressable onPress={() => setEdit(r)} style={{ width: '100%', minHeight: 44 }} accessibilityRole="button">
            <T style={{ fontFamily: fonts.serif, fontSize: 20, color: colors.ink }}>{r.name}</T>
            <T v="label" style={{ fontSize: 12.5 }}>{TYPE_LABEL[r.type]} · {r.exercises.length} exerciții{r.estMinutes ? ` · ~${r.estMinutes} min` : ''}{r.archived ? ' · arhivat' : ''}</T>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: space.xl }}>
            <LinkBtn label="Duplică" onPress={() => duplicateRoutine(store, r)} />
            <LinkBtn label={r.archived ? 'Readu' : 'Arhivează'} onPress={() => setRoutineArchived(store, r, !r.archived)} />
          </View>
        </View>
      ))}
      {!m.d.routines.length ? <T v="label">Salvează o combinație de exerciții și o pui oricând în plan.</T> : null}
      {m.d.routines.some((r) => r.archived) ? <LinkBtn label={archived ? 'Ascunde arhivate' : 'Arată arhivate'} onPress={() => setArchived((x) => !x)} /> : null}
      {edit ? <TemplateForm m={m} routine={edit === 'new' ? null : edit} initial={initial} onClose={() => setEdit(null)} /> : null}
    </BottomSheet>
  );
}

function TemplateForm({ m, routine, initial, onClose }: { m: Movement; routine: WorkoutRoutine | null; initial?: ExerciseTemplate[]; onClose: () => void }) {
  const store = useStore();
  const [name, setName] = useState(routine?.name ?? '');
  const [type, setType] = useState<MovementType>(routine?.type ?? 'strength');
  const [est, setEst] = useState<number | null>(routine?.estMinutes ?? null);
  const [xs, setXs] = useState<ExerciseTemplate[]>(routine?.exercises ?? initial ?? []);
  const [notes, setNotes] = useState(routine?.notes ?? '');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      const e = xs.length ? validateEntries(xs) : null;
      if (e) throw new Error(e);
      await saveRoutine(store, { name, type, estMinutes: est, intensity: routine?.intensity ?? null, notes: notes.trim() || null, exercises: xs }, routine?.id);
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <BottomSheet title={routine ? 'Editează șablonul' : 'Șablon nou'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={save} /></View>}>
      <Field label="Denumire"><Input value={name} onChangeText={setName} placeholder="ex. Lower Body" /></Field>
      <Field label="Tip"><Chips>{TYPES.map((t) => <Chip key={t} small label={TYPE_LABEL[t]} selected={type === t} onPress={() => setType(t)} />)}</Chips></Field>
      <Field label="Durata estimată"><View style={{ alignSelf: 'flex-start' }}><NumInput value={est} onChange={(v) => setEst(v || null)} label="Durata estimată" unit="minute" /></View></Field>
      <EntryEditor m={m} entries={xs} onChange={setXs} weights />
      <Field label="Observații (opțional)"><Input value={notes} onChangeText={setNotes} multiline /></Field>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  item: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  mini: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  nums: { flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' },
});
