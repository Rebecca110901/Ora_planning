/** My Workouts — antrenamentele tale reutilizabile. Un șablon e doar un punct de plecare: ce ai făcut deja nu se schimbă. */
import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { addPlannedOn, deleteRoutine, duplicateRoutine, setRoutineArchived, startSession, TYPE_LABEL } from '@/domain/movement';
import { planText } from '@/domain/movementLibrary';
import { addSession } from '@/domain/movementProgram';
import type { WorkoutRoutine } from '@/domain/types';
import { Button, EditorialHeader, Screen, T } from '@/ui/components';
import { BackButton, BottomSheet, kitStyles } from '@/ui/kit';
import { routineMuscles, WorkoutForm } from '@/ui/movementEditor';
import { Art, Dots, LinkBtn, MenuRow, shortDate, TypeMark, useAct, useMovement } from '@/ui/movementKit';
import { LogSheet } from '@/ui/movementSession';
import { PickDateSheet } from '@/ui/movementPlan';
import { colors, fonts, lining, space } from '@/ui/theme';

export default function WorkoutsScreen() {
  const store = useStore();
  const act = useAct();
  const m = useMovement();
  const [form, setForm] = useState<WorkoutRoutine | 'new' | null>(null);
  const [menu, setMenu] = useState<WorkoutRoutine | null>(null);
  const [mode, setMode] = useState<null | 'plan' | 'delete'>(null);
  const [log, setLog] = useState<WorkoutRoutine | null>(null);
  const [archived, setArchived] = useState(false);
  const all = m.d.routines;
  const list = all.filter((r) => archived || !r.archived).sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || b.updatedAt.localeCompare(a.updatedAt));
  const close = () => { setMenu(null); setMode(null); };
  const start = async (r: WorkoutRoutine) => {
    close();
    if (!r.exercises.length) return setLog(r);
    if (await act(() => startSession(store, m.d, m.ctx, { entries: r.exercises, name: r.name, date: m.today, locationId: m.mset?.defaultLocationId ?? null, routineId: r.id }))) router.push('/movement/workout');
  };
  return (
    <Screen bottomInset={48}>
      <BackButton fallback="/movement" />
      <EditorialHeader compact small title="My Workouts." />
      <LinkBtn strong label="Antrenament nou" icon={<Plus size={16} color={colors.ink} strokeWidth={1.5} />} onPress={() => setForm('new')} />
      {list.map((r) => {
        const art = r.exercises.map((e) => m.byId.get(e.exerciseId ?? '')).find((e) => e?.illustration && e.category !== 'cardio');
        const n = r.exercises.length, groups = routineMuscles(m, r);
        return (
          <View key={r.id} style={[kitStyles.row, { paddingVertical: space.sm }, r.archived && { opacity: 0.55 }]}>
            <Pressable onPress={() => setMenu(r)} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60 }}>
              <View style={{ width: 60, alignItems: 'center' }}>{art ? <Art ill={art.illustration} name={art.name} frame={0} width={60} /> : <TypeMark type={r.type} size={44} />}</View>
              <View style={{ flex: 1 }}>
                <T style={{ fontFamily: fonts.serif, fontSize: 21, lineHeight: 25, color: colors.ink }}>{r.name}</T>
                <T v="label" style={{ fontSize: 13, ...lining }}>{[TYPE_LABEL[r.type], n ? `${n} ${n === 1 ? 'exercițiu' : 'exerciții'}` : '', r.estMinutes ? `~${r.estMinutes} min` : '', r.archived ? 'arhivat' : ''].filter(Boolean).join(' · ')}</T>
                {groups.length ? <T v="label" style={{ fontSize: 12.5 }} numberOfLines={1}>{groups.slice(0, 3).join(', ')}</T> : null}
              </View>
            </Pressable>
            <Dots label={`Opțiuni pentru ${r.name}`} onPress={() => setMenu(r)} />
          </View>
        );
      })}
      {!list.length ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 21, lineHeight: 28, color: colors.muted, marginTop: space.lg }}>Antrenamentele pe care le repeți stau aici. Creează unul sau salvează-l din plan.</T> : null}
      {all.some((r) => r.archived) ? <LinkBtn label={archived ? 'Ascunde arhivate' : 'Arată arhivate'} onPress={() => setArchived((x) => !x)} /> : null}

      {menu ? (
        <BottomSheet title={menu.name} onClose={close} footer={<Button label={menu.exercises.length ? 'Începe acum' : 'Notează acum'} onPress={() => void start(menu)} />}>
          {menu.notes ? <T v="label" style={{ lineHeight: 20 }}>{menu.notes}</T> : null}
          <MenuRow label="Programează" onPress={() => setMode('plan')} />
          <MenuRow label="Editează" onPress={() => { setForm(menu); close(); }} />
          <MenuRow label="Duplică" onPress={() => { const r = menu; close(); void act(() => duplicateRoutine(store, r), `${r.name}: copie nouă.`); }} />
          <MenuRow label={menu.archived ? 'Readu din arhivă' : 'Arhivează'} onPress={() => { const r = menu; close(); void act(() => setRoutineArchived(store, r, !r.archived), r.archived ? `${r.name}: din nou în listă.` : `${r.name}: arhivat.`); }} />
          <MenuRow danger label="Șterge" onPress={() => setMode('delete')} />
          {menu.exercises.map((e) => <T key={e.id} v="label" style={{ marginTop: space.sm, ...lining }}>{e.name} · {planText(e)}{e.weight ? ` · ${String(e.weight).replace('.', ',')} kg` : ''}</T>)}
          {mode === 'plan' ? <PickDateSheet m={m} title={`Programează ${menu.name}`} label="Adaugă în plan" minutes={menu.estMinutes ?? 45} onClose={() => setMode(null)} onPick={(date, time) => { const r = menu; close(); void act(() => (r.exercises.length ? addSession(store, { title: r.name, entries: r.exercises, date, time, locationId: m.mset?.defaultLocationId ?? null, estimatedMinutes: r.estMinutes, routineId: r.id, notes: r.notes }, m.today) : addPlannedOn(store, date, r.id, time)), `${r.name}: ${shortDate(date)}${time ? `, la ${time}` : ''}.`); }} /> : null}
          {mode === 'delete' ? (
            <BottomSheet title="Ștergi antrenamentul?" onClose={() => setMode(null)} footer={<View style={{ gap: space.sm }}><Button label="Șterge" variant="danger" onPress={() => { const r = menu; close(); void act(() => deleteRoutine(store, r), `${r.name}: șters din My Workouts.`); }} /><Button label="Păstrează" variant="ghost" onPress={() => setMode(null)} /></View>}>
              <T v="label" style={{ lineHeight: 20 }}>Dispare din My Workouts și din planul săptămânal recurent. Sesiunile făcute cu el și cele deja programate în calendar rămân.</T>
            </BottomSheet>
          ) : null}
        </BottomSheet>
      ) : null}
      {form ? <WorkoutForm m={m} routine={form === 'new' ? null : form} onClose={() => setForm(null)} /> : null}
      {log ? <LogSheet m={m} date={m.today} type={log.type} onClose={() => setLog(null)} /> : null}
    </Screen>
  );
}
