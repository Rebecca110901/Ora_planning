/**
 * Workout Mode — ecran simplu pentru sală: exercițiul curent, seriile, pauza, ce urmează.
 * Fiecare atingere se salvează imediat; dacă închizi aplicația, continui de unde ai rămas.
 */
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { activeWorkout, discardWorkout, elapsedMs, finishWorkout, isComplete, logFor, pauseWorkout, resumeWorkout, setCounts, suggestedMinutes, summarize, updateExercises, type WorkoutSummary } from '@/domain/movement';
import { entryFor, isCardio, planText } from '@/domain/movementLibrary';
import type { Workout } from '@/domain/types';
import { Button, Screen, StatusNote, T } from '@/ui/components';
import { BackButton, BottomSheet, Chip, Chips, Field, Input, kitStyles, ProgressBar } from '@/ui/kit';
import { Art, ExercisePicker, LastInfo, LinkBtn, mmss, mStyles, NumInput, num, RestTimer, SetRows, setText, useMovement, useSecond, type Movement } from '@/ui/movementKit';
import { ExerciseSheet, openGuide } from '@/ui/movementToday';
import { colors, fonts, hairline, lining, radius, space } from '@/ui/theme';
import { SAGE } from '@/ui/wellnessUi';

export default function WorkoutMode() {
  const store = useStore();
  const m = useMovement();
  const w = activeWorkout(m.d);
  const [summary, setSummary] = useState<{ w: Workout; s: WorkoutSummary } | null>(null);
  // rămâi pe exercițiul curent până treci tu mai departe (nu sare singur după ultima serie)
  const [cur, setCur] = useState<string | null>(() => (w?.exercises.find((x) => !x.skipped && x.sets.some((y) => !y.done)) ?? w?.exercises[0])?.id ?? null);
  const [sheet, setSheet] = useState<null | 'list' | 'finish' | 'discard' | 'add' | 'edit'>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const now = useSecond(!!w && w.status === 'active');
  if (summary) return <Summary m={m} data={summary} />;
  if (!w) {
    return (
      <Screen>
        <BackButton fallback="/movement" />
        <T style={{ fontFamily: fonts.serifItalic, fontSize: 24, lineHeight: 30, color: colors.muted, marginTop: space.xl }}>Niciun antrenament în desfășurare.</T>
        <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Button label="Înapoi la Movement" variant="ghost" onPress={() => router.replace('/movement')} /></View>
      </Screen>
    );
  }
  const session = w.plannedSessionId ? (m.d.sessions.find((x) => x.id === w.plannedSessionId) ?? null) : null;
  const xs = w.exercises;
  const open = (i: number) => !xs[i].skipped && xs[i].sets.some((x) => !x.done);
  const auto = xs.findIndex((_, i) => open(i));
  const found = xs.findIndex((x) => x.id === cur);
  const idx = found >= 0 ? found : Math.max(0, auto);
  const e = xs[idx];
  const next = xs.slice(idx + 1).find((x) => !x.skipped);
  const def = e?.exerciseId ? m.byId.get(e.exerciseId) : undefined;
  const paused = w.status === 'paused';
  const n = setCounts(w);
  const loc = w.locationId ?? null;
  const live = async () => store.get('workouts', w.id)!;
  const step = (d: -1 | 1) => { const t = xs[idx + d]; if (t) setCur(t.id); };
  const doneHere = !!e && e.sets.every((x) => x.done);
  return (
    <Screen bottomInset={64}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <BackButton fallback="/movement" />
        <T v="label" style={{ flex: 1, textAlign: 'center', ...lining }} numberOfLines={1}>{w.name}</T>
        <Pressable onPress={() => (paused ? resumeWorkout(store, w) : pauseWorkout(store, w))} accessibilityRole="button" accessibilityLabel={paused ? 'Reia antrenamentul' : 'Pune pe pauză'} style={kitStyles.iconBtn}>{paused ? <Play size={20} color={colors.ink} strokeWidth={1.6} /> : <Pause size={20} color={colors.ink} strokeWidth={1.6} />}</Pressable>
      </View>
      <ProgressBar value={n.total ? n.done / n.total : 0} color={SAGE} height={4} label="Progresul sesiunii" />
      <View style={{ flexDirection: 'row', marginTop: 6 }}><T v="label" style={{ flex: 1, ...lining }}>{paused ? 'Pe pauză, ' : ''}{mmss(elapsedMs(w, new Date(now)))}</T><T v="label" style={lining}>{n.done} din {n.total} serii</T></View>

      {e ? (
        <>
          <Pressable onPress={() => openGuide(e, loc)} disabled={!def} accessibilityRole="button" accessibilityHint="Deschide ghidul de execuție" style={{ marginTop: space.lg }}>{def ? <Art ill={def.illustration} name={e.name} /> : null}</Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: space.md }}>
            <View style={{ flex: 1 }}>
              <T style={{ fontFamily: fonts.serif, fontSize: 30, lineHeight: 35, color: colors.ink }} accessibilityRole="header">{e.name}</T>
              <T v="body" style={lining}>{e.plan ? planText(e.plan) : `${e.sets.length} serii`}{e.skipped ? ' · omis' : ''}</T>
            </View>
            <Pressable onPress={() => setSheet('edit')} accessibilityRole="button" accessibilityLabel={`Opțiuni pentru ${e.name}`} style={kitStyles.iconBtn}><T v="heading" style={{ fontFamily: fonts.sans, fontSize: 20 }}>···</T></Pressable>
          </View>
          <LastInfo m={m} e={e} locationId={loc} exceptId={w.id} />
          {!e.skipped ? <SetRows key={e.id} m={m} e={e} index={idx} ensure={live} onMsg={setMsg} /> : null}
          {!isCardio(e.loadMode) ? <RestTimer w={w} seconds={e.restSec ?? m.d.settings?.defaultRestSec ?? 90} /> : null}

          <View style={s.nav}>
            <Pressable onPress={() => step(-1)} disabled={idx === 0} accessibilityRole="button" accessibilityLabel="Exercițiul anterior" style={[kitStyles.iconBtn, idx === 0 && { opacity: 0.25 }]}><ChevronLeft size={24} color={colors.ink} strokeWidth={1.5} /></Pressable>
            <Pressable onPress={() => setSheet('list')} accessibilityRole="button" accessibilityHint="Toate exercițiile" style={{ flex: 1, minHeight: 52, justifyContent: 'center' }}>
              <T v="label" style={{ textAlign: 'center', fontSize: 13, ...lining }}>{idx + 1} din {xs.length}{next ? ', urmează' : ', ultimul'}</T>
              {next ? <T v="body" style={{ textAlign: 'center' }} numberOfLines={1}>{next.name}</T> : null}
            </Pressable>
            <Pressable onPress={() => step(1)} disabled={idx >= xs.length - 1} accessibilityRole="button" accessibilityLabel="Exercițiul următor" style={[s.next, doneHere && { backgroundColor: SAGE }, idx >= xs.length - 1 && { opacity: 0.25 }]}><ChevronRight size={24} color={doneHere ? colors.onPrimary : colors.ink} strokeWidth={1.5} /></Pressable>
          </View>
        </>
      ) : <T style={{ fontFamily: fonts.serifItalic, fontSize: 22, color: colors.muted, marginTop: space.xl }}>Adaugă primul exercițiu.</T>}
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      <LinkBtn label="Adaugă un exercițiu" onPress={() => setSheet('add')} />
      <View style={{ marginTop: space.md }}><Button label="Finish Workout" onPress={() => setSheet('finish')} /></View>
      <View style={{ alignItems: 'center' }}><LinkBtn label="Renunță la antrenament" onPress={() => setSheet('discard')} /></View>

      {sheet === 'edit' && e ? <ExerciseSheet m={m} session={session} w={w} e={e} index={idx} loc={loc} ensure={live} onMsg={setMsg} onClose={() => setSheet(null)} /> : null}
      {sheet === 'list' ? (
        <BottomSheet title="Exercițiile de azi" onClose={() => setSheet(null)}>
          {xs.map((x) => <Pressable key={x.id} onPress={() => { setCur(x.id); setSheet(null); }} accessibilityRole="button" style={[kitStyles.row, { paddingVertical: space.sm }, x.skipped && { opacity: 0.5 }]}>
            <Art ill={x.exerciseId ? m.byId.get(x.exerciseId)?.illustration : null} name={x.name} frame={0} width={52} />
            <T v="body" style={[{ flex: 1 }, x.id === e?.id && { fontFamily: fonts.sansSemi }]}>{x.name}</T>
            <T v="label" style={lining}>{x.skipped ? 'omis' : `${x.sets.filter((y) => y.done).length}/${x.sets.length}`}</T>
          </Pressable>)}
        </BottomSheet>
      ) : null}
      {sheet === 'add' ? <ExercisePicker m={m} title="Adaugă un exercițiu" onClose={() => setSheet(null)} onPick={async (x) => { const fresh = logFor(m.d, m.ctx, entryFor(x), loc); await updateExercises(store, store.get('workouts', w.id)!, (ys) => { const at = ys.findIndex((y) => y.section === 'cooldown'); return at < 0 ? [...ys, fresh] : [...ys.slice(0, at), fresh, ...ys.slice(at)]; }); setCur(fresh.id); setSheet(null); }} /> : null}
      {sheet === 'finish' ? <FinishSheet w={w} planned={!!session} onClose={() => setSheet(null)} onDone={(done) => { setSummary({ w: done, s: summarize(m.d, done) }); }} /> : null}
      {sheet === 'discard' ? (
        <BottomSheet title="Renunți la antrenament?" onClose={() => setSheet(null)} footer={<View style={{ gap: space.sm }}><Button label="Da, renunț" variant="danger" onPress={async () => { await discardWorkout(store, w); router.replace('/movement'); }} /><Button label="Continui" variant="ghost" onPress={() => setSheet(null)} /></View>}>
          <T v="label">{n.done ? `Cele ${n.done} serii bifate nu se salvează. Poți să-l închei ca parțial dacă vrei să le păstrezi.` : 'Sesiunea rămâne în plan.'}</T>
        </BottomSheet>
      ) : null}
    </Screen>
  );
}

const HARD = ['Foarte ușor', 'Ușor', 'Potrivit', 'Greu', 'Foarte greu'];
function FinishSheet({ w, planned, onClose, onDone }: { w: Workout; planned: boolean; onClose: () => void; onDone: (w: Workout) => void }) {
  const store = useStore();
  const [min, setMin] = useState<number | null>(() => suggestedMinutes(w));
  const [hard, setHard] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const n = setCounts(w);
  const full = isComplete(w);
  const save = async (partial: boolean) => {
    try { await finishWorkout(store, store.get('workouts', w.id)!, new Date(), note.trim() || null, { minutes: min, partial, difficulty: hard }); onDone(store.get('workouts', w.id)!); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <BottomSheet title="Închei aici?" onClose={onClose} footer={(
      <View style={{ gap: space.sm }}>
        {err ? <T v="label" style={{ color: colors.warning }}>{err}</T> : null}
        {!n.done ? <T v="label">Nicio serie bifată încă.</T> : null}
        {n.done && planned && !full ? <Button label="Salvează ca parțială" onPress={() => save(true)} /> : null}
        {n.done ? <Button label={planned && !full ? 'E completă pentru azi' : 'Salvează antrenamentul'} variant={planned && !full ? 'ghost' : 'primary'} onPress={() => save(false)} /> : null}
        <Button label="Continui" variant="ghost" onPress={onClose} />
      </View>
    )}>
      <T v="body" style={lining}>{n.done} din {n.total} serii bifate.</T>
      <Field label="Durata"><View style={{ alignSelf: 'flex-start' }}><NumInput value={min} onChange={setMin} label="Durata în minute" unit="minute" /></View></Field>
      <Field label="Cum a fost (opțional)"><Chips>{HARD.map((h, i) => <Chip key={h} small label={h} selected={hard === i + 1} onPress={() => setHard(hard === i + 1 ? null : i + 1)} />)}</Chips></Field>
      <Field label="O notă (opțional)"><Input value={note} onChangeText={setNote} multiline placeholder="Cum te-ai simțit?" /></Field>
    </BottomSheet>
  );
}

function Summary({ m, data: { w, s: sm } }: { m: Movement; data: { w: Workout; s: WorkoutSummary } }) {
  const done = w.exercises.filter((e) => !e.skipped && e.sets.some((x) => x.done));
  return (
    <Screen>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 36, lineHeight: 42, color: colors.ink, marginTop: space.xl }}>You showed up for yourself today.</T>
      <T v="body" style={{ marginTop: space.md }}>{w.name}{w.partial ? ', sesiune parțială' : ''}{m.locName(w.locationId) ? ` · ${m.locName(w.locationId)}` : ''}</T>
      <View style={s.grid}>{[[w.minutes ? `${w.minutes}` : '–', 'minute'], [String(sm.exercises), 'exerciții'], [String(sm.sets), 'serii']].map(([v, l]) => <View key={l} style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, fontSize: 32, lineHeight: 38, color: colors.ink, ...lining }}>{v}</T><T v="label">{l}</T></View>)}</View>
      {done.map((e) => <View key={e.id} style={[kitStyles.row, { paddingVertical: space.sm, alignItems: 'flex-start' }]}><T v="body" style={{ flex: 1 }}>{e.name}</T><T v="label" style={{ flex: 1, textAlign: 'right', color: colors.ink, ...lining }}>{e.sets.filter((x) => x.done).map((x) => setText(x, e.loadMode)).join(', ')}</T></View>)}
      {sm.prs.length ? <><T style={mStyles.h}>Mai mult decât data trecută</T>{sm.prs.map((p) => <T key={p.key} v="body" style={lining}>{p.name}: {[p.weight ? `${num(p.weight)} kg` : '', p.reps ?? ''].filter(Boolean).join(' × ')}</T>)}</> : null}
      <View style={{ marginTop: space.xl }}><Button label="Gata" onPress={() => router.replace('/movement')} /></View>
    </Screen>
  );
}

const s = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.lg, paddingVertical: space.sm, borderTopWidth: hairline, borderBottomWidth: hairline, borderColor: colors.divider },
  next: { width: 48, height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: hairline, borderColor: colors.divider },
  grid: { flexDirection: 'row', marginTop: space.lg, marginBottom: space.md, paddingVertical: space.md, borderTopWidth: hairline, borderBottomWidth: hairline, borderColor: colors.divider },
});
