/**
 * Movement · Today — sesiunea zilei, gata de folosit în sală: încălzire, forță cu serii de bifat, revenire.
 * Prima serie bifată pornește sesiunea; nimic nu se bifează singur.
 */
import { router, type Href } from 'expo-router';
import { MapPin, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useStore } from '@/data/StoreProvider';
import { activeProgram, activeWorkout, addToWorkout, cleanSet, doneWorkouts, logFor, nextSession, plannedOn, removeFromWorkout, reopenWorkout, replaceInWorkout, restoreWorkout, sessionLog, sessionsOn, sessionState, setCounts, setMachine, setWorkoutLocation, startSession, toggleSet, TYPE_LABEL, updateExercises, type PlannedItem } from '@/domain/movement';
import { challengeProgress } from '@/domain/movementChallenges';
import { entryFor, hasWeight, isCardio, LOAD_LABEL, planText, profilesFor } from '@/domain/movementLibrary';
import { addedDays, editSession, hasSeries, moveSession, programWeekOn, restoreSession, setSessionSkipped, setShortVersion } from '@/domain/movementProgram';
import type { ExerciseLog, ExerciseTemplate, ID, MovementType, PlannedSession, SetLog, Workout } from '@/domain/types';
import { startArgs } from '@/domain/workoutLibrary';
import { Button, T } from './components';
import { startOfWeek, weekdayName } from './format';
import { BottomSheet, Chip, Chips, Input, kitStyles, ProgressBar } from './kit';
import { mainLabel, ScopeSheet, SECTIONS, WorkoutForm } from './movementEditor';
import { Art, Dots, estText, ExercisePicker, LastInfo, LinkBtn, LocationSheet, MenuRow, mStyles, SetCircle, SetPill, SetRows, shortDate, useAct, useSetOps, type Movement } from './movementKit';
import { GoalsSheet, LogSheet, openSession, SessionRow } from './movementSession';
import { MoveGoals, PlannedRows } from './movementUi';
import { useTaskSheet } from './TaskSheet';
import { colors, fonts, hairline, lining, space } from './theme';
import { SAGE } from './wellnessUi';

export function TodayTab({ m, onTab }: { m: Movement; onTab: (t: 'plan' | 'challenges') => void }) {
  const store = useStore();
  const act = useAct();
  const { notify } = useTaskSheet();
  const { d, today } = m;
  const program = activeProgram(d);
  const sessions = sessionsOn(d, today).filter((s) => sessionState(d, s) !== 'skipped');
  const [pick, setPick] = useState<ID | null>(null);
  const [sheet, setSheet] = useState<null | 'quick' | 'goals'>(null);
  const [log, setLog] = useState<MovementType | null>(null);
  const active = activeWorkout(d);
  const s = sessions.find((x) => x.id === pick) ?? sessions.find((x) => x.id === active?.plannedSessionId) ?? sessions.find((x) => sessionState(d, x) !== 'done') ?? sessions[0] ?? null;
  const week = programWeekOn(program, today);
  const next = nextSession(d, today);
  const missed = d.sessions.filter((x) => x.date < today && addedDays(x.date, today) <= 7 && (x.required || !x.programId) && (!x.programId || x.programId === program?.id) && sessionState(d, x) === 'planned').sort((a, b) => b.date.localeCompare(a.date))[0];
  const go = () => router.push('/movement/workout');
  const startPlanned = (p: PlannedItem) => void act(async () => { await startSession(store, d, m.ctx, { ...startArgs(p.routine, m.byId), date: today, locationId: m.mset?.defaultLocationId ?? null }); go(); });
  const ch = m.challenges.filter((c) => c.status === 'active').map((c) => ({ c, p: challengeProgress(c, d.workouts, m.mset, today) })).find((x) => x.p.state === 'active');
  const weekly = plannedOn(d, today).length > 0;
  const extra = doneWorkouts(d, today).filter((w) => w.id !== (s ? sessionLog(d, s)?.id : undefined));
  return (
    <View>
      <MoveGoals d={d} sel={today} weekStart={startOfWeek(today, m.weekStartsOn)} onPress={() => setSheet('goals')} />
      <T v="label" style={{ marginTop: space.lg }}>{weekdayName(today)}, {shortDate(today)}{week ? ` · săptămâna ${week} din ${program!.durationWeeks}` : ''}</T>

      {active && active.plannedSessionId !== s?.id ? (
        <Pressable onPress={go} accessibilityRole="button" style={kitStyles.box}>
          <T v="label">{active.status === 'paused' ? 'Pe pauză' : 'În desfășurare'}</T>
          <T style={{ fontFamily: fonts.serif, fontSize: 22, lineHeight: 27, color: colors.ink }}>{active.name}</T>
          <T v="label" style={{ color: colors.ink }}>Continuă de unde ai rămas ›</T>
        </Pressable>
      ) : null}

      {sessions.length > 1 ? <View style={{ marginTop: space.sm }}><Chips>{sessions.map((x) => <Chip key={x.id} small label={`${x.title}${sessionState(d, x) === 'done' ? ' ✓' : ''}`} selected={x.id === s?.id} onPress={() => setPick(x.id)} />)}</Chips></View> : null}

      {s ? <SessionToday key={s.id} m={m} s={s} onQuick={() => setSheet('quick')} go={go} /> : (
        <View style={{ marginTop: 2 }}>
          {!weekly ? <T style={{ fontFamily: fonts.serif, fontSize: 30, lineHeight: 36, color: colors.ink }}>Rest day</T> : null}
          {next ? <T v="body" style={{ color: colors.muted }}>Urmează {next.title}, {weekdayName(next.date).toLowerCase()}, {shortDate(next.date)}{next.time ? `, la ${next.time}` : ''}.</T> : !program ? <T v="body" style={{ color: colors.muted }}>Nimic în plan. Alege un antrenament când ai chef.</T> : null}
          <View style={{ flexDirection: 'row', gap: space.xl, flexWrap: 'wrap' }}>
            <LinkBtn strong label="Quick Workout" onPress={() => setSheet('quick')} />
            <LinkBtn strong label="My Workouts" onPress={() => router.push('/movement/workouts' as Href)} />
            {!program ? <LinkBtn label="Deschide Plan" onPress={() => onTab('plan')} /> : null}
          </View>
        </View>
      )}

      <PlannedRows d={d} date={today} today={today} onStart={startPlanned} onMsg={notify} />

      {missed ? (
        <View style={kitStyles.box}>
          <T v="label" style={{ color: colors.ink, lineHeight: 20 }}>{missed.title}, de {weekdayName(missed.date).toLowerCase()}, e încă în plan. Alegi tu ce faci cu ea.</T>
          <View style={{ flexDirection: 'row', gap: space.xl, flexWrap: 'wrap' }}>
            <LinkBtn strong label="Mută pe azi" onPress={() => void act(() => moveSession(store, missed, today, missed.time, today), 'Mutată pe azi.')} />
            <LinkBtn label="Altă zi" onPress={() => onTab('plan')} />
            <LinkBtn label="Anulează" onPress={() => void act(() => setSessionSkipped(store, missed, true, today), 'Anulată. Mergi mai departe cu următoarea.')} />
          </View>
        </View>
      ) : null}

      <T style={mStyles.h}>{extra.length ? 'Mișcarea de azi' : 'Altă mișcare'}</T>
      {extra.map((w) => <SessionRow key={w.id} m={m} w={w} />)}
      <View style={{ marginTop: space.sm }}><Chips>{(['walking', 'cardio', 'stretching', 'mobility', 'cycling', 'pilates'] as MovementType[]).map((t) => <Chip key={t} small label={`+ ${TYPE_LABEL[t]}`} selected={false} onPress={() => setLog(t)} />)}<Chip small label="+ Altceva" selected={false} onPress={() => setLog('other')} /></Chips></View>

      {ch ? (
        <Pressable onPress={() => onTab('challenges')} accessibilityRole="button" style={{ marginTop: space.xl, paddingTop: space.md, borderTopWidth: hairline, borderTopColor: colors.divider }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}><T v="itemTitle" style={{ flex: 1 }}>{ch.c.title}</T><T v="label" style={lining}>{ch.p.value}/{ch.p.target} {ch.p.unit}</T></View>
          <View style={{ marginTop: 6 }}><ProgressBar value={ch.p.fraction} color={SAGE} height={3} label={ch.c.title} /></View>
          <T v="label" style={{ fontSize: 13, marginTop: 4, ...lining }}>{ch.p.today ?? ch.p.need}</T>
        </Pressable>
      ) : null}

      {log ? <LogSheet m={m} date={today} type={log} onClose={() => setLog(null)} /> : null}
      {sheet === 'goals' ? <GoalsSheet m={m} onClose={() => setSheet(null)} /> : null}
      {sheet === 'quick' ? <QuickSheet m={m} session={s} onClose={() => setSheet(null)} onStarted={() => { setSheet(null); go(); }} /> : null}
    </View>
  );
}

/* ---------- Sesiunea zilei ---------- */

function SessionToday({ m, s, onQuick, go }: { m: Movement; s: PlannedSession; onQuick: () => void; go: () => void }) {
  const store = useStore();
  const act = useAct();
  const { d, today } = m;
  const log = sessionLog(d, s);
  const state = sessionState(d, s);
  const live = log && log.status !== 'done' ? log : null;
  const loc = log?.locationId ?? s.locationId ?? m.mset?.defaultLocationId ?? null;
  const [sheet, setSheet] = useState<null | 'loc' | 'menu' | 'add'>(null);
  const [open, setOpen] = useState<number | null>(null);
  const preview = useMemo(() => s.entries.map((e) => logFor(d, m.ctx, e, loc)), [s, d, m, loc]);
  const rows: ExerciseLog[] = log && (log.exercises.length || live) ? log.exercises : preview;
  const closed = !!log && !live;
  const ensure = async () => { const w = await startSession(store, d, m.ctx, { session: s, date: today, locationId: loc }); return store.get('workouts', w.id)!; };
  const tap = (i: number, j: number) => void act(async () => { const w = await ensure(); const e = w.exercises[i]; await toggleSet(store, w, e.id, e.sets[j].id, new Date(), d.settings?.autoRest && !isCardio(e.loadMode) ? (e.restSec ?? d.settings.defaultRestSec) : null); });
  const pickLoc = (id: ID) => void act(async () => { if (live) await setWorkoutLocation(store, d, m.ctx, live, id); await editSession(store, s, { locationId: id }, 'this', today); });
  const count = log ? setCounts(log) : null;
  const short = d.programs.find((p) => p.id === s.programId)?.short;
  const canShort = state === 'planned' && !!short && short.countsAs === s.sourceId;
  return (
    <View style={{ marginTop: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <T style={{ flex: 1, fontFamily: fonts.serif, fontSize: 30, lineHeight: 36, color: colors.ink }} accessibilityRole="header">{s.title}</T>
        {!closed ? <Dots label={`Opțiuni pentru ${s.title}`} onPress={() => setSheet('menu')} /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
        <T v="label" style={lining}>{[s.time, estText(s.estimatedMinutes), s.required || !s.programId ? '' : 'opțional'].filter(Boolean).join(' · ')}{'  '}</T>
        <Pressable onPress={() => setSheet('loc')} disabled={closed} accessibilityRole="button" accessibilityHint="Schimbă locația" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34 }}>
          <MapPin size={14} color={colors.muted} strokeWidth={1.5} /><T v="label" style={{ color: colors.ink }}>{m.locName(loc) ?? 'Alege locația'}</T>
        </Pressable>
      </View>
      {s.targetRir ? <T v="label" style={{ fontSize: 13, lineHeight: 18 }}>Lasă {s.targetRir.min}–{s.targetRir.max} repetări în rezervă la fiecare serie.</T> : null}
      {s.notes ? <T v="label" style={{ fontSize: 13, lineHeight: 18 }}>{s.notes}</T> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xl, marginTop: space.md, flexWrap: 'wrap' }}>
        {state === 'done' ? <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serifItalic, fontSize: 21, lineHeight: 27, color: colors.ink }}>{log?.fromTask ? 'Bifată din agendă.' : `Finalizată${log?.minutes ? ` în ${log.minutes} min` : ''}. Bravo.`}</T>{log ? <LinkBtn strong label="Vezi rezumatul" onPress={() => openSession(log.id)} /> : null}</View>
          : state === 'partial' ? <><Button label="Reia sesiunea" onPress={() => void act(async () => { await reopenWorkout(store, d, log!); go(); })} /><LinkBtn label="Rezumat" onPress={() => openSession(log!.id)} /></>
          : <Button label={live ? 'Continuă' : 'Start Workout'} onPress={() => void act(async () => { await ensure(); go(); })} />}
        {state === 'planned' ? <LinkBtn label="Quick Workout" onPress={onQuick} /> : null}
        {live && count?.total ? <T v="label" style={lining}>{count.done}/{count.total} serii</T> : null}
      </View>
      {canShort ? <LinkBtn strong label={s.fullVersion ? 'Revino la varianta întreagă' : `Prima vizită? Varianta scurtă, ${short!.minutes[0]}–${short!.minutes[1]} min`} onPress={() => void act(() => setShortVersion(store, s, !s.fullVersion, today), s.fullVersion ? 'Varianta întreagă.' : 'Varianta scurtă.')} /> : null}

      {/* după încheiere, detaliile stau în rezumat */}
      {(closed ? [] : SECTIONS).map((sec) => {
        const xs = rows.map((e, i) => ({ e, i })).filter((x) => (x.e.section ?? 'main') === sec.id);
        if (!xs.length) return null;
        return (
          <View key={sec.id}>
            <T style={[mStyles.h, { marginTop: space.xl }]} accessibilityRole="header">{sec.id === 'main' && s.kind === 'recovery' && !s.type ? 'Mișcare ușoară' : sec.id === 'main' ? mainLabel(m, rows) : sec.label}</T>
            {sec.id === 'main' && s.warmupSets && !closed ? <T v="label" style={{ fontSize: 13, lineHeight: 18 }}>{s.warmupSets}</T> : null}
            {xs.map(({ e, i }) => isCardio(e.loadMode)
              ? <CardioRow key={e.id} e={e} readOnly={closed} onTap={() => tap(i, 0)} onOpen={() => openGuide(e, loc)} onMore={() => setOpen(i)} />
              : <ExerciseCard key={e.id} m={m} e={e} loc={loc} exceptId={log?.id} isNew={!!e.exerciseId && e.exerciseId === s.newMachineId} readOnly={closed} onTap={(j) => tap(i, j)} onOpen={() => openGuide(e, loc)} onEdit={() => setOpen(i)} />)}
          </View>
        );
      })}
      {!closed ? <LinkBtn strong label="Adaugă un exercițiu" icon={<Plus size={16} color={colors.ink} strokeWidth={1.5} />} onPress={() => setSheet('add')} /> : null}
      {sheet === 'loc' ? <LocationSheet m={m} value={loc} onPick={pickLoc} onClose={() => setSheet(null)} /> : null}
      {sheet === 'add' ? <AddExercise m={m} session={s} w={live} onClose={() => setSheet(null)} /> : null}
      {sheet === 'menu' ? <WorkoutMenu m={m} session={s} w={live} onAdd={() => setSheet('add')} onClose={() => setSheet(null)} /> : null}
      {open !== null && rows[open] ? <ExerciseSheet m={m} session={s} w={live} e={rows[open]} loc={loc} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

export { MenuRow };
export const openGuide = (e: Pick<ExerciseLog, 'exerciseId'>, loc: ID | null) => { if (e.exerciseId) router.push({ pathname: '/movement/exercise/[id]', params: { id: e.exerciseId, ...(loc ? { loc } : {}) } }); };

/** Card compact: numele și ultima sesiune în stânga, ilustrația în dreapta, seriile dedesubt, restul în meniul „⋮”. */
function ExerciseCard({ m, e, loc, exceptId, isNew, readOnly, onTap, onOpen, onEdit }: { m: Movement; e: ExerciseLog; loc: ID | null; exceptId?: ID; isNew: boolean; readOnly: boolean; onTap: (j: number) => void; onOpen: () => void; onEdit: () => void }) {
  const def = e.exerciseId ? m.byId.get(e.exerciseId) : undefined;
  const machine = m.machineName(e.machineProfileId);
  const empty = hasWeight(e.loadMode) && !e.sets.some((x) => x.weight != null);
  return (
    <View style={[s.card, e.skipped && { opacity: 0.55 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Pressable onPress={def ? onOpen : onEdit} accessibilityRole="button" accessibilityHint={def ? 'Deschide ghidul de execuție' : undefined}>
            <T style={{ fontFamily: fonts.serif, fontSize: 21, lineHeight: 25, color: colors.ink }}>{e.name}</T>
            <T v="label" style={{ fontSize: 13, ...lining }}>{[def?.nameRo, isNew ? 'aparat nou' : ''].filter(Boolean).join(' · ')}</T>
            <T v="label" style={{ color: colors.ink, marginTop: 2, ...lining }}>{e.skipped ? 'Omis azi' : `${e.plan ? planText({ ...e.plan, sets: e.sets.length }) : `${e.sets.length} serii`}${e.optional ? ' · opțional' : ''}`}</T>
          </Pressable>
          {!e.skipped && !readOnly ? <LastInfo m={m} e={e} locationId={loc} exceptId={exceptId} /> : null}
        </View>
        {def ? <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Ghidul pentru ${e.name}`}><Art ill={def.illustration} name={e.name} frame={0} width={92} /></Pressable> : null}
        {!readOnly ? <Dots label={`Opțiuni pentru ${e.name}`} onPress={onEdit} /> : null}
      </View>
      {e.skipped ? null : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: space.sm }}>{e.sets.map((x, j) => <SetPill key={x.id} n={j + 1} st={x} mode={e.loadMode} label={`${e.name}, seria ${j + 1}`} onPress={readOnly ? undefined : () => onTap(j)} />)}</View>
          {(empty && !readOnly) || machine || (e.loadMode && e.loadMode !== 'machine_displayed_kg' && hasWeight(e.loadMode)) ? <Pressable onPress={onEdit} disabled={readOnly} accessibilityRole="button" hitSlop={6} style={{ marginTop: 5 }}><T v="label" style={{ fontSize: 12.5, ...lining }}>{[empty && !readOnly ? 'Alege greutatea' : '', e.loadMode && hasWeight(e.loadMode) ? LOAD_LABEL[e.loadMode] : '', machine].filter(Boolean).join(' · ')}</T></Pressable> : null}
          {e.note ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 16, lineHeight: 21, color: colors.ink, marginTop: 4 }}>{e.note}</T> : null}
        </>
      )}
    </View>
  );
}

function CardioRow({ e, readOnly, onTap, onOpen, onMore }: { e: ExerciseLog; readOnly: boolean; onTap: () => void; onOpen: () => void; onMore: () => void }) {
  const st = e.sets[0];
  return (
    <View style={[s.card, { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }, e.skipped && { opacity: 0.55 }]}>
      <Pressable onPress={e.exerciseId ? onOpen : onMore} accessibilityRole="button" style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>
        <T v="body">{e.name}</T>
        <T v="label" style={{ fontSize: 13, ...lining }}>{e.skipped ? 'omis azi' : `${st?.minutes != null ? `${st.minutes} min` : e.plan ? planText(e.plan) : 'Cardio'}${e.plan?.effort ? ` · intensitate ${e.plan.effort}` : ''}${e.plan?.notes && st?.minutes != null ? ` · ${e.plan.notes}` : ''}${e.optional ? ' · opțional' : ''}`}</T>
      </Pressable>
      {st && !e.skipped ? <SetCircle n={1} done={st.done} label={`${e.name} gata`} onPress={readOnly ? undefined : onTap} /> : null}
      {!readOnly ? <Dots label={`Opțiuni pentru ${e.name}`} onPress={onMore} /> : null}
    </View>
  );
}

/* ---------- Schimbările din antrenament ---------- */

type Fn = (xs: ExerciseTemplate[]) => ExerciseTemplate[];
/**
 * O schimbare de structură: în antrenamentul deschis, în plan și, la cerere, în sesiunile viitoare de același tip.
 * „Doar azi”, cu antrenamentul pornit, nu atinge planul. Ce e deja finalizat nu se schimbă niciodată.
 */
function useStructure(m: Movement, session: PlannedSession | null, w: Workout | null, onDone: () => void) {
  const store = useStore();
  const act = useAct();
  const [ask, setAsk] = useState<{ fn: Fn; live?: (w: Workout) => Promise<unknown>; msg: string } | null>(null);
  const run = async (x: NonNullable<typeof ask>, scope: 'this' | 'future') => {
    setAsk(null);
    onDone();
    await act(async () => {
      if (w && x.live) await x.live(store.get('workouts', w.id)!);
      if (session && (!w || scope === 'future')) await editSession(store, session, { entries: x.fn(session.entries) }, scope, m.today);
    }, scope === 'future' ? `${x.msg} Și în sesiunile viitoare.` : x.msg);
  };
  const change = (fn: Fn, msg: string, live?: (w: Workout) => Promise<unknown>) => { const x = { fn, live, msg }; if (session && hasSeries(session)) setAsk(x); else void run(x, 'this'); };
  return { change, scope: ask ? <ScopeSheet onPick={(x) => void run(ask, x)} onClose={() => setAsk(null)} /> : null };
}

const insertEntry = (xs: ExerciseTemplate[], e: ExerciseTemplate) => { const rank = { warmup: 0, main: 1, cooldown: 2 }, r = (x: ExerciseTemplate) => rank[x.section ?? 'main']; const at = xs.findIndex((x) => r(x) > r(e)); return at < 0 ? [...xs, e] : [...xs.slice(0, at), e, ...xs.slice(at)]; };

export function AddExercise({ m, session, w, onClose, onAdded }: { m: Movement; session: PlannedSession | null; w: Workout | null; onClose: () => void; onAdded?: (id: ID) => void }) {
  const store = useStore();
  const { change, scope } = useStructure(m, session, w, onClose);
  return <><ExercisePicker m={m} title="Adaugă un exercițiu" onClose={onClose} onPick={(def) => { const e = entryFor(def); change((xs) => insertEntry(xs, e), `${def.name} adăugat.`, async (x) => { onAdded?.(await addToWorkout(store, m.d, m.ctx, x, e)); }); }} />{scope}</>;
}

/** Valorile reale ale antrenamentului, ca plan pentru data viitoare. */
function asEntry(e: ExerciseLog): ExerciseTemplate {
  const base: ExerciseTemplate = e.plan ?? { id: newId(), name: e.name, sets: e.sets.length, exerciseId: e.exerciseId, section: e.section, loadMode: e.loadMode, restSec: e.restSec };
  const span = (k: 'reps' | 'seconds' | 'minutes') => { const v = e.sets.map((x) => x[k]).filter((x): x is number => x != null && x > 0); return v.length ? [Math.min(...v), Math.max(...v)] : null; };
  const r = span('reps'), sec = span('seconds'), min = span('minutes');
  const inside = (v: number[] | null, a?: number | null, b?: number | null) => !v || (a != null && v[0] >= a && v[1] <= (b ?? a));
  const { skip: _s, setPlan: _p, ...rest } = base;
  return { ...rest, sets: isCardio(e.loadMode) ? 1 : e.sets.length, ...(inside(r, base.reps, base.repsMax) ? {} : { reps: r![0], repsMax: r![1] }), ...(inside(sec, base.secondsMin, base.secondsMax) ? {} : { secondsMin: sec![0], secondsMax: sec![1] }), ...(inside(min, base.minutesMin, base.minutesMax) ? {} : { minutesMin: min![0], minutesMax: min![1] }) };
}

/** Meniul antrenamentului întreg. */
export function WorkoutMenu({ m, session, w, onAdd, onClose }: { m: Movement; session: PlannedSession | null; w: Workout | null; onAdd: () => void; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const [tpl, setTpl] = useState(false);
  const go = (fn: () => Promise<unknown>, msg: string) => { onClose(); void act(fn, msg); };
  const plan = session?.programId ? m.d.programs.find((p) => p.id === session.programId)?.weeks.flatMap((x) => x.sessions).find((x) => x.id === session.sourceId)?.entries : session?.original?.entries;
  const now = (w?.exercises ?? session?.entries.map((e) => logFor(m.d, m.ctx, e, session.locationId)) ?? []).map(asEntry);
  return (
    <BottomSheet title={session?.title ?? w?.name ?? 'Antrenament'} onClose={onClose}>
      <MenuRow label="Adaugă un exercițiu" onPress={onAdd} />
      {session && hasSeries(session) && now.length ? <MenuRow label="Folosește varianta asta și data viitoare" hint="Exercițiile, ordinea, seriile și repetările, în sesiunile viitoare de același tip" onPress={() => go(() => editSession(store, session, { entries: now }, 'future', m.today), 'Aplicat și în sesiunile viitoare.')} /> : null}
      {w && (session || plan) ? <MenuRow label="Restaurează antrenamentul original" hint="Seriile deja bifate rămân" onPress={() => go(() => restoreWorkout(store, m.d, m.ctx, w, plan ?? session!.entries), 'Antrenamentul original e înapoi.')} />
        : session && (session.customized || session.fullVersion) ? <MenuRow label="Restaurează antrenamentul original" onPress={() => go(() => restoreSession(store, session, m.today), 'Antrenamentul original e înapoi.')} /> : null}
      <MenuRow label="Salvează în My Workouts" onPress={() => setTpl(true)} />
      {tpl ? <WorkoutForm m={m} initial={{ name: session?.title ?? w?.name ?? '', entries: now, estMinutes: session?.estimatedMinutes[1] ?? null }} onClose={() => { setTpl(false); onClose(); }} /> : null}
    </BottomSheet>
  );
}

/* ---------- Un exercițiu: serii, aparat, notiță, schimbări ---------- */

export function ExerciseSheet({ m, session, w, e, loc, onClose }: { m: Movement; session: PlannedSession | null; w: Workout | null; e: ExerciseLog; loc: ID | null; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const { notify } = useTaskSheet();
  const [pick, setPick] = useState(false);
  const [note, setNote] = useState(e.note ?? '');
  const { change, scope } = useStructure(m, session, w, onClose);
  const machines = profilesFor(m.profiles, e.exerciseId, loc);
  const planId = e.plan?.id;
  const def = e.exerciseId ? m.byId.get(e.exerciseId) : undefined;
  // Înainte de începere, valorile se păstrează în planul sesiunii de azi; cronometrul nu pornește.
  const plan = (sets: SetLog[]) => { if (session) void act(() => editSession(store, session, { entries: session.entries.map((x) => (x.id === planId ? { ...x, sets: sets.length, setPlan: sets.map((y) => ({ reps: y.reps ?? null, weight: y.weight ?? null, seconds: y.seconds ?? null, minutes: y.minutes ?? null })) } : x)) }, 'this', m.today)); };
  const liveOps = useSetOps(m, e, w, notify);
  const ops = liveOps ?? (session ? {
    edit: (i: number, ch: Partial<SetLog>) => { const c = cleanSet(ch), old = e.sets[i], keys = Object.keys(c) as (keyof SetLog)[]; plan(e.sets.map((y, j) => (j === i || (j > i && keys.every((k) => (y[k] ?? null) === (old[k] ?? null))) ? { ...y, ...c } : y))); },
    add: () => { if (e.sets.length < 20) plan([...e.sets, { ...e.sets.at(-1)! }]); },
    remove: (i: number) => plan(e.sets.filter((_, j) => j !== i)),
  } : null);
  const swap = (entry: ExerciseTemplate): Fn => (xs) => xs.map((x) => (x.id === planId ? { ...entry, id: x.id, section: x.section, optional: x.optional } : x));
  const patch = (ch: Partial<ExerciseLog>) => (x: Workout) => updateExercises(store, x, (xs) => xs.map((y) => (y.id === e.id ? { ...y, ...ch } : y)));
  const skip = () => { onClose(); void act(async () => { if (w) await patch({ skipped: !e.skipped })(store.get('workouts', w.id)!); else if (session) await editSession(store, session, { entries: session.entries.map((x) => (x.id === planId ? { ...x, skip: !e.skipped } : x)) }, 'this', m.today); }, e.skipped ? `${e.name}: din nou azi.` : `${e.name}: omis azi.`); };
  const moveIn = (dir: -1 | 1) => void act(async () => {
    const shift = <X extends { id: ID; section?: ExerciseTemplate['section'] }>(xs: X[], id?: ID) => { const i = xs.findIndex((x) => x.id === id), j = i + dir; if (i < 0 || j < 0 || j >= xs.length || (xs[i].section ?? 'main') !== (xs[j].section ?? 'main')) return xs; const c = [...xs]; [c[i], c[j]] = [c[j], c[i]]; return c; };
    if (w) await updateExercises(store, store.get('workouts', w.id)!, (xs) => shift(xs, e.id));
    else if (session) { const next = shift(session.entries, planId); if (next !== session.entries) await editSession(store, session, { entries: next }, 'this', m.today); }
  });
  const saveNote = () => { if (w && (note.trim() || null) !== (e.note ?? null)) void patch({ note: note.trim() || null })(store.get('workouts', w.id)!); };
  const close = () => { saveNote(); onClose(); };
  const original = e.plan && session?.programId ? m.d.programs.find((p) => p.id === session.programId)?.weeks.flatMap((x) => x.sessions).find((x) => x.id === session.sourceId)?.entries.find((x) => x.id === planId) : session?.original?.entries.find((x) => x.id === planId);
  const changed = !!original && (original.exerciseId !== e.exerciseId || !!e.plan?.setPlan || original.sets !== e.sets.length);
  return (
    <BottomSheet title={e.name} onClose={close} footer={<Button label="Gata" onPress={close} />}>
      <LastInfo m={m} e={e} locationId={loc} exceptId={w?.id} />
      {def && hasWeight(e.loadMode) && loc && machines.length && w ? (
        <View style={{ marginTop: space.sm }}><Chips>
          {machines.map((p) => <Chip key={p.id} small label={p.name} selected={e.machineProfileId === p.id} onPress={() => void act(() => setMachine(store, m.d, m.ctx, w, e.id, p.id))} />)}
          <Chip small label="Alt aparat" selected={!e.machineProfileId} onPress={() => void act(() => setMachine(store, m.d, m.ctx, w, e.id, null))} />
        </Chips></View>
      ) : null}
      {!e.skipped && ops ? <SetRows e={e} ops={ops} /> : null}
      {w ? <View style={{ marginTop: space.sm }}><Input value={note} onChangeText={setNote} onBlur={saveNote} placeholder="Notiță pentru data viitoare" accessibilityLabel={`Notiță la ${e.name}`} /></View> : null}
      <View style={{ marginTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider }}>
        <MenuRow label="Înlocuiește" onPress={() => setPick(true)} />
        <MenuRow label={e.skipped ? 'Readu azi' : 'Omite azi'} onPress={skip} />
        <View style={{ flexDirection: 'row' }}><View style={{ flex: 1 }}><MenuRow label="Mai sus" onPress={() => moveIn(-1)} /></View><View style={{ flex: 1 }}><MenuRow label="Mai jos" onPress={() => moveIn(1)} /></View></View>
        {changed ? <MenuRow label="Revino la exercițiul original" onPress={() => { onClose(); void act(async () => { if (w) await replaceInWorkout(store, m.d, m.ctx, store.get('workouts', w.id)!, e.id, original!); else if (session) await editSession(store, session, { entries: session.entries.map((x) => (x.id === planId ? original! : x)) }, 'this', m.today); }, `${original!.name}: ca la început.`); }} /> : null}
        {def ? <MenuRow label="Ghid de execuție și reglaje" onPress={() => { close(); openGuide(e, loc); }} /> : null}
        <MenuRow danger label="Elimină" onPress={() => change((xs) => xs.filter((x) => x.id !== planId), `${e.name} eliminat.`, (x) => removeFromWorkout(store, x, e.id))} />
      </View>
      {pick ? <ExercisePicker m={m} title={`În loc de ${e.name}`} suggested={[...new Set([...(e.plan?.alternativeIds ?? []), ...(def?.alternativeIds ?? [])])]} onClose={() => setPick(false)} onPick={(x) => { setPick(false); const entry = entryFor(x, e.section ?? 'main', e.plan); change(swap(entry), `${x.name}, în loc de ${e.name}.`, (y) => replaceInWorkout(store, m.d, m.ctx, y, e.id, entry)); }} /> : null}
      {scope}
    </BottomSheet>
  );
}

/* ---------- Quick Workout ---------- */

function QuickSheet({ m, session, onClose, onStarted }: { m: Movement; session: PlannedSession | null; onClose: () => void; onStarted: () => void }) {
  const store = useStore();
  const { d, today } = m;
  const program = activeProgram(d);
  const first = program?.short ? d.sessions.find((x) => x.programId === program.id && x.sourceId === program.short!.countsAs) : undefined;
  const offerShort = first && sessionState(d, first) === 'planned' ? first : null;
  const own = session && sessionState(d, session) === 'planned' ? session : null;
  const base = useMemo(() => own?.entries ?? [], [own]);
  const [sel, setSel] = useState<string[]>([]);
  const [added, setAdded] = useState<ExerciseTemplate[]>([]);
  const [pick, setPick] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const all = [...base, ...added];
  const chosen = all.filter((e) => sel.includes(e.id));
  const loc = own?.locationId ?? m.mset?.defaultLocationId ?? null;
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); onStarted(); } catch (e) { setErr((e as Error).message); } };
  return (
    <BottomSheet title="Quick Workout" onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label={chosen.length ? `Începe cu ${chosen.length} ${chosen.length === 1 ? 'exercițiu' : 'exerciții'}` : 'Alege exercițiile'} disabled={!chosen.length} onPress={() => run(() => startSession(store, d, m.ctx, { session: own && chosen.some((e) => base.includes(e)) ? own : null, entries: chosen, name: own ? undefined : 'Quick Workout', date: today, locationId: loc }))} /></View>}>
      {offerShort ? (
        <Pressable onPress={() => run(async () => {
          if (!offerShort.fullVersion) await setShortVersion(store, offerShort, true, today);
          if (offerShort.date !== today) await moveSession(store, store.get('plannedSessions', offerShort.id)!, today, null, today);
          await startSession(store, d, m.ctx, { session: store.get('plannedSessions', offerShort.id)!, date: today, locationId: offerShort.locationId });
        })} accessibilityRole="button" style={kitStyles.box}>
          <T v="itemTitle">{program!.short!.title}</T>
          <T v="label">Prima vizită, {program!.short!.minutes[0]}–{program!.short!.minutes[1]} min. Înlocuiește {offerShort.fullVersion?.title ?? offerShort.title}, nu se adaugă la plan.</T>
        </Pressable>
      ) : null}
      {all.map((e) => { const on = sel.includes(e.id); return (
        <Pressable key={e.id} onPress={() => setSel((x) => (on ? x.filter((y) => y !== e.id) : [...x, e.id]))} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[kitStyles.row, { paddingVertical: space.sm }]}>
          <Art ill={e.exerciseId ? m.byId.get(e.exerciseId)?.illustration : null} name={e.name} frame={0} width={56} />
          <View style={{ flex: 1 }}><T v="body">{e.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{planText(e)}</T></View>
          <View style={[s.tick, on && { backgroundColor: SAGE, borderColor: SAGE }]}>{on ? <T style={{ color: colors.onPrimary, fontSize: 14, lineHeight: 18 }}>✓</T> : null}</View>
        </Pressable>
      ); })}
      <LinkBtn strong label="Adaugă din bibliotecă" onPress={() => setPick(true)} />
      {pick ? <ExercisePicker m={m} title="Adaugă un exercițiu" onClose={() => setPick(false)} onPick={(e) => { const x = entryFor(e); setAdded((a) => [...a, x]); setSel((a) => [...a, x.id]); setPick(false); }} /> : null}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  card: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.2, borderColor: '#C9C2B4', alignItems: 'center', justifyContent: 'center' },
});
