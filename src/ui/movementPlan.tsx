/**
 * Movement · Plan — săptămâna pe verticală, sesiunile editabile, programul (import, pornire, export)
 * și șabloanele. Datele vin din ziua de început confirmată de tine.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { activeProgram, addPlannedOn, plannedOn, sessionLog, sessionsOn, sessionState, startSession, type SessionState } from '@/domain/movement';
import { importLibrary, parseJson, parseLibrary, planText, previewLibrary, LIBRARY_KIND, type LibraryFile, type LibraryPreview } from '@/domain/movementLibrary';
import { activateProgram, addedDays, addSession, cloneProgram, editSession, exportProgram, importProgram, importState, moveSession, parseProgram, pauseProgram, programWeekOn, removeSession, setSessionSkipped, showInAgenda, type ImportState, type ParsedProgram } from '@/domain/movementProgram';
import { exportHistory, exportLibrary } from '@/domain/movementStats';
import { addDays } from '@/domain/time';
import type { ExerciseTemplate, ID, LocalDate, PlannedSession, TrainingProgram } from '@/domain/types';
import { downloadText, pickFile } from './attachments';
import { Button, StatusNote, T } from './components';
import { longDate, rangeLabel, startOfWeek, weekdayName } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from './kit';
import { EntryEditor, ScopeSheet, SECTIONS, SessionEditor, TemplatesSheet } from './movementEditor';
import { Art, LinkBtn, LocationSheet, mStyles, shortDate, type Movement } from './movementKit';
import { MenuRow } from './movementToday';
import { PlannedRows, PlanSheet } from './movementUi';
import { TimeField } from './pickers';
import { colors, fonts, hairline, lining, space } from './theme';
import { SAGE } from './wellnessUi';

const STATE: Record<SessionState, string> = { done: 'făcută', partial: 'parțială', active: 'în desfășurare', skipped: 'omisă', planned: '' };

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
  const [sheet, setSheet] = useState<null | 'program' | 'templates' | 'weekly' | 'data'>(null);
  const [msg, setMsg] = useState<string | null>(null);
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
                <PlannedRows compact d={d} date={x} today={today} onMsg={setMsg} onStart={(p) => { void startSession(store, d, m.ctx, { entries: p.routine.exercises, name: p.routine.name, date: today, locationId: m.mset?.defaultLocationId ?? null, routineId: p.routine.id }).then(() => router.push('/movement/workout'), (e: Error) => setMsg(e.message)); }} />
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  {!ss.length && !plannedOn(d, x).length ? <T v="label" style={{ flex: 1 }}>Odihnă</T> : <View style={{ flex: 1 }} />}
                  {x >= today ? <Pressable onPress={() => setAdd(x)} accessibilityRole="button" accessibilityLabel={`Adaugă o sesiune ${weekdayName(x).toLowerCase()}, ${shortDate(x)}`} style={{ minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' }}><T v="label" style={{ fontSize: 20, lineHeight: 24 }}>+</T></Pressable> : null}
                </View>
              </View>
            </View>
          );
        })}
      </View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      <View style={mStyles.nav}>
        {([['Programul', 'program'], ['Șabloanele mele', 'templates'], ['Plan săptămânal recurent', 'weekly'], ['Import și export', 'data']] as const).map(([l, k]) => (
          <Pressable key={k} onPress={() => setSheet(k)} accessibilityRole="button" style={mStyles.navRow}><T v="body" style={{ flex: 1 }}>{l}</T><ChevronRight size={16} color={colors.faint} strokeWidth={1.4} /></Pressable>
        ))}
      </View>

      {session ? <SessionSheet m={m} p={session} onClose={() => setOpen(null)} onMsg={setMsg} /> : null}
      {add ? <AddSheet m={m} date={add} onClose={() => setAdd(null)} onMsg={setMsg} /> : null}
      {sheet === 'program' ? <ProgramSheet m={m} onClose={() => setSheet(null)} onMsg={(x) => { setOffset(0); setMsg(x); }} onImport={() => setSheet('data')} /> : null}
      {sheet === 'templates' ? <TemplatesSheet m={m} onClose={() => setSheet(null)} /> : null}
      {sheet === 'weekly' ? <PlanSheet d={d} onClose={() => setSheet(null)} /> : null}
      {sheet === 'data' ? <DataSheet m={m} onClose={() => setSheet(null)} onActivate={() => setSheet('program')} /> : null}
    </View>
  );
}

function SessionRow({ m, p, onPress }: { m: Movement; p: PlannedSession; onPress: () => void }) {
  const st = sessionState(m.d, p);
  const extra = [p.time, `${p.estimatedMinutes[1] === p.estimatedMinutes[0] ? '~' : `${p.estimatedMinutes[0]}–`}${p.estimatedMinutes[1]} min`, p.required ? '' : 'opțional', STATE[st]].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${p.title}. ${extra}`} style={[{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 }, st === 'skipped' && { opacity: 0.55 }]}>
      <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, fontSize: 20, lineHeight: 24, color: colors.ink }}>{p.title}</T><T v="label" style={{ fontSize: 13, ...lining }}>{extra}</T></View>
      <View style={[s.mark, st === 'done' ? { backgroundColor: SAGE, borderColor: SAGE } : st === 'partial' || st === 'active' ? { backgroundColor: '#D5DDCF', borderColor: SAGE } : p.required ? { borderColor: SAGE } : { borderColor: '#C9C2B4', borderStyle: 'dashed' }]} />
    </Pressable>
  );
}

/* ---------- O sesiune ---------- */

function SessionSheet({ m, p, onClose, onMsg }: { m: Movement; p: PlannedSession; onClose: () => void; onMsg: (x: string) => void }) {
  const store = useStore();
  const { d, today } = m;
  const [mode, setMode] = useState<null | 'edit' | 'move' | 'loc' | 'template'>(null);
  const [loc, setLoc] = useState<ID | null>(null);
  const st = sessionState(d, p);
  const log = sessionLog(d, p);
  const free = st === 'planned' || st === 'skipped';
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); onMsg(ok); } catch (e) { onMsg((e as Error).message); } onClose(); };
  const begin = async () => {
    try {
      if (!log && p.date > today) await moveSession(store, p, today, null, today);
      await startSession(store, d, m.ctx, { session: p, date: today, locationId: p.locationId ?? m.mset?.defaultLocationId ?? null });
      onClose(); router.push('/movement/workout');
    } catch (e) { onMsg((e as Error).message); onClose(); }
  };
  return (
    <BottomSheet title={p.title} onClose={onClose} footer={st === 'planned' || st === 'active' ? <Button label={st === 'active' ? 'Continuă' : p.date > today ? 'Mută pe azi și începe' : 'Start Workout'} onPress={begin} /> : undefined}>
      <T v="label" style={{ ...lining }}>{weekdayName(p.date)}, {longDate(p.date)}{p.time ? `, la ${p.time}` : ''}{m.locName(p.locationId) ? ` · ${m.locName(p.locationId)}` : ''}</T>
      <T v="label" style={lining}>{[STATE[st], p.required ? '' : 'opțional', p.customized ? 'modificată de tine' : ''].filter(Boolean).join(' · ')}</T>
      {p.targetRir ? <T v="label" style={lining}>{p.targetRir.min}–{p.targetRir.max} repetări în rezervă</T> : null}
      {SECTIONS.map((sec) => { const xs = p.entries.filter((e) => (e.section ?? 'main') === sec.id); return xs.length ? (
        <View key={sec.id}>
          <T v="meta" style={{ marginTop: space.lg }}>{sec.label}</T>
          {xs.map((e) => <View key={e.id} style={[kitStyles.row, { paddingVertical: space.sm }]}><Art ill={e.exerciseId ? m.byId.get(e.exerciseId)?.illustration : null} name={e.name} frame={0} width={56} /><View style={{ flex: 1 }}><T v="body">{e.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{planText(e)}{e.optional ? ' · opțional' : ''}</T></View></View>)}
        </View>
      ) : null; })}
      {p.notes ? <T v="label" style={{ marginTop: space.md, lineHeight: 20 }}>{p.notes}</T> : null}
      <View style={{ marginTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider }}>
        {free ? <MenuRow label="Editează exercițiile" onPress={() => setMode('edit')} /> : null}
        {free ? <MenuRow label="Mută pe altă dată" onPress={() => setMode('move')} /> : null}
        {free ? <MenuRow label="Schimbă locația" onPress={() => setMode('loc')} /> : null}
        {free && p.programId ? <MenuRow label={p.status === 'skipped' ? 'Readu în plan' : 'Omite sesiunea'} onPress={() => run(() => setSessionSkipped(store, p, p.status !== 'skipped', today), p.status === 'skipped' ? 'Din nou în plan.' : 'Omisă. Nu trebuie recuperată.')} /> : null}
        {free && p.agenda?.hidden ? <MenuRow label="Arată din nou în agendă" onPress={() => run(() => showInAgenda(store, p, today), 'Evenimentul e din nou în agendă.')} /> : null}
        <MenuRow label="Salvează ca șablon" onPress={() => setMode('template')} />
        {!p.programId && free ? <MenuRow label="Șterge sesiunea" onPress={() => run(() => removeSession(store, p), 'Sesiunea a fost ștearsă.')} /> : null}
      </View>
      {mode === 'edit' ? <SessionEditor m={m} session={p} onClose={() => { setMode(null); onClose(); }} onDone={onMsg} /> : null}
      {mode === 'move' ? <MoveSessionSheet m={m} p={p} onClose={() => setMode(null)} onMove={(to, t, all) => run(() => moveSession(store, p, to, t, today, all), `${p.title}: ${longDate(to)}.`)} /> : null}
      {mode === 'loc' ? <LocationSheet m={m} value={p.locationId} onClose={() => setMode(null)} onPick={(id) => { if (p.programId) setLoc(id); else void run(() => editSession(store, p, { locationId: id }, 'this', today), 'Locația e schimbată.'); }} /> : null}
      {loc ? <ScopeSheet code={p.code} onClose={() => setLoc(null)} onPick={(x) => run(() => editSession(store, p, { locationId: loc }, x, today), 'Locația e schimbată.')} /> : null}
      {mode === 'template' ? <TemplatesSheet m={m} initial={p.entries} onClose={() => setMode(null)} /> : null}
    </BottomSheet>
  );
}

function MoveSessionSheet({ m, p, onClose, onMove }: { m: Movement; p: PlannedSession; onClose: () => void; onMove: (to: LocalDate, time: string | null, following: boolean) => void }) {
  const [to, setTo] = useState<LocalDate | null>(p.date < m.today ? m.today : p.date);
  const [time, setTime] = useState<string | null>(p.time);
  const [all, setAll] = useState(false);
  const from = p.date < m.today ? m.today : p.date;
  return (
    <BottomSheet title="Mută sesiunea" onClose={onClose} footer={<Button label="Mută" disabled={!to} onPress={() => to && onMove(to, time, all)} />}>
      <Field label="Ziua"><Chips>{Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((x) => <Chip key={x} small label={`${weekdayName(x).slice(0, 3)} ${Number(x.slice(8))}`} selected={to === x} onPress={() => setTo(x)} />)}</Chips></Field>
      <Field label="Altă dată"><DateField label="Data" value={to} onChange={setTo} defaultDate={m.today} emptyLabel="Altă dată" /></Field>
      <Field label="Ora (opțional)"><TimeField label="Ora" value={time} onChange={setTime} /></Field>
      {p.programId ? <Toggle label="Mută cu același decalaj și tot ce urmează în program" value={all} onChange={setAll} /> : null}
      <T v="label" style={{ marginTop: space.md }}>Evenimentul din agendă se mută odată cu ea. Lasă, dacă poți, o zi de pauză între antrenamentele solicitante.</T>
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

function AddSheet({ m, date, onClose, onMsg }: { m: Movement; date: LocalDate; onClose: () => void; onMsg: (x: string) => void }) {
  const store = useStore();
  const [fresh, setFresh] = useState(false);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState<string | null>(null);
  const [xs, setXs] = useState<ExerciseTemplate[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const loc = m.mset?.defaultLocationId ?? null;
  const save = async (d: { title: string; entries: ExerciseTemplate[]; min?: number | null; time: string | null }) => { try { await addSession(store, { title: d.title, entries: d.entries, date, time: d.time, locationId: loc, estimatedMinutes: d.min }, m.today); onMsg(`${d.title}: ${longDate(date)}.`); onClose(); } catch (e) { setErr((e as Error).message); } };
  const list = m.d.routines.filter((r) => !r.archived);
  return (
    <BottomSheet title={`${weekdayName(date)}, ${shortDate(date)}`} onClose={onClose} footer={fresh ? <View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Adaugă în plan" onPress={() => save({ title, entries: xs, time })} /></View> : undefined}>
      {!fresh ? (
        <>
          {list.map((r) => <Pressable key={r.id} onPress={async () => { if (r.exercises.length) await save({ title: r.name, entries: r.exercises, min: r.estMinutes, time: null }); else { await addPlannedOn(store, date, r.id, null); onMsg(`${r.name}: ${longDate(date)}.`); onClose(); } }} accessibilityRole="button" style={kitStyles.row}><View style={{ flex: 1 }}><T v="body">{r.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{r.exercises.length ? `${r.exercises.length} exerciții` : 'activitate'}{r.estMinutes ? ` · ~${r.estMinutes} min` : ''}</T></View></Pressable>)}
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
            <LinkBtn label="Clonează" onPress={() => run(() => cloneProgram(store, p), 'Programul a fost clonat.')} />
            {p.status === 'active' ? <LinkBtn label="Oprește" onPress={() => run(async () => { await pauseProgram(store, p, m.today); onClose(); }, 'Programul e oprit. Istoricul și sesiunile rămân; evenimentele viitoare au ieșit din agendă.')} /> : null}
          </View>
          {p.status === 'active' ? Object.values(p.progression).map((x) => <T key={x} v="label" style={{ marginTop: space.sm, lineHeight: 20 }}>{x}</T>) : null}
        </View>
      ))}
      {!list.length ? <T v="label">Niciun program încă.</T> : null}
      <LinkBtn strong label="Importă un program" onPress={onImport} />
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

type Pv = { kind: 'library'; file: LibraryFile; pv: LibraryPreview } | { kind: 'program'; p: ParsedProgram; state: ImportState };

function DataSheet({ m, onClose, onActivate }: { m: Movement; onClose: () => void; onActivate: () => void }) {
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
      if (o.kind === LIBRARY_KIND) { const file = parseLibrary(o, store.all('exercises').map((e) => e.id)); setPv({ kind: 'library', file, pv: previewLibrary(store, file) }); }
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
      if (pv.kind === 'library') { await importLibrary(store, pv.file); setOk('Biblioteca e actualizată.'); setPv(null); }
      else { const r = await importProgram(store, pv.p, m.today, { asCopy }); if (r.state === 'new') onActivate(); else { setOk('Programul e actualizat. Ce ai făcut sau modificat tu a rămas la fel.'); setPv(null); } }
    } catch (e) { setErr(`${(e as Error).message} Nimic nu a fost modificat.`); } finally { setBusy(false); }
  };
  const save = (name: string, data: unknown) => { setErr(null); if (downloadText(`${name}-${m.today}.json`, JSON.stringify(data, null, 2), 'application/json')) setOk('Fișierul a fost pregătit pentru descărcare.'); else setErr('Exportul merge din aplicația web.'); };
  const program = activeProgram(m.d) ?? m.d.programs[0];
  const unknown = pv?.kind === 'program' ? pv.p.unknownExercises : [];
  const footer = !pv ? undefined : pv.kind === 'library' ? <Button label={pv.pv.added.length + pv.pv.updated.length + pv.pv.newLocations.length ? 'Importă biblioteca' : 'Totul e deja la zi'} disabled={busy || !(pv.pv.added.length + pv.pv.updated.length + pv.pv.newLocations.length)} onPress={() => apply()} />
    : unknown.length ? undefined : (
      <View style={{ gap: space.sm }}>
        {pv.state === 'same' ? null : <Button label={pv.state === 'new' ? 'Importă programul' : 'Actualizează programul'} disabled={busy} onPress={() => apply()} />}
        {pv.state !== 'new' ? <Button label="Adaugă ca program separat" variant="ghost" disabled={busy} onPress={() => apply(true)} /> : null}
      </View>
    );
  return (
    <BottomSheet title="Import și export" onClose={onClose} footer={footer}>
      <T v="label" style={{ lineHeight: 20 }}>Alege fișierul JSON al unui program sau al bibliotecii de exerciții. Vezi întâi ce conține; nimic din ce ai nu se șterge.</T>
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
  day: { flexDirection: 'row', gap: space.md, paddingTop: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  mark: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.6 },
});
