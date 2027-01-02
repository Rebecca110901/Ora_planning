/** My Workouts — biblioteca de șabloane, pe categorii. Un șablon e doar un punct de plecare: ce ai programat sau ai făcut nu se schimbă. */
import { router } from 'expo-router';
import { Heart, Plus } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { addPlannedOn, deleteRoutine, duplicateRoutine, sessionState, setRoutineArchived, startSession } from '@/domain/movement';
import { ensureMovement, isCardio, planText } from '@/domain/movementLibrary';
import { addSession } from '@/domain/movementProgram';
import type { WorkoutCategory, WorkoutRoutine } from '@/domain/types';
import { builtInWorkouts, canLighten, CATEGORIES, categoryOf, ensureWorkouts, importWorkouts, previewWorkouts, setBeginner, setFavorite, startArgs, versionOf } from '@/domain/workoutLibrary';
import { Button, EditorialHeader, Screen, T } from '@/ui/components';
import { BackButton, BottomSheet, Chip, Chips, kitStyles } from '@/ui/kit';
import { WorkoutForm } from '@/ui/movementEditor';
import { Art, LinkBtn, MenuRow, mStyles, num, shortDate, TypeMark, useAct, useMovement, type Movement } from '@/ui/movementKit';
import { DataSheet, PickDateSheet } from '@/ui/movementPlan';
import { LogSheet } from '@/ui/movementSession';
import { colors, fonts, lining, radius, space } from '@/ui/theme';

const PLAIN = '#EFEAE0';
type Filter = 'all' | 'fav' | WorkoutCategory | 'mine' | 'archived';

/** Ilustrația exercițiului reprezentativ, pe culoarea categoriei. La cele scurte, poziția finală, ca să nu semene cu varianta lungă. */
function Cover({ m, r, height, width }: { m: Movement; r: WorkoutRoutine; height: number; width: number }) {
  const def = [r.coverExerciseId, ...r.exercises.map((e) => e.exerciseId)].map((id) => m.byId.get(id ?? '')).find((e) => e?.illustration);
  const at = r.category === 'quick' && (def?.illustration?.frames.length ?? 0) > 1 ? 1 : 0;
  const f = def?.illustration?.frames[at];
  return (
    <View style={{ height, alignItems: 'center', justifyContent: 'center', backgroundColor: categoryOf(r.category)?.tint ?? PLAIN }}>
      {f ? <Art ill={def!.illustration} name={r.name} frame={at} width={Math.round(Math.min(width, ((height - 12) * f.width) / f.height))} /> : <TypeMark type={r.type} size={48} />}
    </View>
  );
}
function HeartBtn({ r, style }: { r: WorkoutRoutine; style?: object }) {
  const store = useStore();
  const act = useAct();
  return (
    <Pressable onPress={() => void act(() => setFavorite(store, r, !r.favorite))} accessibilityRole="checkbox" accessibilityState={{ checked: !!r.favorite }} accessibilityLabel={`${r.name}, la favorite`} style={[s.heart, style]}>
      <Heart size={19} color={r.favorite ? '#B4726C' : colors.ink} fill={r.favorite ? '#C98F89' : 'transparent'} strokeWidth={1.5} />
    </Pressable>
  );
}
const info = (r: WorkoutRoutine, est: number | null) => {
  const n = r.exercises.length, steps = n > 1 && r.exercises.every((e) => isCardio(e.loadMode));
  return [n ? `${n} ${steps ? 'etape' : n === 1 ? 'exercițiu' : 'exerciții'}` : '', est ? `~${est}\u00a0min` : ''].filter(Boolean).join(' · ');
};

export default function WorkoutsScreen() {
  const store = useStore();
  const act = useAct();
  const m = useMovement();
  const [filter, setFilter] = useState<Filter>('all');
  const [form, setForm] = useState<WorkoutRoutine | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [log, setLog] = useState<WorkoutRoutine | null>(null);
  const [data, setData] = useState(false);
  useEffect(() => { void ensureMovement(store).then(() => ensureWorkouts(store)); }, [store]);
  const all = m.d.routines;
  const live = all.filter((r) => !r.archived).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const shown = filter === 'archived' ? all.filter((r) => r.archived) : live.filter((r) => filter === 'all' || (filter === 'fav' ? r.favorite : filter === 'mine' ? !categoryOf(r.category) : r.category === filter));
  const groups = [...CATEGORIES.map((c) => ({ id: c.id as string, label: c.label, xs: shown.filter((r) => r.category === c.id) })), { id: 'mine', label: 'Fără categorie', xs: shown.filter((r) => !categoryOf(r.category)) }].filter((g) => g.xs.length);
  const open = all.find((r) => r.id === openId);
  const gone = m.list.length && live.length ? previewWorkouts(store, builtInWorkouts(store)).added : [];
  const chips: [Filter, string][] = [['all', 'Toate'], ['fav', 'Favorite'], ...CATEGORIES.map((c): [Filter, string] => [c.id, c.label]), ...(live.some((r) => !categoryOf(r.category)) ? [['mine', 'Fără categorie'] as [Filter, string]] : []), ...(all.some((r) => r.archived) ? [['archived', 'Arhivate'] as [Filter, string]] : [])];
  return (
    <Screen bottomInset={48}>
      <BackButton fallback="/movement" />
      <EditorialHeader compact small title="My Workouts." />
      <Chips>{chips.map(([k, l]) => <Chip key={k} small label={l} selected={filter === k} onPress={() => setFilter(filter === k ? 'all' : k)} />)}</Chips>
      <LinkBtn strong label="Antrenament nou" icon={<Plus size={16} color={colors.ink} strokeWidth={1.5} />} onPress={() => setForm('new')} />
      {groups.map((g, i) => (
        <View key={g.id}>
          <T style={[mStyles.h, { marginTop: i ? space.xl : space.sm, marginBottom: space.sm }]} accessibilityRole="header">{g.label}</T>
          <View style={s.grid}>
            {g.xs.map((r) => (
              <View key={r.id} style={[s.card, r.archived && { opacity: 0.6 }]}>
                <Pressable onPress={() => setOpenId(r.id)} accessibilityRole="button" accessibilityLabel={`${r.name}, ${info(r, versionOf(r, m.byId).estMinutes)}`} style={{ flex: 1 }}>
                  <Cover m={m} r={r} height={104} width={138} />
                  <View style={{ padding: 10, paddingTop: 8 }}>
                    <T style={{ fontFamily: fonts.serif, fontSize: 19, lineHeight: 22, color: colors.ink }}>{r.name}</T>
                    <T v="label" style={{ fontSize: 12.5, lineHeight: 17, marginTop: 2, ...lining }}>{info(r, versionOf(r, m.byId).estMinutes)}</T>
                  </View>
                </Pressable>
                <HeartBtn r={r} style={{ position: 'absolute', top: 0, right: 0 }} />
              </View>
            ))}
            {g.xs.length % 2 ? <View style={{ flexBasis: '46%', flexGrow: 1 }} /> : null}
          </View>
        </View>
      ))}
      {!shown.length ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 21, lineHeight: 28, color: colors.muted, marginTop: space.lg }}>{filter === 'fav' ? 'Atinge inima de pe un card și îl găsești aici.' : filter === 'all' ? 'Antrenamentele pe care le repeți stau aici.' : 'Nimic aici încă.'}</T> : null}
      <View style={{ marginTop: space.xl }}>
        {gone.length ? <LinkBtn label={gone.length === 1 ? `Readu „${gone[0].name}”` : `Readu cele ${gone.length} antrenamente Ora șterse`} onPress={() => void act(() => importWorkouts(store, builtInWorkouts(store)), 'Sunt din nou în bibliotecă.')} /> : null}
        <LinkBtn label="Importă antrenamente din fișier" onPress={() => setData(true)} />
      </View>

      {open ? <WorkoutSheet key={open.id} m={m} r={open} onClose={() => setOpenId(null)} onEdit={() => { setForm(open); setOpenId(null); }} onLog={() => { setLog(open); setOpenId(null); }} /> : null}
      {form ? <WorkoutForm m={m} routine={form === 'new' ? null : form} category={CATEGORIES.some((c) => c.id === filter) ? (filter as WorkoutCategory) : null} onClose={() => setForm(null)} /> : null}
      {log ? <LogSheet m={m} date={m.today} type={log.type} onClose={() => setLog(null)} /> : null}
      {data ? <DataSheet m={m} onClose={() => setData(false)} onActivate={() => { setData(false); router.push('/movement?tab=plan'); }} /> : null}
    </Screen>
  );
}

function WorkoutSheet({ m, r, onClose, onEdit, onLog }: { m: Movement; r: WorkoutRoutine; onClose: () => void; onEdit: () => void; onLog: () => void }) {
  const store = useStore();
  const act = useAct();
  const [mode, setMode] = useState<null | 'plan' | 'delete'>(null);
  const v = versionOf(r, m.byId);
  const next = m.d.sessions.filter((x) => x.routineId === r.id && x.date >= m.today && sessionState(m.d, x) === 'planned').sort((a, b) => a.date.localeCompare(b.date));
  const run = (fn: () => Promise<unknown>, msg: string) => { onClose(); void act(fn, msg); };
  const start = async () => {
    if (!r.exercises.length) return onLog();
    onClose();
    if (await act(() => startSession(store, m.d, m.ctx, { ...startArgs(r, m.byId), date: m.today, locationId: m.mset?.defaultLocationId ?? null }))) router.push('/movement/workout');
  };
  const schedule = (date: string, time: string | null) => run(() => (r.exercises.length ? addSession(store, { title: r.name, entries: v.entries, date, time, locationId: m.mset?.defaultLocationId ?? null, estimatedMinutes: v.estMinutes, routineId: r.id, type: r.type, intensity: r.intensity ?? null, notes: r.notes }, m.today) : addPlannedOn(store, date, r.id, time)), `${r.name}: ${shortDate(date)}${time ? `, la ${time}` : ''}.`);
  return (
    <BottomSheet title={r.name} onClose={onClose} footer={<Button label={r.exercises.length ? 'Start Workout' : 'Notează acum'} onPress={() => void start()} />}>
      <View style={{ borderRadius: radius.md, overflow: 'hidden' }}><Cover m={m} r={r} height={140} width={220} /><HeartBtn r={r} style={{ position: 'absolute', top: 2, right: 2 }} /></View>
      <T v="label" style={{ marginTop: space.md, ...lining }}>{[categoryOf(r.category)?.label, info(r, v.estMinutes)].filter(Boolean).join(' · ')}</T>
      {next.length ? <T v="label" style={{ fontSize: 13, ...lining }}>Programat: {next.slice(0, 4).map((x) => shortDate(x.date)).join(', ')}{next.length > 4 ? ` și încă ${next.length - 4}` : ''}</T> : null}
      {r.notes ? <T v="label" style={{ lineHeight: 20, marginTop: 4 }}>{r.notes}</T> : null}
      {canLighten(r, m.byId) ? (
        <View style={{ marginTop: space.md }}>
          <Chips><Chip small label="Seriile întregi" selected={!r.beginner} onPress={() => void act(() => setBeginner(store, r, false))} /><Chip small label="Pentru început, 2 serii" selected={!!r.beginner} onPress={() => void act(() => setBeginner(store, r, true))} /></Chips>
          {r.beginner ? <T v="label" style={{ fontSize: 12.5, lineHeight: 17, marginTop: 6 }}>Greutatea o alegi tu. Ia o variantă mai ușoară sau odihnește-te dacă e nevoie.</T> : null}
        </View>
      ) : null}
      <View style={{ marginTop: space.md }}>
        {v.entries.map((e) => (
          <Pressable key={e.id} disabled={!m.byId.has(e.exerciseId ?? '')} onPress={() => { onClose(); router.push({ pathname: '/movement/exercise/[id]', params: { id: e.exerciseId! } }); }} accessibilityRole="button" accessibilityHint="Deschide ghidul de execuție" style={[kitStyles.row, { paddingVertical: 6 }]}>
            <Art ill={m.byId.get(e.exerciseId ?? '')?.illustration} name={e.name} frame={0} width={56} />
            <View style={{ flex: 1 }}><T v="body">{e.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{[e.section === 'warmup' ? 'încălzire' : e.section === 'cooldown' ? 'revenire' : '', planText(e), e.weight ? `${num(e.weight)} kg` : '', e.restSec ? `pauză ${e.restSec} s` : ''].filter(Boolean).join(' · ')}</T></View>
          </Pressable>
        ))}
      </View>
      <View style={{ marginTop: space.md }}>
        <MenuRow label="Programează" hint="De câte ori vrei, în orice zi" onPress={() => setMode('plan')} />
        <MenuRow label="Editează" onPress={onEdit} />
        <MenuRow label="Duplică" onPress={() => run(() => duplicateRoutine(store, r), `${r.name}: copie nouă.`)} />
        <MenuRow label={r.archived ? 'Readu din arhivă' : 'Arhivează'} onPress={() => run(() => setRoutineArchived(store, r, !r.archived), r.archived ? `${r.name}: din nou în listă.` : `${r.name}: arhivat.`)} />
        <MenuRow danger label="Șterge" onPress={() => setMode('delete')} />
      </View>
      {mode === 'plan' ? <PickDateSheet m={m} title={`Programează ${r.name}`} label="Adaugă în plan" minutes={v.estMinutes ?? 45} onClose={() => setMode(null)} onPick={schedule} /> : null}
      {mode === 'delete' ? (
        <BottomSheet title="Ștergi antrenamentul?" onClose={() => setMode(null)} footer={<View style={{ gap: space.sm }}><Button label="Șterge" variant="danger" onPress={() => run(() => deleteRoutine(store, r), `${r.name}: șters din My Workouts.`)} /><Button label="Păstrează" variant="ghost" onPress={() => setMode(null)} /></View>}>
          <T v="label" style={{ lineHeight: 20 }}>Dispare din My Workouts și din planul săptămânal recurent. Sesiunile făcute cu el și cele deja programate în calendar rămân.</T>
        </BottomSheet>
      ) : null}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  card: { flexBasis: '46%', flexGrow: 1, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  heart: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
