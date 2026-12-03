/**
 * Active Workout — mod dedicat, gândit pentru telefon: butoane mari, valori precompletate,
 * salvare automată la fiecare atingere (rezistă la închiderea aplicației sau blocarea ecranului).
 * Finish workout salvează ce ai făcut; rutina originală rămâne neschimbată.
 */
import { router } from 'expo-router';
import { ArrowDown, ArrowUp, Check, Pause, Play, Plus, Timer } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useStore } from '@/data/StoreProvider';
import {
  activeWorkout, discardWorkout, elapsedMs, exerciseKey, exerciseKeys, finishWorkout, lastResult, patchWorkout, pauseWorkout, prefill, resumeWorkout,
  setWorkoutNotes, summarize, toggleSet, updateExercises, type WorkoutSummary,
} from '@/domain/movement';
import type { ExerciseLog, Workout } from '@/domain/types';
import { Button, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, BottomSheet, Field, Input, kitStyles } from '@/ui/kit';
import { colors, fonts, hairline, lining, radius, space } from '@/ui/theme';
import { QuickNumber, SAGE, useMovementData } from '@/ui/wellnessUi';

const mmss = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return `${h ? `${h}:` : ''}${h ? String(m).padStart(2, '0') : m}:${String(s).padStart(2, '0')}`; };

export default function WorkoutScreen() {
  const store = useStore();
  const d = useMovementData();
  const w = activeWorkout(d);
  const [summary, setSummary] = useState<{ w: Workout; s: WorkoutSummary } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [menu, setMenu] = useState<ExerciseLog | null>(null);
  const [adding, setAdding] = useState<null | 'add' | { replace: string }>(null);
  const [confirm, setConfirm] = useState<null | 'finish' | 'discard'>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const restLeft = w?.restUntil ? Date.parse(w.restUntil) - now : 0;
  useEffect(() => {
    if (w?.restUntil && restLeft <= 0) {
      try { (navigator as Navigator & { vibrate?: (n: number) => void }).vibrate?.(250); } catch { /* nu e suportat */ }
      void patchWorkout(store, w, { restUntil: null }, 'Odihnă încheiată');
    }
  }, [restLeft <= 0, w?.restUntil]); // eslint-disable-line react-hooks/exhaustive-deps

  if (summary) return <Summary data={summary} />;
  if (!w) {
    return (
      <Screen>
        <BackButton fallback="/wellness" />
        <T style={{ fontFamily: fonts.serifItalic, fontSize: 22, color: colors.muted, marginTop: space.xl }}>Niciun antrenament în desfășurare.</T>
        <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Button label="Înapoi la Movement" variant="ghost" onPress={() => router.replace({ pathname: '/wellness', params: { tab: 'move' } })} /></View>
      </Screen>
    );
  }
  const defaultRest = d.settings?.defaultRestSec ?? 90;
  const paused = w.status === 'paused';
  const doneSets = w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
  const totalSets = w.exercises.filter((e) => !e.skipped).reduce((n, e) => n + e.sets.length, 0);
  const upd = (fn: (xs: ExerciseLog[]) => ExerciseLog[]) => updateExercises(store, store.get('workouts', w.id)!, fn);
  const move = (i: number, dir: -1 | 1) => upd((xs) => { const j = i + dir; if (j < 0 || j >= xs.length) return xs; const c = [...xs]; [c[i], c[j]] = [c[j], c[i]]; return c; });

  return (
    <Screen bottomInset={120}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <BackButton fallback="/wellness" />
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => (paused ? resumeWorkout(store, w) : pauseWorkout(store, w))} accessibilityRole="button" style={s.pill}>
          {paused ? <Play size={16} color={colors.ink} strokeWidth={1.7} /> : <Pause size={16} color={colors.ink} strokeWidth={1.7} />}
          <T v="label" style={{ color: colors.ink }}>{paused ? 'Reia' : 'Pauză'}</T>
        </Pressable>
      </View>
      <T style={{ fontFamily: fonts.serif, fontSize: 34, lineHeight: 40, color: colors.ink, marginTop: space.sm }} accessibilityRole="header">{w.name}</T>
      <T v="label" style={{ ...lining }}>{paused ? 'Pe pauză · ' : ''}{mmss(elapsedMs(w, new Date(now)))} · {doneSets}/{totalSets} serii</T>

      {restLeft > 0 ? (
        <View style={s.rest}>
          <Timer size={18} color={colors.ink} strokeWidth={1.5} />
          <T style={{ flex: 1, fontFamily: fonts.sansMedium, fontSize: 18, color: colors.ink, ...lining }}>Odihnă {mmss(restLeft)}</T>
          <Pressable onPress={() => patchWorkout(store, w, { restUntil: new Date(Date.parse(w.restUntil!) + 30000).toISOString() })} accessibilityRole="button" style={s.restBtn}><T v="label" style={{ color: colors.ink }}>+30s</T></Pressable>
          <Pressable onPress={() => patchWorkout(store, w, { restUntil: null })} accessibilityRole="button" style={s.restBtn}><T v="label" style={{ color: colors.ink }}>Sari</T></Pressable>
        </View>
      ) : !paused ? (
        <Pressable onPress={() => patchWorkout(store, w, { restUntil: new Date(Date.now() + defaultRest * 1000).toISOString() })} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center' }]}>
          <Timer size={15} color={colors.muted} strokeWidth={1.5} /><T v="label">Pornește odihna ({defaultRest}s)</T>
        </Pressable>
      ) : null}

      {w.exercises.map((e, i) => {
        const last = lastResult(d, e.key, w.id);
        return (
          <View key={e.id} style={[s.ex, e.skipped && { opacity: 0.45 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <T style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.ink }}>{e.name}</T>
                <T v="label" style={{ fontSize: 12, ...lining }}>{e.skipped ? 'omis' : last ? `Ultima dată (${longDate(last.date).replace(/ \d{4}$/, '')}): ${last.sets.map((x) => `${x.weight ? `${String(x.weight).replace('.', ',')}kg` : ''}${x.weight && x.reps ? '×' : ''}${x.reps ?? ''}`).join(', ')}` : 'Prima dată'}</T>
              </View>
              <Pressable onPress={() => setMenu(e)} accessibilityRole="button" accessibilityLabel={`Opțiuni ${e.name}`} style={s.menuBtn}><T v="body">···</T></Pressable>
            </View>
            {!e.skipped ? e.sets.map((st, si) => (
              <View key={st.id} style={[s.set, st.done && { backgroundColor: '#EEF1EA' }]}>
                <T v="label" style={{ width: 18, ...lining }}>{si + 1}</T>
                <QuickNumber value={st.weight} step={2.5} label={`Greutate seria ${si + 1}`} suffix="kg" width={42}
                  onChange={(v) => upd((xs) => xs.map((x) => (x.id !== e.id ? x : { ...x, sets: x.sets.map((y) => (y.id === st.id ? { ...y, weight: v } : y)) })))} />
                <QuickNumber value={st.reps} step={1} label={`Repetări seria ${si + 1}`} width={30}
                  onChange={(v) => upd((xs) => xs.map((x) => (x.id !== e.id ? x : { ...x, sets: x.sets.map((y) => (y.id === st.id ? { ...y, reps: v == null ? null : Math.round(v) } : y)) })))} />
                <View style={{ flex: 1 }} />
                <Pressable onPress={() => toggleSet(store, store.get('workouts', w.id)!, e.id, st.id, new Date(), d.settings?.autoRest ? (e.restSec ?? defaultRest) : null)}
                  accessibilityRole="checkbox" accessibilityState={{ checked: st.done }} accessibilityLabel={`Seria ${si + 1} gata`} style={[s.setCheck, st.done && { backgroundColor: SAGE, borderColor: SAGE }]}>
                  <Check size={20} color={st.done ? colors.onPrimary : colors.faint} strokeWidth={2.2} />
                </Pressable>
              </View>
            )) : null}
            {!e.skipped ? (
              <Pressable onPress={() => upd((xs) => xs.map((x) => (x.id !== e.id ? x : { ...x, sets: [...x.sets, { id: newId(), reps: x.sets.at(-1)?.reps ?? null, weight: x.sets.at(-1)?.weight ?? null, done: false }] })))} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center' }]}>
                <Plus size={14} color={colors.muted} strokeWidth={1.5} /><T v="label">Încă o serie</T>
              </Pressable>
            ) : null}
          </View>
        );
      })}
      <Pressable onPress={() => setAdding('add')} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: space.md }]}>
        <Plus size={16} color={colors.ink} strokeWidth={1.5} /><T v="body">Adaugă un exercițiu</T>
      </Pressable>

      <View style={{ marginTop: space.xxl, gap: space.sm }}>
        <Button label="Finish workout" onPress={() => setConfirm('finish')} />
        <Pressable onPress={() => setConfirm('discard')} accessibilityRole="button" style={[s.link, { alignItems: 'center' }]}><T v="label">Renunță la antrenament</T></Pressable>
      </View>

      {menu ? (
        <BottomSheet title={menu.name} onClose={() => setMenu(null)}>
          {(() => { const i = w.exercises.findIndex((x) => x.id === menu.id); return (
            <View style={{ gap: 2 }}>
              <Row label={menu.skipped ? 'Nu mai omite' : 'Omite exercițiul'} onPress={() => { void upd((xs) => xs.map((x) => (x.id === menu.id ? { ...x, skipped: !x.skipped } : x))); setMenu(null); }} />
              <Row label="Înlocuiește cu alt exercițiu" onPress={() => { setAdding({ replace: menu.id }); setMenu(null); }} />
              <Row label="Mută mai sus" icon={<ArrowUp size={16} color={colors.muted} strokeWidth={1.5} />} disabled={i <= 0} onPress={() => { void move(i, -1); setMenu(null); }} />
              <Row label="Mută mai jos" icon={<ArrowDown size={16} color={colors.muted} strokeWidth={1.5} />} disabled={i >= w.exercises.length - 1} onPress={() => { void move(i, 1); setMenu(null); }} />
              <Row label="Scoate din sesiunea de azi" onPress={() => { void upd((xs) => xs.filter((x) => x.id !== menu.id)); setMenu(null); }} />
            </View>
          ); })()}
          <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Schimbările sunt doar pentru acest antrenament; rutina rămâne la fel.</T>
        </BottomSheet>
      ) : null}
      {adding ? <AddExercise d={d} title={adding === 'add' ? 'Adaugă un exercițiu' : 'Înlocuiește cu'} onClose={() => setAdding(null)}
        onPick={(name) => {
          const fresh = prefill(d, { id: newId(), name, sets: 3, reps: null, weight: null });
          void upd((xs) => (adding === 'add' ? [...xs, fresh] : xs.map((x) => (x.id === adding.replace ? { ...fresh, restSec: x.restSec } : x))));
          setAdding(null);
        }} /> : null}
      {confirm === 'finish' ? (
        <BottomSheet title="Finish workout?" onClose={() => setConfirm(null)} footer={<Button label="Finish workout" onPress={async () => {
          const cur = store.get('workouts', w.id)!;
          await finishWorkout(store, cur);
          const done = store.get('workouts', w.id)!;
          setSummary({ w: done, s: summarize({ ...d, workouts: d.workouts.map((x) => (x.id === done.id ? done : x)) }, done) });
          setConfirm(null);
        }} />}>
          <T v="label">{doneSets} din {totalSets} serii bifate. Se salvează exact ce ai făcut; rutina rămâne neschimbată.</T>
        </BottomSheet>
      ) : null}
      {confirm === 'discard' ? (
        <BottomSheet title="Renunți la antrenament?" onClose={() => setConfirm(null)} footer={<View style={{ gap: space.sm }}>
          <Button label="Da, renunț" variant="danger" onPress={async () => { await discardWorkout(store, w); router.replace({ pathname: '/wellness', params: { tab: 'move' } }); }} />
          <Button label="Continui" variant="ghost" onPress={() => setConfirm(null)} />
        </View>}>
          <T v="label">Sesiunea de azi nu se salvează în istoric.</T>
        </BottomSheet>
      ) : null}
    </Screen>
  );
}

function Row({ label, onPress, icon, disabled }: { label: string; onPress: () => void; icon?: React.ReactNode; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={[kitStyles.row, disabled && { opacity: 0.35 }]}>
      {icon}<T v="body">{label}</T>
    </Pressable>
  );
}

function AddExercise({ d, title, onClose, onPick }: { d: ReturnType<typeof useMovementData>; title: string; onClose: () => void; onPick: (name: string) => void }) {
  const [q, setQ] = useState('');
  const known = exerciseKeys(d).filter((k) => !q.trim() || k.key.includes(exerciseKey(q))).slice(0, 12);
  return (
    <BottomSheet title={title} onClose={onClose} footer={<Button label="Adaugă" disabled={!q.trim()} onPress={() => onPick(q.trim())} />}>
      <Field label="Exercițiu"><Input value={q} onChangeText={setQ} placeholder="ex. Bulgarian Split Squat" autoFocus /></Field>
      {known.length ? <T v="meta" style={{ marginTop: space.lg }}>Din antrenamentele tale</T> : null}
      {known.map((k) => <Pressable key={k.key} onPress={() => onPick(k.name)} accessibilityRole="button" style={kitStyles.row}><T v="body">{k.name}</T></Pressable>)}
    </BottomSheet>
  );
}

function Summary({ data }: { data: { w: Workout; s: WorkoutSummary } }) {
  const store = useStore();
  const [note, setNote] = useState('');
  const { w, s: sm } = data;
  return (
    <Screen>
      <T v="meta" style={{ color: SAGE, marginTop: space.xl }}>Workout Summary</T>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 34, lineHeight: 42, color: colors.ink, marginTop: space.sm }}>You showed up for yourself today.</T>
      <T style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.ink, marginTop: space.lg }}>{w.name}</T>
      <View style={s.grid}>
        <Cell v={sm.minutes ? `${sm.minutes} min` : '<1 min'} l="Durata" />
        <Cell v={String(sm.exercises)} l="Exerciții" />
        <Cell v={String(sm.sets)} l="Serii" />
      </View>
      {sm.prs.length ? (
        <View style={{ marginTop: space.lg }}>
          <T v="meta">Recorduri personale</T>
          {sm.prs.map((p) => <T key={p.key} v="body" style={{ marginTop: 4, ...lining }}>{p.name} · {p.weight ? `${String(p.weight).replace('.', ',')} kg` : ''}{p.weight && p.reps ? ' × ' : ''}{p.reps ? `${p.reps}` : ''}</T>)}
        </View>
      ) : null}
      <Field label="O observație (opțional)"><Input value={note} onChangeText={setNote} multiline placeholder="Cum te-ai simțit?" /></Field>
      <View style={{ marginTop: space.lg }}>
        <Button label="Gata" onPress={async () => { if (note.trim()) await setWorkoutNotes(store, store.get('workouts', w.id)!, note); router.replace({ pathname: '/wellness', params: { tab: 'move' } }); }} />
      </View>
    </Screen>
  );
}

function Cell({ v, l }: { v: string; l: string }) {
  return <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, fontSize: 30, color: colors.ink, ...lining }}>{v}</T><T v="meta" style={{ fontSize: 10 }}>{l}</T></View>;
}

const s = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: 40 },
  rest: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: '#EEF1EA' },
  restBtn: { minHeight: 40, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  ex: { marginTop: space.xl, paddingTop: space.md, borderTopWidth: hairline, borderTopColor: colors.divider },
  menuBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  set: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, paddingVertical: 4, paddingHorizontal: 4, borderRadius: radius.sm },
  setCheck: { width: 52, height: 48, borderRadius: radius.sm, borderWidth: 1.2, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 40, justifyContent: 'center' },
  grid: { flexDirection: 'row', marginTop: space.lg, paddingVertical: space.md, borderTopWidth: hairline, borderBottomWidth: hairline, borderColor: colors.divider },
});
