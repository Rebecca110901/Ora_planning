/**
 * Movement · Plan — săptămâna pe verticală, sesiunile editabile, programul (import, pornire, export)
 * și șabloanele. Datele vin din ziua de început confirmată de tine.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import { useTasksInRange } from '@/data/useTasks';
import { activeProgram, addPlannedOn, plannedOn, sessionLog, sessionsOn, sessionState, startSession, type SessionState } from '@/domain/movement';
import { importLibrary, parseJson, parseLibrary, planText, previewLibrary, LIBRARY_KIND, type LibraryFile, type LibraryPreview } from '@/domain/movementLibrary';
import { activateProgram, addedDays, addSession, cloneProgram, duplicateSession, editSession, exportProgram, hasSeries, importProgram, importState, moveSession, originalDate, parseProgram, pauseProgram, programChanges, programWeekOn, removeSession, restoreProgram, restoreSession, setSessionSkipped, showInAgenda, swapSessions, validateEntries, type ImportState, type ParsedProgram } from '@/domain/movementProgram';
import { exportHistory, exportLibrary } from '@/domain/movementStats';
import { addDays, localToInstant } from '@/domain/time';
import type { ExerciseTemplate, ID, Intensity, MovementType, LocalDate, PlannedSession, TrainingProgram } from '@/domain/types';
import { importWorkouts, parseWorkouts, previewWorkouts, startArgs, versionOf, WORKOUTS_KIND, type WorkoutFile, type WorkoutItem } from '@/domain/workoutLibrary';
import { downloadText, pickFile } from './attachments';
import { CalendarPicker } from './CalendarPicker';
import { Button, StatusNote, T } from './components';
import { longDate, rangeLabel, startOfWeek, weekdayName } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from './kit';
import { EntryEditor, mainLabel, ScopeSheet, SECTIONS, SessionEditor, WorkoutForm } from './movementEditor';
import { Art, LinkBtn, LocationSheet, MenuRow, mStyles, shortDate, useAct, type Movement } from './movementKit';
import { openSession } from './movementSession';
import { PlannedRows, PlanSheet } from './movementUi';
import { TimeField } from './pickers';
import { useTaskSheet } from './TaskSheet';
import { colors, fonts, hairline, lining, space } from './theme';
import { SAGE } from './wellnessUi';

const STATE: Record<SessionState, string> = { done: 'făcută', partial: 'parțială', active: 'în desfășurare', skipped: 'anulată', planned: '' };

export function PlanTab({ m }: { m: Movement }) {
  const store = useStore();
  const { d, today } = m;
  const program = activeProgram(d);
  const anchor = program?.startDate ?? null;
  const weekOf = (x: LocalDate) => (anchor ? addDays(anchor, Math.floor(addedDays(anchor, x) / 7) * 7) : startOfWeek(x, m.weekStartsOn));
  // înainte de început, arată direct prima săptămână din program
  const [offset, setOffset] = useState(0);
  const base = weekOf(anchor && today < anchor && addedDays(today, anchor) <= 14 ? anchor : today);
  const ws = addDays(base, offset * 7);
  const [open, setOpen] = useState<ID | null>(null);
  const [add, setAdd] = useState<LocalDate | null>(null);
  const [sheet, setSheet] = useState<null | 'program' | 'weekly' | 'data'>(null);
  const { notify: setMsg } = useTaskSheet();
  const act = useAct();
  const mine = d.routines.filter((r) => !r.archived).length;
  const wk = programWeekOn(program, ws);
  const info = wk ? program!.weeks[wk - 1] : null;
  const ready = d.programs.filter((p) => p.status !== 'active');
  const session = d.sessions.find((x) => x.id === open) ?? null;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={() => setOffset((x) => x - 1)} accessibilityRole="button" accessibilityLabel="Săptămâna anterioară" style={kitStyles.iconBtn}><ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
        <Pressable onPress={() => setOffset(0)} accessibilityRole="button" accessibilityHint="Revine la săptămâna curentă" style={{ flex: 1, alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
          <T style={{ fontFamily: fonts.serif, fontSize: 23, lineHeight: 28, color: colors.ink, ...lining }}>{wk ? `Săptămâna ${wk} din ${program!.durationWeeks}` : rangeLabel(ws, addDays(ws, 6))}</T>
          {wk ? <T v="label" style={lining}>{rangeLabel(ws, addDays(ws, 6))}</T> : null}
        </Pressable>
        <Pressable onPress={() => setOffset((x) => x + 1)} accessibilityRole="button" accessibilityLabel="Săptămâna următoare" style={kitStyles.iconBtn}><ChevronRight size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
      </View>
      {info ? <T v="label" style={{ textAlign: 'center', lineHeight: 20, marginTop: 4, paddingHorizontal: space.md }}>{info.phase}. {info.goal}</T> : null}

      {!program ? (
        <View style={kitStyles.box}>
          <T v="itemTitle">{ready[0] ? ready[0].name : 'Programul tău'}</T>
          <T v="label" style={{ lineHeight: 20 }}>{ready[0] ? `${ready[0].durationWeeks} săptămâni. Confirmă data de început și sesiunile apar în plan și în agendă.` : 'Alege fișierul JSON al programului. Vezi întâi ce conține, apoi confirmi.'}</T>
          <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label={ready[0] ? 'Alege data de început' : 'Importă programul'} onPress={() => setSheet(ready[0] ? 'program' : 'data')} /></View>
        </View>
      ) : null}

      <View style={{ marginTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider }}>
        {Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map((x) => {
          const ss = sessionsOn(d, x);
          return (
            <View key={x} style={s.day}>
              <View style={{ width: 46 }}>
                <T v="label" style={{ fontSize: 13, color: x === today ? colors.ink : colors.muted, fontFamily: x === today ? fonts.sansSemi : fonts.sans }}>{weekdayName(x).slice(0, 3)}</T>
                <T style={{ fontFamily: fonts.serif, fontSize: 24, lineHeight: 28, color: x === today ? colors.ink : colors.muted, ...lining }}>{Number(x.slice(8))}</T>
              </View>
              <View style={{ flex: 1 }}>
                {ss.map((p) => <SessionRow key={p.id} m={m} p={p} onPress={() => setOpen(p.id)} />)}
                <PlannedRows compact d={d} date={x} today={today} onMsg={setMsg} onStart={(p) => { void act(() => startSession(store, d, m.ctx, { ...startArgs(p.routine, m.byId), date: today, locationId: m.mset?.defaultLocationId ?? null })).then((ok) => { if (ok) router.push('/movement/workout'); }); }} />
                {!ss.length && !plannedOn(d, x).length ? <T v="label" style={{ minHeight: 44, lineHeight: 44 }}>Odihnă</T> : null}
              </View>
              {x >= today ? <Pressable onPress={() => setAdd(x)} accessibilityRole="button" accessibilityLabel={`Adaugă o sesiune ${weekdayName(x).toLowerCase()}, ${shortDate(x)}`} style={{ width: 36, minHeight: 44, alignSelf: 'flex-start', alignItems: 'flex-end', justifyContent: 'center' }}><T v="label" style={{ fontSize: 20, lineHeight: 24 }}>+</T></Pressable> : null}
            </View>
          );
        })}
      </View>

      <View style={mStyles.nav}>
        {([['My Workouts', mine ? `${mine} ${mine === 1 ? 'antrenament salvat' : 'antrenamente salvate'}` : 'Antrenamentele tale, de refolosit', () => router.push('/movement/workouts' as Href)], ['Exercise Library', `${m.list.length} exerciții`, () => router.push('/movement/library' as Href)], ['Programul', program ? program.name : 'niciunul activ', () => setSheet('program')], ['Plan săptămânal recurent', '', () => setSheet('weekly')], ['Import și export', '', () => setSheet('data')]] as [string, string, () => void][]).map(([l, sub, go]) => (
          <Pressable key={l} onPress={go} accessibilityRole="button" style={mStyles.navRow}><View style={{ flex: 1, paddingVertical: 6 }}><T v="body">{l}</T>{sub ? <T v="label" style={{ fontSize: 13, ...lining }} numberOfLines={1}>{sub}</T> : null}</View><ChevronRight size={16} color={colors.faint} strokeWidth={1.4} /></Pressable>
        ))}
      </View>

      {session ? <SessionSheet m={m} p={session} onClose={() => setOpen(null)} /> : null}
      {add ? <AddSheet m={m} date={add} onClose={() => setAdd(null)} /> : null}
      {sheet === 'program' ? <ProgramSheet m={m} onClose={() => setSheet(null)} onMsg={(x) => { setOffset(0); setMsg(x); }} onImport={() => setSheet('data')} /> : null}
      {sheet === 'weekly' ? <PlanSheet d={d} onClose={() => setSheet(null)} /> : null}
      {sheet === 'data' ? <DataSheet m={m} onClose={() => setSheet(null)} onActivate={() => setSheet('program')} /> : null}
    </View>
  );
}

function SessionRow({ m, p, onPress }: { m: Movement; p: PlannedSession; onPress: () => void }) {
  const st = sessionState(m.d, p);
  const extra = [p.time, `${p.estimatedMinutes[1] === p.estimatedMinutes[0] ? '~' : `${p.estimatedMinutes[0]}–`}${p.estimatedMinutes[1]} min`, p.required || !p.programId ? '' : 'opțional', STATE[st] || (p.date < m.today ? 'nefăcută încă' : '')].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${p.title}. ${extra}`} style={[{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 }, st === 'skipped' && { opacity: 0.55 }]}>
      <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, fontSize: 20, lineHeight: 24, color: colors.ink }}>{p.title}</T><T v="label" style={{ fontSize: 13, ...lining }}>{extra}</T></View>
      <View style={[s.mark, st === 'done' ? { backgroundColor: SAGE, borderColor: SAGE } : st === 'partial' || st === 'active' ? { backgroundColor: '#D5DDCF', borderColor: SAGE } : p.required ? { borderColor: SAGE } : { borderColor: '#C9C2B4', borderStyle: 'dashed' }]} />
    </Pressable>
  );
}

/* ---------- O sesiune ---------- */

function SessionSheet({ m, p, onClose }: { m: Movement; p: PlannedSession; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const { d, today } = m;
  const [mode, setMode] = useState<null | 'edit' | 'move' | 'copy' | 'loc' | 'template' | 'delete'>(null);
  const [loc, setLoc] = useState<ID | null>(null);
  const st = sessionState(d, p);
  const log = sessionLog(d, p);
  const free = st === 'planned' || st === 'skipped';
  const home = originalDate(p, d.programs.find((x) => x.id === p.programId));
  const run = (fn: () => Promise<unknown>, ok: string) => { onClose(); void act(fn, ok); };
  const begin = async () => {
    onClose();
    if (await act(async () => {
      if (!log && p.date > today) await moveSession(store, p, today, null, today);
      await startSession(store, d, m.ctx, { session: store.get('plannedSessions', p.id) ?? p, date: today, locationId: p.locationId ?? m.mset?.defaultLocationId ?? null });
    })) router.push('/movement/workout');
  };
  return (
    <BottomSheet title={p.title} onClose={onClose} footer={st === 'planned' || st === 'active' ? <Button label={st === 'active' ? 'Continuă' : p.date > today ? 'Mută pe azi și începe' : 'Start Workout'} onPress={begin} /> : log && log.status === 'done' ? <Button label="Vezi rezumatul" variant="ghost" onPress={() => { onClose(); openSession(log.id); }} /> : undefined}>
      <T v="label" style={lining}>{weekdayName(p.date)}, {longDate(p.date)}{p.time ? `, la ${p.time}` : ''}{m.locName(p.locationId) ? ` · ${m.locName(p.locationId)}` : ''}</T>
      <T v="label" style={lining}>{[STATE[st], p.required || !p.programId ? '' : 'opțional', p.customized ? 'modificată de tine' : '', p.date !== home ? `inițial pe ${shortDate(home)}` : ''].filter(Boolean).join(' · ')}</T>
      <View style={{ marginTop: space.sm, borderTopWidth: hairline, borderTopColor: colors.divider }}>
        {free ? <MenuRow label="Editează" onPress={() => setMode('edit')} /> : null}
        {free ? <MenuRow label="Mută la altă dată" onPress={() => setMode('move')} /> : null}
        {free && p.date !== home ? <MenuRow label={`Revino la data inițială, ${shortDate(home)}`} onPress={() => run(() => moveSession(store, p, home, p.time, today), `${p.title}: din nou pe ${shortDate(home)}.`)} /> : null}
        <MenuRow label="Duplică" onPress={() => setMode('copy')} />
        {free ? <MenuRow label="Schimbă locația" onPress={() => setMode('loc')} /> : null}
        {free && (p.customized || p.fullVersion) ? <MenuRow label="Restaurează varianta originală" onPress={() => run(() => restoreSession(store, p, today), 'Varianta originală e înapoi.')} /> : null}
        <MenuRow label="Salvează în My Workouts" onPress={() => setMode('template')} />
        {free && p.agenda?.hidden ? <MenuRow label="Arată din nou în agendă" onPress={() => run(() => showInAgenda(store, p, today), 'Evenimentul e din nou în agendă.')} /> : null}
        {free ? <MenuRow label={p.status === 'skipped' ? 'Readu în plan' : 'Anulează'} hint={p.status === 'skipped' ? undefined : 'Rămâne vizibilă în plan, fără eveniment în agendă'} onPress={() => run(() => setSessionSkipped(store, p, p.status !== 'skipped', today), p.status === 'skipped' ? 'Din nou în plan.' : 'Anulată. Nu trebuie recuperată.')} /> : null}
        {free ? <MenuRow danger label="Șterge" onPress={() => setMode('delete')} /> : null}
      </View>
      {p.targetRir ? <T v="label" style={{ marginTop: space.md, ...lining }}>{p.targetRir.min}–{p.targetRir.max} repetări în rezervă</T> : null}
      {SECTIONS.map((sec) => { const xs = p.entries.filter((e) => (e.section ?? 'main') === sec.id); return xs.length ? (
        <View key={sec.id}>
          <T v="meta" style={{ marginTop: space.lg }}>{sec.id === 'main' ? mainLabel(m, p.entries) : sec.label}</T>
          {xs.map((e) => <View key={e.id} style={[kitStyles.row, { paddingVertical: space.sm }]}><Art ill={e.exerciseId ? m.byId.get(e.exerciseId)?.illustration : null} name={e.name} frame={0} width={56} /><View style={{ flex: 1 }}><T v="body">{e.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{planText(e)}{e.optional ? ' · opțional' : ''}</T></View></View>)}
        </View>
      ) : null; })}
      {p.notes ? <T v="label" style={{ marginTop: space.md, lineHeight: 20 }}>{p.notes}</T> : null}
      {mode === 'edit' ? <SessionEditor m={m} session={p} onClose={() => { setMode(null); onClose(); }} /> : null}
      {mode === 'move' ? <MoveSessionSheet m={m} p={p} onClose={() => setMode(null)} onDone={onClose} /> : null}
      {mode === 'copy' ? <PickDateSheet m={m} title={`Duplică ${p.title}`} label="Adaugă copia" time={p.time} onClose={() => setMode(null)} onPick={(x, t) => run(() => duplicateSession(store, p, x, t, today), `${p.title}: și pe ${shortDate(x)}.`)} /> : null}
      {mode === 'loc' ? <LocationSheet m={m} value={p.locationId} onClose={() => setMode(null)} onPick={(id) => { if (hasSeries(p)) setLoc(id); else run(() => editSession(store, p, { locationId: id }, 'this', today), 'Locația e schimbată.'); }} /> : null}
      {loc ? <ScopeSheet onClose={() => setLoc(null)} onPick={(x) => run(() => editSession(store, p, { locationId: loc }, x, today), 'Locația e schimbată.')} /> : null}
      {mode === 'template' ? <WorkoutForm m={m} initial={{ name: p.title, entries: p.entries, estMinutes: p.estimatedMinutes[1] }} onClose={() => { setMode(null); onClose(); }} /> : null}
      {mode === 'delete' ? (
        <BottomSheet title="Ștergi sesiunea?" onClose={() => setMode(null)} footer={<View style={{ gap: space.sm }}><Button label="Șterge" variant="danger" onPress={() => run(() => removeSession(store, p), `${p.title}: ștearsă din plan.`)} /><Button label="Păstrează" variant="ghost" onPress={() => setMode(null)} /></View>}>
          <T v="label" style={{ lineHeight: 20 }}>{p.programId ? 'Dispare din plan, din Today și din Planner. Revine dacă restaurezi programul.' : 'Dispare din plan, din Today și din Planner.'} Istoricul antrenamentelor nu se schimbă.</T>
        </BottomSheet>
      ) : null}
    </BottomSheet>
  );
}

/** Data (calendar), ora și ce se află deja acolo. */
function DateAndTime({ m, to, setTo, time, setTime, minutes, selfId }: { m: Movement; to: LocalDate; setTo: (x: LocalDate) => void; time: string | null; setTime: (x: string | null) => void; minutes: number; selfId?: ID }) {
  const tz = useProfile().timezone;
  const tasks = useTasksInRange(to, to);
  const a = time ? localToInstant(to, time, tz).getTime() : 0, b = a + minutes * 60000;
  const clash = time ? tasks.filter((t) => t.start && t.end && !['done', 'cancelled', 'skipped'].includes(t.status) && t.movementSessionId !== selfId && Date.parse(t.start) < b && Date.parse(t.end) > a) : [];
  return (
    <View>
      <T v="body" style={{ marginTop: space.sm }}>{weekdayName(to)}, {longDate(to)}</T>
      <CalendarPicker value={to} onChange={setTo} min={m.today} />
      <Field label="Ora (opțional)"><TimeField label="Ora" value={time} onChange={setTime} /></Field>
      {clash.length ? <T v="label" style={{ marginTop: space.sm, lineHeight: 20 }}>La ora asta ai și: {clash.slice(0, 3).map((t) => t.title).join(', ')}. Nu se mută nimic singur.</T> : null}
    </View>
  );
}

export function PickDateSheet({ m, title, label, time: t0 = null, minutes = 45, onPick, onClose }: { m: Movement; title: string; label: string; time?: string | null; minutes?: number; onPick: (x: LocalDate, time: string | null) => void; onClose: () => void }) {
  const [to, setTo] = useState<LocalDate>(m.today);
  const [time, setTime] = useState<string | null>(t0);
  const there = sessionsOn(m.d, to).filter((s) => sessionState(m.d, s) !== 'skipped');
  return (
    <BottomSheet title={title} onClose={onClose} footer={<Button label={`${label}, ${shortDate(to)}`} onPress={() => onPick(to, time)} />}>
      <DateAndTime m={m} to={to} setTo={setTo} time={time} setTime={setTime} minutes={minutes} />
      {there.length ? <T v="label" style={{ marginTop: space.sm }}>În ziua asta ai deja {there.map((s) => s.title).join(', ')}. Rămân amândouă.</T> : null}
    </BottomSheet>
  );
}

function MoveSessionSheet({ m, p, onClose, onDone }: { m: Movement; p: PlannedSession; onClose: () => void; onDone: () => void }) {
  const store = useStore();
  const act = useAct();
  const { d, today } = m;
  const [to, setTo] = useState<LocalDate>(p.date < today ? today : p.date);
  const [time, setTime] = useState<string | null>(p.time);
  const [all, setAll] = useState(false);
  const [solve, setSolve] = useState<'both' | 'swap'>('both');
  const shift = addedDays(p.date, to);
  const there = sessionsOn(d, to).filter((s) => s.id !== p.id && sessionState(d, s) === 'planned');
  const following = p.programId ? d.sessions.filter((x) => x.id !== p.id && x.programId === p.programId && x.date >= p.date && x.date >= today && sessionState(d, x) === 'planned').length : 0;
  const swap = there.length > 0 && solve === 'swap' && !all;
  const go = () => { onDone(); void act(() => (swap ? swapSessions(store, p, there[0], today) : moveSession(store, p, to, time, today, all)), swap ? `${p.title} și ${there[0].title} și-au schimbat zilele.` : `${p.title}: ${shortDate(to)}${time ? `, la ${time}` : ''}${all && shift ? ', cu tot ce urmează' : ''}.`); };
  return (
    <BottomSheet title="Mută sesiunea" onClose={onClose} footer={<Button label={swap ? 'Schimbă zilele' : all && shift ? `Mută ${following + 1} sesiuni` : `Mută pe ${shortDate(to)}`} onPress={go} />}>
      <DateAndTime m={m} to={to} setTo={setTo} time={time} setTime={setTime} minutes={p.estimatedMinutes[1]} selfId={p.id} />
      {there.length && !all ? (
        <View style={kitStyles.box}>
          <T v="label" style={{ color: colors.ink, lineHeight: 20 }}>În ziua asta ai deja {there.map((x) => x.title).join(', ')}.</T>
          <View style={{ marginTop: space.sm }}><Chips><Chip small label="Le păstrez pe amândouă" selected={solve === 'both'} onPress={() => setSolve('both')} /><Chip small label={`Schimbă cu ${there[0].title}`} selected={solve === 'swap'} onPress={() => setSolve('swap')} /></Chips></View>
          {solve === 'swap' ? <T v="label" style={{ fontSize: 13, marginTop: space.sm }}>{there[0].title} trece pe {shortDate(p.date)}.</T> : null}
        </View>
      ) : null}
      {following && shift ? <Toggle label="Mută la fel și ce urmează" hint={`Încă ${following} ${following === 1 ? 'sesiune' : 'sesiuni'} din program, cu ${Math.abs(shift)} ${Math.abs(shift) === 1 ? 'zi' : 'zile'} mai ${shift > 0 ? 'târziu' : 'devreme'}`} value={all} onChange={setAll} /> : null}
      <T v="label" style={{ marginTop: space.md, fontSize: 13, lineHeight: 18 }}>Evenimentul din Planner și Today se mută odată cu ea.</T>
    </BottomSheet>
  );
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[kitStyles.row, { marginTop: space.sm }]}>
      <View style={{ flex: 1 }}><T v="body">{label}</T>{hint ? <T v="label" style={{ fontSize: 13 }}>{hint}</T> : null}</View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} />
    </View>
  );
}

/* ---------- Adaugă o sesiune ---------- */

function AddSheet({ m, date, onClose }: { m: Movement; date: LocalDate; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const [fresh, setFresh] = useState(false);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState<string | null>(null);
  const [xs, setXs] = useState<ExerciseTemplate[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const loc = m.mset?.defaultLocationId ?? null;
  const save = async (d: { title: string; entries: ExerciseTemplate[]; min?: number | null; time: string | null; routineId?: ID; type?: MovementType; intensity?: Intensity | null }) => {
    const e = !d.title.trim() ? 'Dă un nume sesiunii.' : validateEntries(d.entries);
    if (e) return setErr(e);
    if (await act(() => addSession(store, { title: d.title, entries: d.entries, date, time: d.time, locationId: loc, estimatedMinutes: d.min, routineId: d.routineId, type: d.type, intensity: d.intensity }, m.today), `${d.title}: ${shortDate(date)}.`)) onClose();
  };
  const list = m.d.routines.filter((r) => !r.archived).sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || Number(!!a.category) - Number(!!b.category) || a.createdAt.localeCompare(b.createdAt));
  return (
    <BottomSheet title={`${weekdayName(date)}, ${shortDate(date)}`} onClose={onClose} footer={fresh ? <View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Adaugă în plan" onPress={() => save({ title, entries: xs, time })} /></View> : undefined}>
      {!fresh ? (
        <>
          <Field label="Ora (opțional)"><TimeField label="Ora" value={time} onChange={setTime} /></Field>
          <T v="meta" style={{ marginTop: space.lg }}>{list.length ? 'My Workouts' : 'Niciun antrenament salvat încă'}</T>
          {list.map((r) => <Pressable key={r.id} onPress={async () => { if (r.exercises.length) { const v = versionOf(r, m.byId); await save({ title: r.name, entries: v.entries, min: v.estMinutes, time, routineId: r.id, type: r.type, intensity: r.intensity }); } else { onClose(); await act(() => addPlannedOn(store, date, r.id, time), `${r.name}: ${shortDate(date)}.`); } }} accessibilityRole="button" style={kitStyles.row}><View style={{ flex: 1 }}><T v="body">{r.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{r.exercises.length ? `${r.exercises.length} exerciții` : 'activitate'}{r.estMinutes ? ` · ~${r.estMinutes} min` : ''}</T></View></Pressable>)}
          {err ? <T v="label" style={{ color: colors.warning }}>{err}</T> : null}
          <LinkBtn strong label="Construiește o sesiune nouă" onPress={() => setFresh(true)} />
        </>
      ) : (
        <>
          <Field label="Denumire"><Input value={title} onChangeText={setTitle} placeholder="ex. Glute Day" /></Field>
          <Field label="Ora (opțional)"><TimeField label="Ora" value={time} onChange={setTime} /></Field>
          <EntryEditor m={m} entries={xs} onChange={setXs} />
        </>
      )}
    </BottomSheet>
  );
}

/* ---------- Programul ---------- */

function ProgramSheet({ m, onClose, onMsg, onImport }: { m: Movement; onClose: () => void; onMsg: (x: string) => void; onImport: () => void }) {
  const store = useStore();
  const act = activeProgram(m.d);
  const [reset, setReset] = useState<TrainingProgram | null>(null);
  const act2 = useAct();
  const [setup, setSetup] = useState<TrainingProgram | null>(!act && m.d.programs.length === 1 ? m.d.programs[0] : null);
  const list = [...m.d.programs].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active'));
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); onMsg(ok); } catch (e) { onMsg((e as Error).message); } };
  return (
    <BottomSheet title="Programul" onClose={onClose}>
      {list.map((p) => (
        <View key={p.id} style={{ paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider }}>
          <T style={{ fontFamily: fonts.serif, fontSize: 23, lineHeight: 28, color: colors.ink }}>{p.name}</T>
          <T v="label" style={lining}>{p.durationWeeks} săptămâni, {p.requiredPerWeek} sesiuni principale și {p.optionalPerWeek} opțională pe săptămână</T>
          <T v="label" style={lining}>{p.status === 'active' ? `Activ, din ${longDate(p.startDate!)}` : p.status === 'paused' ? 'Oprit' : 'Încă nepornit'}</T>
          <View style={{ flexDirection: 'row', gap: space.xl, flexWrap: 'wrap' }}>
            <LinkBtn strong label={p.status === 'active' ? 'Schimbă data sau ora' : 'Pornește'} onPress={() => setSetup(p)} />
            {p.status === 'active' ? <LinkBtn label="Restaurează" onPress={() => setReset(p)} /> : null}
            <LinkBtn label="Clonează" onPress={() => run(() => cloneProgram(store, p), 'Programul a fost clonat.')} />
            {p.status === 'active' ? <LinkBtn label="Oprește" onPress={() => run(async () => { await pauseProgram(store, p, m.today); onClose(); }, 'Programul e oprit. Istoricul și sesiunile rămân; evenimentele viitoare au ieșit din agendă.')} /> : null}
          </View>
          {p.status === 'active' ? Object.values(p.progression).map((x) => <T key={x} v="label" style={{ marginTop: space.sm, lineHeight: 20 }}>{x}</T>) : null}
        </View>
      ))}
      {!list.length ? <T v="label">Niciun program încă.</T> : null}
      <LinkBtn strong label="Importă un program" onPress={onImport} />
      {reset ? (
        <BottomSheet title="Programul de la început?" onClose={() => setReset(null)} footer={<View style={{ gap: space.sm }}><Button label="Restaurează programul" disabled={!programChanges(store, reset)} onPress={() => { const p = reset; setReset(null); onClose(); void act2(() => restoreProgram(store, p, m.today), 'Programul e ca la început. Istoricul a rămas.'); }} /><Button label="Renunț" variant="ghost" onPress={() => setReset(null)} /></View>}>
          <T v="body" style={lining}>{programChanges(store, reset) ? `${programChanges(store, reset)} ${programChanges(store, reset) === 1 ? 'sesiune revine' : 'sesiuni revin'} la zilele, exercițiile și seriile din program.` : 'Toate sesiunile neîncepute sunt deja ca în program.'}</T>
          <T v="label" style={{ marginTop: space.sm, lineHeight: 20 }}>Revin și cele anulate sau șterse, împreună cu evenimentele lor din Planner. Antrenamentele făcute, istoricul și sesiunile adăugate de tine nu se schimbă.</T>
        </BottomSheet>
      ) : null}
      {setup ? <ActivateSheet m={m} p={setup} onClose={() => setSetup(null)} onDone={(x) => { onMsg(x); onClose(); }} /> : null}
    </BottomSheet>
  );
}

function ActivateSheet({ m, p, onClose, onDone }: { m: Movement; p: TrainingProgram; onClose: () => void; onDone: (x: string) => void }) {
  const store = useStore();
  const sug = p.suggestedStartDate && p.suggestedStartDate >= m.today ? p.suggestedStartDate : m.today;
  const [start, setStart] = useState<LocalDate | null>(p.startDate ?? sug);
  const old = [...(m.d.settings?.planPhases?.flatMap((x) => x.plan) ?? []), ...(m.d.settings?.plan ?? [])].map((e) => ({ e, r: m.d.routines.find((r) => r.id === e.routineId) })).filter((x) => x.r?.type === 'strength' && !x.r.archived);
  const [time, setTime] = useState<string | null>(m.d.sessions.find((s) => s.programId === p.id && !s.moved)?.time ?? old.find((x) => x.e.time)?.e.time ?? null);
  const [loc, setLoc] = useState<ID | null>(m.d.sessions.find((s) => s.programId === p.id)?.locationId ?? m.mset?.defaultLocationId ?? null);
  const [opt, setOpt] = useState(p.agendaOptional ?? true);
  const [replace, setReplace] = useState(p.replacesWeekly ?? true);
  const [err, setErr] = useState<string | null>(null);
  const first = p.weeks[0].sessions;
  return (
    <BottomSheet title="Când începi?" onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label={start ? `${p.status === 'active' ? 'Mută începutul pe' : 'Începe pe'} ${longDate(start)}` : 'Alege data'} disabled={!start} onPress={async () => { try { await activateProgram(store, p.id, { startDate: start!, time, locationId: loc, agendaOptional: opt, replacesWeekly: old.length > 0 && replace }, m.today); onDone(`Programul începe pe ${longDate(start!)}.`); } catch (e) { setErr((e as Error).message); } }} /></View>}>
      <T style={{ fontFamily: fonts.serif, fontSize: 23, lineHeight: 28, color: colors.ink }}>{p.name}</T>
      {p.activationNote ? <T v="label" style={{ lineHeight: 20, marginTop: 4 }}>{p.activationNote}</T> : null}
      <Field label="Prima zi"><DateField label="Prima zi" value={start} onChange={setStart} defaultDate={sug} emptyLabel="Altă dată" /></Field>
      {start ? <T v="label" style={{ marginTop: space.sm, lineHeight: 20, ...lining }}>Prima săptămână: {first.map((x) => `${weekdayName(addDays(start, x.dayOffset)).toLowerCase()} ${x.code}${x.required ? '' : ' (opțional)'}`).join(', ')}.</T> : null}
      <Field label="Ora în agendă (opțional)" hint="Aceeași pentru toate sesiunile; o schimbi apoi la fiecare."><TimeField label="Ora" value={time} onChange={setTime} /></Field>
      <Field label="Locația"><Chips>{(m.mset?.locations ?? []).map((l) => <Chip key={l.id} small label={l.name} selected={loc === l.id} onPress={() => setLoc(l.id)} />)}</Chips></Field>
      <Toggle label="Arată și sesiunile opționale în agendă" value={opt} onChange={setOpt} />
      {old.length ? <Toggle label={`Înlocuiește „${old[0].r!.name}” din planul săptămânal`} hint="Cât ține programul, ca să nu apară de două ori. Plimbările rămân, iar planul vechi revine la final." value={replace} onChange={setReplace} /> : null}
      {p.startDate ? <T v="label" style={{ marginTop: space.md }}>Sesiunile făcute rămân neschimbate; cele viitoare se reașază de la noua dată.</T> : null}
    </BottomSheet>
  );
}

/* ---------- Import și export ---------- */

type Pv = { kind: 'workouts'; file: WorkoutFile; pv: { added: WorkoutItem[]; existing: number } } | { kind: 'library'; file: LibraryFile; pv: LibraryPreview } | { kind: 'program'; p: ParsedProgram; state: ImportState };

export function DataSheet({ m, onClose, onActivate }: { m: Movement; onClose: () => void; onActivate: () => void }) {
  const store = useStore();
  const [pv, setPv] = useState<Pv | null>(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = (raw: string) => {
    setErr(null); setPv(null); setOk(null);
    try {
      const o = parseJson(raw);
      if (o.kind === WORKOUTS_KIND) { const file = parseWorkouts(o, store.all('exercises')); setPv({ kind: 'workouts', file, pv: previewWorkouts(store, file) }); }
      else if (o.kind === LIBRARY_KIND) { const file = parseLibrary(o, store.all('exercises').map((e) => e.id)); setPv({ kind: 'library', file, pv: previewLibrary(store, file) }); }
      else { const p = parseProgram(o, store.all('exercises')); setPv({ kind: 'program', p, state: importState(store, p.file) }); }
    } catch (e) { setErr(`${(e as Error).message} Nimic nu a fost modificat.`); }
  };
  const choose = async () => {
    try {
      const f = await pickFile('application/json,.json');
      if (!f) return;
      read(new TextDecoder('utf-8').decode(Uint8Array.from(atob(f.dataUrl.split(',')[1] ?? ''), (c) => c.charCodeAt(0))));
    } catch (e) { setErr((e as Error).message); }
  };
  const apply = async (asCopy = false) => {
    if (!pv) return;
    setBusy(true); setErr(null);
    try {
      if (pv.kind === 'workouts') { const n = await importWorkouts(store, pv.file); setOk(`${n} ${n === 1 ? 'antrenament adăugat' : 'antrenamente adăugate'} în My Workouts.`); setPv(null); }
      else if (pv.kind === 'library') { await importLibrary(store, pv.file); setOk('Biblioteca e actualizată.'); setPv(null); }
      else { const r = await importProgram(store, pv.p, m.today, { asCopy }); if (r.state === 'new') onActivate(); else { setOk('Programul e actualizat. Ce ai făcut sau modificat tu a rămas la fel.'); setPv(null); } }
    } catch (e) { setErr(`${(e as Error).message} Nimic nu a fost modificat.`); } finally { setBusy(false); }
  };
  const save = (name: string, data: unknown) => { setErr(null); if (downloadText(`${name}-${m.today}.json`, JSON.stringify(data, null, 2), 'application/json')) setOk('Fișierul a fost pregătit pentru descărcare.'); else setErr('Exportul merge din aplicația web.'); };
  const program = activeProgram(m.d) ?? m.d.programs[0];
  const unknown = pv?.kind === 'program' ? pv.p.unknownExercises : [];
  const footer = !pv ? undefined : pv.kind === 'workouts' ? <Button label={pv.pv.added.length ? `Adaugă ${pv.pv.added.length} ${pv.pv.added.length === 1 ? 'antrenament' : 'antrenamente'}` : 'Nimic nou de adăugat'} disabled={busy || !pv.pv.added.length} onPress={() => apply()} /> : pv.kind === 'library' ? <Button label={pv.pv.added.length + pv.pv.updated.length + pv.pv.newLocations.length ? 'Importă biblioteca' : 'Totul e deja la zi'} disabled={busy || !(pv.pv.added.length + pv.pv.updated.length + pv.pv.newLocations.length)} onPress={() => apply()} />
    : unknown.length ? undefined : (
      <View style={{ gap: space.sm }}>
        {pv.state === 'same' ? null : <Button label={pv.state === 'new' ? 'Importă programul' : 'Actualizează programul'} disabled={busy} onPress={() => apply()} />}
        {pv.state !== 'new' ? <Button label="Adaugă ca program separat" variant="ghost" disabled={busy} onPress={() => apply(true)} /> : null}
      </View>
    );
  return (
    <BottomSheet title="Import și export" onClose={onClose} footer={footer}>
      <T v="label" style={{ lineHeight: 20 }}>Alege fișierul JSON al unui program, al unor antrenamente sau al bibliotecii de exerciții. Vezi întâi ce conține; nimic din ce ai nu se șterge.</T>
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Alege fișierul" variant={pv ? 'ghost' : 'primary'} onPress={choose} /></View>
      {!pv ? <Field label="Sau lipește conținutul"><Input value={text} onChangeText={(v) => { setText(v); if (v.trim().startsWith('{') && v.trim().endsWith('}')) read(v); }} multiline placeholder="{ … }" style={{ minHeight: 70, fontSize: 13 }} autoCapitalize="none" /></Field> : null}
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.md, lineHeight: 20 }} accessibilityLiveRegion="polite">{err}</T> : null}
      {ok ? <StatusNote>{ok}</StatusNote> : null}
      {pv?.kind === 'program' ? (
        <View style={{ marginTop: space.xl }}>
          <T style={{ fontFamily: fonts.serif, fontSize: 24, lineHeight: 30, color: colors.ink }}>{pv.p.file.name}</T>
          <T v="body" style={lining}>{pv.p.counts.weeks} săptămâni, {pv.p.counts.sessions} sesiuni: {pv.p.counts.required} principale și {pv.p.counts.optional} opționale</T>
          <T v="label" style={{ marginTop: space.sm, lineHeight: 20 }}>{pv.state === 'same' ? 'E deja importat și nu s-a schimbat nimic.' : pv.state === 'changed' ? 'Există deja, în altă variantă. Actualizarea păstrează sesiunile făcute sau modificate de tine.' : 'După import alegi data de început.'}</T>
          {unknown.length ? <T v="label" style={{ color: colors.warning, marginTop: space.sm, lineHeight: 20 }}>Exerciții necunoscute: {unknown.join(', ')}. Importă întâi biblioteca lor.</T> : <T v="label" style={{ marginTop: space.sm }}>Toate exercițiile sunt în bibliotecă.</T>}
          {pv.p.warnings.map((w) => <T key={w} v="label" style={{ marginTop: 4 }}>{w}</T>)}
        </View>
      ) : null}
      {pv?.kind === 'workouts' ? (
        <View style={{ marginTop: space.xl }}>
          <T style={{ fontFamily: fonts.serif, fontSize: 24, lineHeight: 30, color: colors.ink }}>Antrenamente</T>
          <T v="body" style={lining}>{[`${pv.pv.added.length || 'niciunul'} ${pv.pv.added.length > 1 ? 'noi' : 'nou'}`, pv.pv.existing ? `${pv.pv.existing} ${pv.pv.existing === 1 ? 'există deja și rămâne cum e' : 'există deja și rămân cum sunt'}` : '', pv.file.errors.length ? `${pv.file.errors.length} nu se ${pv.file.errors.length === 1 ? 'poate' : 'pot'} importa` : ''].filter(Boolean).join(', ')}</T>
          {pv.pv.added.map((w) => <T key={w.id} v="label" style={{ marginTop: 4, ...lining }}>{w.name} · {w.exercises.length} {w.exercises.length === 1 ? 'exercițiu' : 'exerciții'}</T>)}
          {pv.file.errors.map((x) => <T key={x} v="label" style={{ marginTop: 6, color: colors.warning, lineHeight: 19 }}>{x}</T>)}
          {pv.file.missing.length ? <T v="label" style={{ marginTop: 6, lineHeight: 19 }}>Importă întâi biblioteca în care sunt exercițiile lipsă: {pv.file.missing.join(', ')}.</T> : null}
        </View>
      ) : null}
      {pv?.kind === 'library' ? (
        <View style={{ marginTop: space.xl }}>
          <T style={{ fontFamily: fonts.serif, fontSize: 24, lineHeight: 30, color: colors.ink }}>Biblioteca de exerciții</T>
          <T v="body" style={lining}>{pv.file.exercises.length} exerciții: {pv.pv.added.length} noi, {pv.pv.updated.length} actualizate, {pv.pv.unchanged} la fel</T>
          {pv.pv.warnings.slice(0, 6).map((w) => <T key={w} v="label" style={{ marginTop: 4 }}>{w}</T>)}
        </View>
      ) : null}
      {!pv ? (
        <View style={{ marginTop: space.xl }}>
          <T v="meta">Export</T>
          <MenuRow label="Biblioteca de exerciții" onPress={() => save('ora-movement-biblioteca', exportLibrary(m.list, m.mset))} />
          {program ? <MenuRow label={`Programul „${program.name}”`} onPress={() => save('ora-movement-program', exportProgram(program, m.d.sessions))} /> : null}
          <MenuRow label="Istoricul antrenamentelor" onPress={() => save('ora-movement-istoric', exportHistory(m.d, { profiles: m.profiles, mset: m.mset, challenges: m.challenges }))} />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  day: { flexDirection: 'row', gap: space.md, paddingTop: space.md, paddingBottom: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  mark: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.6 },
});
