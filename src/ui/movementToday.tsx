/**
 * Movement · Today — sesiunea zilei, gata de folosit în sală: încălzire, forță cu serii de bifat, revenire.
 * Prima serie bifată pornește sesiunea; nimic nu se bifează singur.
 */
import { router } from 'expo-router';
import { MapPin } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { activeProgram, activeWorkout, doneWorkouts, logFor, nextSession, plannedOn, reopenWorkout, replaceInWorkout, sessionLog, sessionsOn, sessionState, setCounts, setMachine, setWorkoutLocation, startSession, toggleSet, updateExercises, type PlannedItem } from '@/domain/movement';
import { entryFor, hasWeight, isCardio, LOAD_LABEL, planText, profilesFor } from '@/domain/movementLibrary';
import { addedDays, editSession, moveSession, programWeekOn, setSessionSkipped, setShortVersion } from '@/domain/movementProgram';
import { challengeProgress } from '@/domain/movementChallenges';
import type { ExerciseLog, ExerciseTemplate, ID, PlannedSession, Workout } from '@/domain/types';
import { Button, StatusNote, T } from './components';
import { startOfWeek, weekdayName } from './format';
import { BottomSheet, Chip, Chips, kitStyles, ProgressBar } from './kit';
import { ScopeSheet, SECTIONS } from './movementEditor';
import { Art, ExercisePicker, LastInfo, LinkBtn, LocationSheet, mStyles, NumInput, num, SetCircle, SetRows, setText, shortDate, type Movement } from './movementKit';
import { LogActivitySheet, MoveGoals, PlannedRows } from './movementUi';
import { colors, fonts, hairline, lining, space } from './theme';
import { SAGE } from './wellnessUi';

export function TodayTab({ m, onTab }: { m: Movement; onTab: (t: 'plan' | 'challenges') => void }) {
  const store = useStore();
  const { d, today } = m;
  const program = activeProgram(d);
  const sessions = sessionsOn(d, today).filter((s) => sessionState(d, s) !== 'skipped');
  const [pick, setPick] = useState<ID | null>(null);
  const [sheet, setSheet] = useState<null | 'quick' | 'log'>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const active = activeWorkout(d);
  const s = sessions.find((x) => x.id === pick) ?? sessions.find((x) => x.id === active?.plannedSessionId) ?? sessions.find((x) => sessionState(d, x) !== 'done') ?? sessions[0] ?? null;
  const week = programWeekOn(program, today);
  const next = nextSession(d, today);
  const missed = d.sessions.filter((x) => x.required && x.date < today && addedDays(x.date, today) <= 3 && (!x.programId || x.programId === program?.id) && sessionState(d, x) === 'planned').sort((a, b) => b.date.localeCompare(a.date))[0];
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) setMsg(ok); } catch (e) { setMsg((e as Error).message); } };
  const go = () => router.push('/movement/workout');
  const startPlanned = (p: PlannedItem) => run(async () => { await startSession(store, d, m.ctx, { entries: p.routine.exercises, name: p.routine.name, date: today, locationId: m.mset?.defaultLocationId ?? null, routineId: p.routine.id }); go(); });
  const ch = m.challenges.filter((c) => c.status === 'active').map((c) => ({ c, p: challengeProgress(c, d.workouts, m.mset, today) })).find((x) => x.p.state === 'active');
  const weekly = plannedOn(d, today).length > 0;
  const extra = doneWorkouts(d, today).filter((w) => !w.plannedSessionId && !w.planKey);
  return (
    <View>
      <T v="label">{weekdayName(today)}, {shortDate(today)}{week ? ` · săptămâna ${week} din ${program!.durationWeeks}` : ''}</T>

      {active && active.plannedSessionId !== s?.id ? (
        <Pressable onPress={go} accessibilityRole="button" style={kitStyles.box}>
          <T v="label">{active.status === 'paused' ? 'Pe pauză' : 'În desfășurare'}</T>
          <T style={{ fontFamily: fonts.serif, fontSize: 24, lineHeight: 30, color: colors.ink }}>{active.name}</T>
          <T v="label" style={{ color: colors.ink }}>Continuă de unde ai rămas ›</T>
        </Pressable>
      ) : null}

      {sessions.length > 1 ? <View style={{ marginTop: space.md }}><Chips>{sessions.map((x) => <Chip key={x.id} small label={`${x.title}${sessionState(d, x) === 'done' ? ' ✓' : ''}`} selected={x.id === s?.id} onPress={() => setPick(x.id)} />)}</Chips></View> : null}

      {s ? <SessionToday key={s.id} m={m} s={s} onMsg={setMsg} onQuick={() => setSheet('quick')} go={go} /> : (
        <View style={{ marginTop: space.md }}>
          {!weekly ? <T style={{ fontFamily: fonts.serif, fontSize: 32, lineHeight: 38, color: colors.ink }}>Rest day</T> : null}
          {next ? <T v="body" style={{ marginTop: space.xs, color: colors.muted }}>Urmează {next.title}, {weekdayName(next.date).toLowerCase()}, {shortDate(next.date)}{next.time ? `, la ${next.time}` : ''}.</T> : !program ? <T v="body" style={{ marginTop: space.xs, color: colors.muted }}>Niciun program activ. Îl imporți sau îl pornești din Plan.</T> : null}
          <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.sm, flexWrap: 'wrap' }}>
            {!program ? <LinkBtn strong label="Deschide Plan" onPress={() => onTab('plan')} /> : null}
            <LinkBtn strong={!!program} label="Quick Workout" onPress={() => setSheet('quick')} />
          </View>
        </View>
      )}

      <PlannedRows d={d} date={today} today={today} onStart={startPlanned} onMsg={setMsg} />
      {extra.map((w) => <View key={w.id} style={[kitStyles.row, { paddingVertical: space.sm }]}><T v="body" style={{ flex: 1 }}>{w.name}</T><T v="label" style={lining}>{w.minutes ? `${w.minutes} min ` : ''}✓</T></View>)}

      {missed ? (
        <View style={kitStyles.box}>
          <T v="label" style={{ color: colors.ink }}>{missed.title}, de {weekdayName(missed.date).toLowerCase()}, e încă în plan. Alegi tu ce faci cu ea.</T>
          <View style={{ flexDirection: 'row', gap: space.xl, flexWrap: 'wrap' }}>
            <LinkBtn strong label="Mută pe azi" onPress={() => run(() => moveSession(store, missed, today, missed.time, today), 'Mutată pe azi.')} />
            <LinkBtn label="Altă zi" onPress={() => onTab('plan')} />
            <LinkBtn label="Omite" onPress={() => run(() => setSessionSkipped(store, missed, true, today), 'Omisă. Mergi mai departe cu următoarea.')} />
          </View>
        </View>
      ) : null}

      <LinkBtn strong label="Notează o activitate" onPress={() => setSheet('log')} />
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {ch ? (
        <Pressable onPress={() => onTab('challenges')} accessibilityRole="button" style={{ marginTop: space.xl }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}><T v="itemTitle" style={{ flex: 1 }}>{ch.c.title}</T><T v="label" style={lining}>{ch.p.value}/{ch.p.target}</T></View>
          <View style={{ marginTop: 6 }}><ProgressBar value={ch.p.fraction} color={SAGE} height={3} label={ch.c.title} /></View>
          {ch.p.today ? <T v="label" style={{ fontSize: 13, marginTop: 4, ...lining }}>{ch.p.today}</T> : null}
        </Pressable>
      ) : null}

      <View style={{ marginTop: space.xl, paddingTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider }}>
        <MoveGoals d={d} sel={today} weekStart={startOfWeek(today, m.weekStartsOn)} />
      </View>

      {sheet === 'log' ? <LogActivitySheet date={today} onClose={() => setSheet(null)} onDone={setMsg} /> : null}
      {sheet === 'quick' ? <QuickSheet m={m} session={s} onClose={() => setSheet(null)} onStarted={() => { setSheet(null); go(); }} /> : null}
    </View>
  );
}

/* ---------- Sesiunea zilei ---------- */

function SessionToday({ m, s, onMsg, onQuick, go }: { m: Movement; s: PlannedSession; onMsg: (x: string) => void; onQuick: () => void; go: () => void }) {
  const store = useStore();
  const { d, today } = m;
  const log = sessionLog(d, s);
  const state = sessionState(d, s);
  const live = log && log.status !== 'done' ? log : null;
  const loc = log?.locationId ?? s.locationId ?? m.mset?.defaultLocationId ?? null;
  const [locSheet, setLocSheet] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const preview = useMemo(() => s.entries.map((e) => logFor(d, m.ctx, e, loc)), [s.entries, d, m.ctx, loc]);
  const rows: ExerciseLog[] = log && (log.exercises.length || live) ? log.exercises : preview;
  const closed = !!log && !live;
  const ensure = async () => { const w = await startSession(store, d, m.ctx, { session: s, date: today, locationId: loc }); return store.get('workouts', w.id)!; };
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { onMsg((e as Error).message); } };
  const tap = (i: number, j: number) => run(async () => { const w = await ensure(); const e = w.exercises[i]; await toggleSet(store, w, e.id, e.sets[j].id, new Date(), d.settings?.autoRest && !isCardio(e.loadMode) ? (e.restSec ?? d.settings.defaultRestSec) : null); });
  const pickLoc = (id: ID) => run(async () => { if (live) await setWorkoutLocation(store, d, m.ctx, live, id); await editSession(store, s, { locationId: id }, 'this', today); });
  const count = log ? setCounts(log) : null;
  const short = d.programs.find((p) => p.id === s.programId)?.short;
  const canShort = state === 'planned' && !!short && short.countsAs === s.sourceId;
  return (
    <View style={{ marginTop: space.md }}>
      <T style={{ fontFamily: fonts.serif, fontSize: 32, lineHeight: 38, color: colors.ink }} accessibilityRole="header">{s.title}</T>
      <T v="label" style={{ marginTop: 4, ...lining }}>{[s.time, `${s.estimatedMinutes[0] === s.estimatedMinutes[1] ? '~' : `${s.estimatedMinutes[0]}–`}${s.estimatedMinutes[1]} min`, s.required ? '' : 'opțional'].filter(Boolean).join(' · ')}</T>
      <Pressable onPress={() => setLocSheet(true)} disabled={closed} accessibilityRole="button" accessibilityHint="Schimbă locația" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' }}>
        <MapPin size={15} color={colors.muted} strokeWidth={1.5} /><T v="label" style={{ color: colors.ink }}>{m.locName(loc) ?? 'Alege locația'}</T>
      </Pressable>
      {s.targetRir ? <T v="label" style={{ lineHeight: 20 }}>Lasă {s.targetRir.min}–{s.targetRir.max} repetări în rezervă la fiecare serie.</T> : null}
      {s.notes ? <T v="label" style={{ lineHeight: 20 }}>{s.notes}</T> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xl, marginTop: space.md, flexWrap: 'wrap' }}>
        {state === 'done' ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 21, lineHeight: 27, color: colors.ink }}>{log?.fromTask ? 'Bifată din agendă.' : `Finalizată${log?.minutes ? ` în ${log.minutes} min` : ''}. Bravo.`}</T>
          : state === 'partial' ? <Button label="Reia sesiunea" onPress={() => run(async () => { await reopenWorkout(store, d, log!); go(); })} />
          : <Button label={live ? 'Continuă' : 'Start Workout'} onPress={() => run(async () => { await ensure(); go(); })} />}
        {state === 'planned' ? <LinkBtn label="Quick Workout" onPress={onQuick} /> : null}
        {count && count.total ? <T v="label" style={lining}>{count.done}/{count.total} serii</T> : null}
      </View>
      {canShort ? <LinkBtn strong label={s.fullVersion ? 'Revino la varianta întreagă' : `Prima vizită? Varianta scurtă, ${short!.minutes[0]}–${short!.minutes[1]} min`} onPress={() => run(() => setShortVersion(store, s, !s.fullVersion, today))} /> : null}

      {SECTIONS.map((sec) => {
        const xs = rows.map((e, i) => ({ e, i })).filter((x) => (x.e.section ?? 'main') === sec.id);
        if (!xs.length) return null;
        return (
          <View key={sec.id}>
            <T style={mStyles.h} accessibilityRole="header">{sec.id === 'main' && s.kind === 'recovery' ? 'Mișcare ușoară' : sec.label}</T>
            {sec.id === 'main' && s.warmupSets && !closed ? <T v="label" style={{ fontSize: 13, lineHeight: 18 }}>{s.warmupSets}</T> : null}
            {xs.map(({ e, i }) => isCardio(e.loadMode)
              ? <CardioRow key={e.id} e={e} readOnly={closed} onTap={() => tap(i, 0)} onOpen={() => openGuide(e, loc)} onMore={closed ? undefined : () => setOpen(i)} onMinutes={(v) => run(async () => { const w = await ensure(); const x = w.exercises[i]; await updateExercises(store, w, (ys) => ys.map((y) => (y.id === x.id ? { ...y, sets: y.sets.map((z, k) => (k === 0 ? { ...z, minutes: v } : z)) } : y))); })} />
              : <ExerciseCard key={e.id} m={m} e={e} loc={loc} isNew={!!e.exerciseId && e.exerciseId === s.newMachineId} readOnly={closed} onTap={(j) => tap(i, j)} onOpen={() => openGuide(e, loc)} onEdit={() => setOpen(i)} />)}
          </View>
        );
      })}
      {locSheet ? <LocationSheet m={m} value={loc} onPick={pickLoc} onClose={() => setLocSheet(false)} /> : null}
      {open !== null && rows[open] ? <ExerciseSheet m={m} session={s} w={live} e={rows[open]} index={open} loc={loc} ensure={ensure} onMsg={onMsg} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

export const openGuide = (e: Pick<ExerciseLog, 'exerciseId'>, loc: ID | null) => { if (e.exerciseId) router.push({ pathname: '/movement/exercise/[id]', params: { id: e.exerciseId, ...(loc ? { loc } : {}) } }); };

function weightLine(e: ExerciseLog) {
  if (!hasWeight(e.loadMode)) return e.sets.some((x) => x.done) ? e.sets.filter((x) => x.done).map((x) => setText(x, e.loadMode)).join(', ') : null;
  const kg = [...new Set(e.sets.map((x) => x.weight).filter((x): x is number => x != null))];
  return kg.length ? `${kg.map(num).join(' / ')} ${e.loadMode ? LOAD_LABEL[e.loadMode] : 'kg'}` : 'Alege greutatea';
}

/** Card compact: informația și greutatea în stânga, ilustrația ta în dreapta, seriile dedesubt. */
function ExerciseCard({ m, e, loc, isNew, readOnly, onTap, onOpen, onEdit }: { m: Movement; e: ExerciseLog; loc: ID | null; isNew: boolean; readOnly: boolean; onTap: (j: number) => void; onOpen: () => void; onEdit: () => void }) {
  const def = e.exerciseId ? m.byId.get(e.exerciseId) : undefined;
  const machine = m.machineName(e.machineProfileId);
  return (
    <View style={[s.card, e.skipped && { opacity: 0.55 }]}>
      <Pressable onPress={def ? onOpen : onEdit} accessibilityRole="button" accessibilityHint="Deschide ghidul de execuție" style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <T style={{ fontFamily: fonts.serif, fontSize: 22, lineHeight: 26, color: colors.ink }}>{e.name}</T>
          {def?.nameRo ? <T v="label" style={{ fontSize: 13 }}>{def.nameRo}{isNew ? ' · aparat nou' : ''}</T> : null}
          {def?.muscles.length ? <T v="label" style={{ fontSize: 13 }} numberOfLines={1}>{def.muscles.slice(0, 2).join(', ')}</T> : null}
          <T v="body" style={{ marginTop: 4, ...lining }}>{e.plan ? planText(e.plan) : `${e.sets.length} serii`}{e.optional ? <T v="label"> · opțional</T> : null}</T>
        </View>
        {def ? <Art ill={def.illustration} name={e.name} frame={0} width={112} /> : null}
      </Pressable>
      {e.skipped ? <T v="label">Omis azi</T> : (
        <>
          {weightLine(e) ? <Pressable onPress={onEdit} disabled={readOnly} accessibilityRole="button" accessibilityHint="Modifică greutatea și repetările" style={{ minHeight: 36, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink, ...lining }}>{weightLine(e)}{machine ? <T v="label"> · {machine}</T> : null}</T></Pressable> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', flex: 1, flexWrap: 'wrap', marginLeft: -5 }}>{e.sets.map((x, j) => <SetCircle key={x.id} n={j + 1} done={x.done} label={`${e.name}, seria ${j + 1}`} onPress={readOnly ? undefined : () => onTap(j)} />)}</View>
            {!readOnly ? <LinkBtn label="Editează" onPress={onEdit} /> : null}
          </View>
        </>
      )}
      {e.skipped && !readOnly ? <LinkBtn label="Editează" onPress={onEdit} /> : null}
    </View>
  );
}

function CardioRow({ e, readOnly, onTap, onOpen, onMinutes, onMore }: { e: ExerciseLog; readOnly: boolean; onTap: () => void; onOpen: () => void; onMinutes: (v: number | null) => void; onMore?: () => void }) {
  const st = e.sets[0];
  return (
    <View style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }, e.skipped && { opacity: 0.55 }]}>
      <View style={{ flex: 1 }}>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityHint="Deschide ghidul" style={{ minHeight: 44, justifyContent: 'center' }}>
          <T v="body">{e.name}</T>
          <T v="label" style={{ fontSize: 13, ...lining }}>{e.skipped ? 'omis azi' : `${e.plan ? planText(e.plan) : 'Cardio'}${e.optional ? ' · opțional' : ''}`}</T>
        </Pressable>
        {onMore ? <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={`Schimbă ${e.name}`} style={{ minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' }}><T v="label" style={{ fontSize: 13 }}>Schimbă</T></Pressable> : null}
      </View>
      {st && !e.skipped ? <>{readOnly ? <T v="label" style={lining}>{st.minutes ?? '–'} min</T> : <NumInput width={56} value={st.minutes} onChange={onMinutes} label={`${e.name}: minute efective`} unit="minute" />}<SetCircle n={1} done={st.done} label={`${e.name} gata`} onPress={readOnly ? undefined : onTap} /></> : null}
    </View>
  );
}

/* ---------- Un exercițiu: valori, aparat, înlocuire ---------- */

export function ExerciseSheet({ m, session, w, e, index, loc, ensure, onMsg, onClose }: { m: Movement; session: PlannedSession | null; w: Workout | null; e: ExerciseLog; index: number; loc: ID | null; ensure: () => Promise<Workout>; onMsg: (x: string) => void; onClose: () => void }) {
  const store = useStore();
  const [pick, setPick] = useState(false);
  const [scope, setScope] = useState<null | ((xs: ExerciseTemplate[]) => ExerciseTemplate[])>(null);
  const [repl, setRepl] = useState<ExerciseTemplate | null>(null);
  const machines = profilesFor(m.profiles, e.exerciseId, loc);
  const run = async (fn: () => Promise<unknown>, close = false) => { try { await fn(); if (close) onClose(); } catch (x) { onMsg((x as Error).message); onClose(); } };
  const planId = e.plan?.id;
  const swap = (entry: ExerciseTemplate) => (xs: ExerciseTemplate[]) => xs.map((x) => (x.id === planId ? { ...entry, id: x.id, section: x.section, optional: x.optional } : x));
  const applyWorkout = (entry: ExerciseTemplate) => run(async () => { if (w) await replaceInWorkout(store, m.d, m.ctx, w, e.id, entry); });
  const choose = (entry: ExerciseTemplate) => { setPick(false); setRepl(entry); if (session?.programId) setScope(() => swap(entry)); else if (session && !w) void run(() => editSession(store, session, { entries: swap(entry)(session.entries) }, 'this', m.today), true); else void applyWorkout(entry).then(onClose); };
  const scoped = (x: 'this' | 'future') => run(async () => {
    const fn = scope!;
    if (w && repl) await replaceInWorkout(store, m.d, m.ctx, w, e.id, repl);
    // în timpul antrenamentului, „doar azi” schimbă numai antrenamentul, nu și planul
    if (session && (!w || x === 'future')) await editSession(store, session, { entries: fn(session.entries) }, x, m.today);
  }, true);
  const moveIn = (dir: -1 | 1) => run(async () => {
    if (w) return updateExercises(store, w, (xs) => { const i = xs.findIndex((x) => x.id === e.id), j = i + dir; if (j < 0 || j >= xs.length || xs[i].section !== xs[j].section) return xs; const c = [...xs]; [c[i], c[j]] = [c[j], c[i]]; return c; });
    if (!session) return;
    const i = session.entries.findIndex((x) => x.id === planId), j = i + dir;
    if (i < 0 || j < 0 || j >= session.entries.length || (session.entries[i].section ?? 'main') !== (session.entries[j].section ?? 'main')) return;
    const c = [...session.entries]; [c[i], c[j]] = [c[j], c[i]];
    await editSession(store, session, { entries: c }, 'this', m.today);
  }, true);
  const def = e.exerciseId ? m.byId.get(e.exerciseId) : undefined;
  return (
    <BottomSheet title={e.name} onClose={onClose} footer={<Button label="Gata" onPress={onClose} />}>
      <LastInfo m={m} e={e} locationId={loc} exceptId={w?.id} />
      {def && hasWeight(e.loadMode) && loc ? (
        <View style={{ marginTop: space.sm }}>
          <Chips>
            {machines.map((p) => <Chip key={p.id} small label={p.name} selected={e.machineProfileId === p.id} onPress={() => run(async () => { const x = await ensure(); await setMachine(store, m.d, m.ctx, x, x.exercises[index].id, p.id); })} />)}
            {machines.length ? <Chip small label="Alt aparat" selected={!e.machineProfileId} onPress={() => run(async () => { const x = await ensure(); await setMachine(store, m.d, m.ctx, x, x.exercises[index].id, null); })} /> : null}
          </Chips>
        </View>
      ) : null}
      {!e.skipped ? <SetRows m={m} e={e} index={index} ensure={ensure} onMsg={onMsg} /> : null}
      <View style={{ marginTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider }}>
        <MenuRow label="Înlocuiește exercițiul" onPress={() => setPick(true)} />
        {w ? <MenuRow label={e.skipped ? 'Readu exercițiul' : 'Omite azi'} onPress={() => run(() => updateExercises(store, w, (xs) => xs.map((x) => (x.id === e.id ? { ...x, skipped: !x.skipped } : x))), true)} />
          : session ? <MenuRow label="Scoate din sesiune" onPress={() => { const fn = (xs: ExerciseTemplate[]) => xs.filter((x) => x.id !== planId); if (session.programId) setScope(() => fn); else void run(() => editSession(store, session, { entries: fn(session.entries) }, 'this', m.today), true); }} /> : null}
        <MenuRow label="Mută mai sus" onPress={() => moveIn(-1)} />
        <MenuRow label="Mută mai jos" onPress={() => moveIn(1)} />
        {def ? <MenuRow label="Ghid de execuție și reglaje" onPress={() => { onClose(); openGuide(e, loc); }} /> : null}
      </View>
      {pick ? <ExercisePicker m={m} title={`În loc de ${e.name}`} suggested={[...new Set([...(e.plan?.alternativeIds ?? []), ...(def?.alternativeIds ?? [])])]} onClose={() => setPick(false)} onPick={(x) => choose(entryFor(x, e.section ?? 'main', e.plan))} /> : null}
      {scope ? <ScopeSheet code={session?.code ?? null} onPick={scoped} onClose={() => { setScope(null); setRepl(null); }} /> : null}
    </BottomSheet>
  );
}
export function MenuRow({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" style={[kitStyles.row, { minHeight: 48 }]}><T v="body">{label}</T></Pressable>;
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
