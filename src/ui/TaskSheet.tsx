/**
 * Bottom sheet pentru creare/editare activitate + mesaj de confirmare cu „Anulează” (undo).
 * Oferă alternative prin butoane pentru toate gesturile (finalizare, amânare, ștergere).
 */
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import { createTask, deleteTask, firstFreeSlot, postponeOneDay, setActualMinutes, setDone, taskToDraft, updateTask, validateDraft, ValidationError, type DraftErrors, type TaskDraft } from '@/domain/tasks';
import { convertToRecurrence, createRecurrence, deleteRecurrence, describeRule, updateRecurrence } from '@/domain/recurrence';
import { useTasksInRange } from '@/data/useTasks';
import { addDays, formatDuration, localToInstant, toLocalDate, toLocalTime, weekday } from '@/domain/time';
import type { LocalDate, RecurrenceTemplate, RepeatRule, Task } from '@/domain/types';
import { Button, T } from './components';
import { longDate, weekdayName } from './format';
import { DateOverlay, TimeField } from './pickers';
import { FocusBar, MoveSheet } from './QuickSheets';
import { activeSession, startFocus } from '@/domain/focus';
import { dependencyViolation } from '@/domain/projects';
import { RoutineSteps } from './habitsUi';
import { OverlapSheet, type OverlapRequest } from './OverlapSheet';
import { affectedFromEntry, entryDates, MODE_LABEL, overlapPairs, pendingOverlaps } from '@/domain/parallel';
import { categoryColor, colors, fonts, hairline, maxContentWidth, radius, space } from './theme';

type OpenArgs = { task: Task } | { date: LocalDate; startTime?: string | null; title?: string; description?: string };

interface SheetApi {
  open: (args: OpenArgs) => void;
  openMove: (task: Task) => void;
  notify: (message: string, undoActionId?: string) => void;
  /** Acțiuni rapide (swipe, bifă, VoiceOver) — cu mesaj și „Anulează”. */
  complete: (task: Task) => void;
  postpone: (task: Task) => void;
  /** „A little overlap.” pentru o pereche (ex. din timeline sau din detaliile activității) */
  openOverlap: (a: Task, b: Task) => void;
  /** după o modificare: întreabă despre suprapunerile noi, neconfirmate */
  checkOverlaps: (entry: ActionLogEntry | string) => void;
}

const Ctx = createContext<SheetApi | null>(null);
export const useTaskSheet = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTaskSheet în afara TaskSheetProvider');
  return c;
};

const DURATIONS = [15, 30, 45, 60, 90, 120, 180];

export function TaskSheetProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  const profile = useProfile();
  const [args, setArgs] = useState<OpenArgs | null>(null);
  const [moving, setMoving] = useState<Task | null>(null);
  const [toast, setToast] = useState<{ message: string; undo?: string } | null>(null);
  const [overlaps, setOverlaps] = useState<OverlapRequest[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string, undo?: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ message, undo });
    timer.current = setTimeout(() => setToast(null), 6000);
  }, []);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Suprapunerile noi (neconfirmate) produse de o acțiune → „A little overlap.”, câte una.
  const checkOverlaps = (entryOrId: ActionLogEntry | string) => {
    const entry = typeof entryOrId === 'string' ? store.history(30).find((x) => x.id === entryOrId) : entryOrId;
    if (!entry) return;
    const tz = profile.timezone;
    const affected = affectedFromEntry(entry);
    const found: OverlapRequest[] = [];
    for (const date of entryDates(entry, tz)) {
      for (const p of pendingOverlaps(store, date, tz, affected)) found.push({ a: p.a, b: p.b, date });
    }
    if (found.length) setOverlaps(found.slice(0, 6));
  };
  const quick = async (fn: () => Promise<ActionLogEntry>, msg: string, check = false) => {
    try {
      const e = await fn();
      notify(msg, e.id);
      if (check) checkOverlaps(e);
    } catch (err) {
      notify((err as Error).message);
    }
  };
  const api: SheetApi = {
    open: (a) => {
      // O sarcină de proiect fără zi se editează în proiect: foaia asta cere o zi și ar pune-o singură în calendar.
      const t = 'task' in a ? a.task : null;
      if (t && t.projectId && t.kind === 'task' && !t.start && !t.allDayDate && !t.recurrenceId && store.get('projects', t.projectId)) {
        router.push({ pathname: '/projects/[id]', params: { id: t.projectId, task: t.id } });
      } else setArgs(a);
    },
    openMove: setMoving,
    notify,
    complete: (t) => quick(() => setDone(store, t, t.status !== 'done'), t.status === 'done' ? 'Redeschis.' : 'Finalizat.'),
    postpone: (t) => quick(() => postponeOneDay(store, t, profile.timezone), 'Mutat pe mâine.', true),
    openOverlap: (a, b) => {
      if (!a.start || !b.start) return;
      setOverlaps([{ a, b, date: toLocalDate(a.start, profile.timezone) }]);
    },
    checkOverlaps,
  };

  return (
    <Ctx.Provider value={api}>
      {children}
      <FocusBar notify={notify} />
      {args ? <Sheet args={args} onClose={() => setArgs(null)} notify={notify} onSaved={checkOverlaps} onOverlap={api.openOverlap} /> : null}
      {moving ? <MoveSheet task={moving} onClose={() => setMoving(null)} notify={notify} onMoved={checkOverlaps} /> : null}
      {overlaps.length && !args && !moving ? (
        <OverlapSheet
          key={`${overlaps[0].a.id}|${overlaps[0].b.id}|${overlaps.length}`}
          req={overlaps[0]}
          tz={profile.timezone}
          remaining={overlaps.length - 1}
          notify={notify}
          onClose={() => setOverlaps((q) => q.slice(1))}
          onReschedule={(t) => { setOverlaps([]); setMoving(store.get('tasks', t.id) ?? t); }}
        />
      ) : null}
      {toast ? (
        <View style={styles.toastWrap} pointerEvents="box-none">
          <View style={styles.toast} accessibilityLiveRegion="polite">
            <T v="body" style={{ color: colors.onPrimary, flex: 1 }}>{toast.message}</T>
            {toast.undo ? (
              <Pressable
                accessibilityRole="button"
                onPress={async () => {
                  try {
                    await store.undo(toast.undo!);
                    notify('Anulat.');
                  } catch (e) {
                    notify((e as Error).message);
                  }
                }}
                style={styles.toastBtn}
              >
                <T v="button" style={{ color: colors.onPrimary, fontFamily: fonts.sansSemi }}>Anulează</T>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </Ctx.Provider>
  );
}

function Sheet({ args, onClose, notify, onSaved, onOverlap }: { args: OpenArgs; onClose: () => void; notify: SheetApi['notify']; onSaved: (e: ActionLogEntry | string) => void; onOverlap: (a: Task, b: Task) => void }) {
  const store = useStore();
  const profile = useProfile();
  const categories = useCollection('categories');
  const insets = useSafeAreaInsets();
  const tz = profile.timezone;
  const existing = 'task' in args ? (args.task.virtual ? args.task : store.get('tasks', args.task.id)) : undefined;
  const rec = existing?.recurrenceId ? store.get('recurrences', existing.recurrenceId) : undefined;

  const [d, setD] = useState<TaskDraft>(() =>
    existing
      ? taskToDraft(existing, tz)
      : {
          kind: 'task', title: 'date' in args ? (args.title ?? '') : '', isPriority: false, fixed: false,
          ...('date' in args && args.description ? { description: args.description } : {}),
          date: 'date' in args ? args.date : toLocalDate(new Date(), tz),
          startTime: 'date' in args ? (args.startTime ?? null) : null,
          durationMinutes: 'date' in args && args.startTime ? 60 : null,
          deadline: null,
        },
  );
  const allTasks = useTasksInRange(d.date, d.date);
  const links = useCollection('overlapLinks');
  // Suprapunerile activității deschise (după ora salvată), cu relația aleasă
  const overlapsHere = existing?.start
    ? overlapPairs(allTasks, toLocalDate(existing.start, tz), tz, links).filter((p) => p.a.id === existing.id || p.b.id === existing.id)
    : [];
  const [slotMsg, setSlotMsg] = useState<string | null>(null);
  const [scope, setScope] = useState<'one' | 'all'>('one');
  const [repeat, setRepeat] = useState<RepeatState>(() => (rec ? fromRule(rec.rule, rec.until ?? null) : { mode: 'none', weekdays: [weekday(d.date)], until: null }));
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [actual, setActual] = useState(existing?.actualMinutes != null ? String(existing.actualMinutes) : '');
  const hasActiveTimer = !!activeSession(useCollection('focusSessions'));
  const [customDur, setCustomDur] = useState(d.durationMinutes && !DURATIONS.includes(d.durationMinutes) ? String(d.durationMinutes) : '');
  const [errors, setErrors] = useState<DraftErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [depWarn, setDepWarn] = useState<string | null>(null);
  const projects = useCollection('projects').filter((p) => !p.deletedAt && (p.status === 'active' || p.status === 'paused' || p.id === d.projectId));
  const goals = useCollection('goals').filter((g) => !g.deletedAt && (g.status === 'active' || d.goalIds?.includes(g.id)));
  const set = (p: Partial<TaskDraft>) => setD((x) => ({ ...x, ...p }));

  const run = async (fn: () => Promise<ActionLogEntry | { actionId: string }>, msg: string) => {
    setBusy(true);
    try {
      const r = await fn();
      const id = 'actionId' in r ? r.actionId : r.id;
      notify(msg, id);
      onClose();
      onSaved(id);
    } catch (e) {
      if (e instanceof ValidationError) setErrors(e.errors);
      else setErrors({ title: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const save = (allowDeps = false) => {
    const draft: TaskDraft = { ...d, durationMinutes: d.startTime ? (d.durationMinutes ?? 60) : d.durationMinutes };
    const errs = validateDraft(draft);
    if (Object.keys(errs).length) return setErrors(errs);
    // O sarcină blocată nu se programează înainte de dependența ei, decât dacă o confirmi explicit.
    if (existing && !existing.virtual && draft.startTime && !allowDeps) {
      const v = dependencyViolation(existing, localToInstant(draft.date, draft.startTime, tz), store.all('tasks'), store.all('milestones'), tz);
      if (v) return setDepWarn(v);
    }
    const template: RecurrenceTemplate = {
      kind: draft.kind, title: draft.title.trim(), description: draft.description?.trim() || undefined, categoryId: draft.categoryId,
      isPriority: draft.isPriority, fixed: draft.kind === 'event' ? true : draft.fixed, startTime: draft.startTime ?? null, durationMinutes: draft.durationMinutes ?? null,
    };
    const rule = toRule(repeat, draft.date);
    if (rec && existing) {
      if (scope === 'all') {
        return run(async () => {
          const e = await updateRecurrence(store, rec, { template, rule: rule ?? rec.rule, until: repeat.until });
          if (!existing.virtual) await updateTask(store, store.get('tasks', existing.id)!, draft, tz);
          return e;
        }, 'Toată seria a fost actualizată.');
      }
      return run(() => updateTask(store, existing, draft, tz), 'Salvat doar pentru această zi.');
    }
    if (existing) {
      if (rule) return run(() => convertToRecurrence(store, existing, { rule, startDate: draft.date, until: repeat.until, timezone: tz, template }), 'Acum se repetă.');
      return run(() => updateTask(store, existing, draft, tz), 'Salvat.');
    }
    if (rule) return run(() => createRecurrence(store, { rule, startDate: draft.date, until: repeat.until, timezone: tz, template }), 'Adăugat. Se repetă ' + describeRule(rule) + '.');
    return run(() => createTask(store, draft, tz), 'Adăugat.');
  };

  const pickFreeSlot = () => {
    const minutes = d.durationMinutes ?? 60;
    const slot = firstFreeSlot(allTasks, d.date, tz, minutes, profile, new Date(), existing?.id);
    if (slot) {
      set({ startTime: slot, durationMinutes: minutes });
      setSlotMsg(`Liber de la ${slot} pentru ${formatDuration(minutes)}.`);
    } else setSlotMsg(`Nu mai e un interval liber de ${formatDuration(minutes)} în ziua aceasta.`);
  };

  const isEvent = d.kind === 'event';

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Închide" accessibilityRole="button" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap} pointerEvents="box-none">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <T v="heading">{existing ? 'Editează' : 'Activitate nouă'}</T>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Închide" style={styles.iconBtn}>
              <X size={22} color={colors.ink} strokeWidth={1.5} />
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.lg }}>
            {existing?.routineId && existing.occurrenceKey && store.get('routines', existing.routineId) ? (
              <View style={[styles.recBox, { marginBottom: space.sm }]}>
                <T v="meta" style={{ marginBottom: space.xs }}>Pașii rutinei</T>
                <RoutineSteps r={store.get('routines', existing.routineId)!} date={existing.occurrenceKey} />
              </View>
            ) : null}
            {rec ? (
              <View style={styles.recBox}>
                <T v="label" style={{ color: colors.ink }}>Se repetă {describeRule(rec.rule, rec.until)}.</T>
                <T v="label" style={{ fontSize: 13, marginTop: 2 }}>Modificările se aplică pentru:</T>
                <Segmented value={scope} onChange={(v) => setScope(v as 'one' | 'all')} options={[{ value: 'one', label: 'Doar această zi' }, { value: 'all', label: 'Toată seria' }]} />
              </View>
            ) : null}
            <Segmented
              value={d.kind}
              options={[{ value: 'task', label: 'Sarcină' }, { value: 'event', label: 'Eveniment' }]}
              onChange={(v) => set({ kind: v as Task['kind'] })}
            />
            <T v="label" style={styles.hint}>{isEvent ? 'Întâlnire sau angajament fix — nu se bifează ca realizat.' : 'Ceva de făcut — se poate bifa și replanifica.'}</T>

            <Field label="Titlu" error={errors.title}>
              <TextInput
                value={d.title}
                onChangeText={(title) => set({ title })}
                placeholder="Ex.: Recapitulare audit"
                placeholderTextColor={colors.faint}
                style={styles.input}
                autoFocus={!existing}
                maxLength={200}
                accessibilityLabel="Titlu"
              />
            </Field>

            <Field label="Ziua" error={errors.date}>
              <View style={styles.stepper}>
                <StepBtn label="Ziua anterioară" onPress={() => set({ date: addDays(d.date, -1) })} dir="l" />
                <DateOverlay value={d.date} onChange={(date) => set({ date })} label="Alege ziua">
                  <T v="body" style={{ textAlign: 'center' }}>{weekdayName(d.date)}, {longDate(d.date)}</T>
                </DateOverlay>
                <StepBtn label="Ziua următoare" onPress={() => set({ date: addDays(d.date, 1) })} dir="r" />
              </View>
            </Field>

            <Field label="Ora de început" error={errors.startTime}>
              <TimeField
                value={d.startTime ?? null}
                label="Ora de început"
                onChange={(v) => { setSlotMsg(null); set({ startTime: v, durationMinutes: v ? (d.durationMinutes ?? 60) : d.durationMinutes }); }}
              />
              <View style={[styles.chips, { marginTop: space.sm }]}>
                <Chip label="Primul interval liber" selected={false} onPress={pickFreeSlot} />
                {d.date === toLocalDate(new Date(), tz) ? (
                  <Chip label="Acum" selected={false} onPress={() => { setSlotMsg(null); const n = new Date(Math.ceil(Date.now() / 300000) * 300000); set({ startTime: toLocalTime(n, tz), durationMinutes: d.durationMinutes ?? 60 }); }} />
                ) : null}
                {!isEvent && d.startTime ? <Chip label="Fără oră" selected={false} onPress={() => { setSlotMsg(null); set({ startTime: null }); }} /> : null}
              </View>
              {slotMsg ? <T v="label" style={{ marginTop: 6, fontSize: 13 }} accessibilityLiveRegion="polite">{slotMsg}</T> : null}
              {!d.startTime && !isEvent ? <T v="label" style={{ marginTop: 6, fontSize: 13 }}>Fără oră — apare la „Fără oră” în ziua aleasă.</T> : null}
            </Field>

            <Field label="Durată" error={errors.durationMinutes}>
              <View style={styles.chips}>
                {DURATIONS.map((m) => (
                  <Chip key={m} label={formatDuration(m)} selected={d.durationMinutes === m && !customDur} onPress={() => { setCustomDur(''); set({ durationMinutes: m }); }} />
                ))}
                <TextInput
                  value={customDur}
                  onChangeText={(t) => { const v = t.replace(/\D/g, ''); setCustomDur(v); set({ durationMinutes: v ? Number(v) : null }); }}
                  placeholder="alt (min)"
                  placeholderTextColor={colors.faint}
                  inputMode="numeric"
                  style={[styles.input, { width: 96, paddingVertical: 8 }]}
                  accessibilityLabel="Durată personalizată în minute"
                />
              </View>
            </Field>

            {!rec || scope === 'all' ? (
              <Field label="Repetare">
                <View style={styles.chips}>
                  {REPEAT_MODES.filter((m) => !(rec && m.value === 'none')).map((m) => (
                    <Chip key={m.value} label={m.label} selected={repeat.mode === m.value} onPress={() => setRepeat({ ...repeat, mode: m.value })} />
                  ))}
                </View>
                {repeat.mode === 'weekly' ? (
                  <View style={[styles.chips, { marginTop: space.sm }]}>
                    {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
                      <Chip
                        key={wd}
                        label={WD_SHORT[wd]}
                        selected={repeat.weekdays.includes(wd)}
                        onPress={() => setRepeat({ ...repeat, weekdays: repeat.weekdays.includes(wd) ? repeat.weekdays.filter((x) => x !== wd) : [...repeat.weekdays, wd] })}
                      />
                    ))}
                  </View>
                ) : null}
                {repeat.mode !== 'none' ? (
                  <>
                    <T v="label" style={{ marginTop: 6, fontSize: 13 }}>
                      {toRule(repeat, d.date) ? `Se repetă ${describeRule(toRule(repeat, d.date)!, repeat.until)}.` : 'Alege cel puțin o zi.'}
                    </T>
                    <ToggleRow label="Are o dată de final" hint="Altfel se repetă fără sfârșit." value={!!repeat.until} onChange={(on) => setRepeat({ ...repeat, until: on ? addDays(d.date, 30) : null })} />
                    {repeat.until ? (
                      <View style={[styles.stepper, { marginTop: space.sm }]}>
                        <StepBtn label="Final cu o zi mai devreme" onPress={() => setRepeat({ ...repeat, until: addDays(repeat.until!, -1) })} dir="l" />
                        <DateOverlay value={repeat.until} onChange={(until) => setRepeat({ ...repeat, until })} label="Alege data de final">
                          <T v="body" style={{ textAlign: 'center' }}>până pe {longDate(repeat.until)}</T>
                        </DateOverlay>
                        <StepBtn label="Final cu o zi mai târziu" onPress={() => setRepeat({ ...repeat, until: addDays(repeat.until!, 1) })} dir="r" />
                      </View>
                    ) : null}
                  </>
                ) : null}
              </Field>
            ) : null}

            <Field label="Categorie">
              <View style={styles.chips}>
                {[...categories].sort((a, b) => a.order - b.order).filter((c) => !c.hidden || c.id === d.categoryId).map((c) => (
                  <Chip key={c.id} label={c.name} dot={categoryColor(c.color)} selected={d.categoryId === c.id} onPress={() => set({ categoryId: d.categoryId === c.id ? undefined : c.id })} />
                ))}
              </View>
            </Field>

            {projects.length ? (
              <Field label="Proiect">
                <View style={styles.chips}>
                  <Chip label="Niciunul" selected={!d.projectId} onPress={() => set({ projectId: null })} />
                  {projects.map((p) => (
                    <Chip key={p.id} label={p.title} selected={d.projectId === p.id} onPress={() => set({ projectId: d.projectId === p.id ? null : p.id })} />
                  ))}
                </View>
              </Field>
            ) : null}
            {goals.length ? (
              <Field label="Contribuie la obiectivele">
                <View style={styles.chips}>
                  {goals.map((g) => {
                    const on = !!d.goalIds?.includes(g.id);
                    return <Chip key={g.id} label={g.title} selected={on} onPress={() => set({ goalIds: on ? (d.goalIds ?? []).filter((x) => x !== g.id) : [...(d.goalIds ?? []), g.id] })} />;
                  })}
                </View>
              </Field>
            ) : null}

            <ToggleRow label="Prioritate" hint="Intră în „Priorități” de pe Today." value={d.isPriority} onChange={(isPriority) => set({ isPriority })} />
            {!isEvent ? (
              <ToggleRow label="Fixă" hint="Nu va fi mutată automat la replanificare." value={d.fixed} onChange={(fixed) => set({ fixed })} />
            ) : null}
            <ToggleRow label="Are termen-limită" hint="Termenul rămâne neschimbat când muți activitatea." value={!!d.deadline} onChange={(on) => set({ deadline: on ? d.date : null })} />
            {d.deadline ? (
              <View style={[styles.stepper, { marginTop: space.sm }]}>
                <StepBtn label="Termen cu o zi mai devreme" onPress={() => set({ deadline: addDays(d.deadline!, -1) })} dir="l" />
                <DateOverlay value={d.deadline} onChange={(deadline) => set({ deadline })} label="Alege termenul">
                  <T v="body" style={{ textAlign: 'center' }}>{weekdayName(d.deadline)}, {longDate(d.deadline)}</T>
                </DateOverlay>
                <StepBtn label="Termen cu o zi mai târziu" onPress={() => set({ deadline: addDays(d.deadline!, 1) })} dir="r" />
              </View>
            ) : null}

            <Field label="Descriere">
              <TextInput
                value={d.description ?? ''}
                onChangeText={(description) => set({ description })}
                placeholder="Opțional"
                placeholderTextColor={colors.faint}
                style={[styles.input, { minHeight: 72, textAlignVertical: 'top' }]}
                multiline
                accessibilityLabel="Descriere"
              />
            </Field>

            {existing && existing.kind === 'task' ? (
              <Field label="Durată efectivă">
                <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                  <TextInput
                    value={actual}
                    onChangeText={(v) => setActual(v.replace(/\D/g, ''))}
                    onBlur={() => {
                      const v = actual ? Number(actual) : null;
                      if (v !== (existing.actualMinutes ?? null)) {
                        setActualMinutes(store, existing, v).then((e) => notify('Durata efectivă a fost salvată.', e.id)).catch((err) => setErrors({ title: (err as Error).message }));
                      }
                    }}
                    placeholder="minute"
                    placeholderTextColor={colors.faint}
                    inputMode="numeric"
                    style={[styles.input, { width: 110 }]}
                    accessibilityLabel="Durată efectivă în minute"
                  />
                  <T v="label" style={{ flex: 1, fontSize: 13 }}>Din cronometru sau introdusă de tine. Fără valoare = necunoscută, nu zero.</T>
                </View>
                {existing.status !== 'done' && !hasActiveTimer ? (
                  <View style={{ marginTop: space.sm, alignSelf: 'flex-start' }}>
                    <Button label="Pornește cronometrul" variant="ghost" disabled={busy} onPress={() => run(() => startFocus(store, existing), 'Cronometru pornit.')} />
                  </View>
                ) : null}
              </Field>
            ) : null}

            {overlapsHere.length ? (
              <Field label="Suprapuneri">
                {overlapsHere.map((p) => {
                  const other = p.a.id === existing!.id ? p.b : p.a;
                  const label = p.mode === 'unconfirmed' ? 'Neconfirmată' : p.mode === 'nested' ? (p.relation?.primaryId === existing!.id ? 'Integrată aici' : 'În interiorul ei') : MODE_LABEL[p.mode];
                  return (
                    <Pressable
                      key={other.id}
                      onPress={() => { onClose(); onOverlap(existing!, other); }}
                      accessibilityRole="button"
                      accessibilityLabel={`${other.title}, ${label}. Schimbă`}
                      style={styles.overlapRow}
                    >
                      <View style={{ flex: 1 }}>
                        <T v="body" numberOfLines={1}>{other.title}</T>
                        <T v="label" style={{ fontSize: 13, color: p.mode === 'unconfirmed' || p.mode === 'conflict' ? colors.warning : colors.muted }}>
                          {label}{p.relation?.implicit ? ' (automat)' : ''} · {p.minutes} min împreună
                        </T>
                      </View>
                      <T v="label" style={{ color: colors.primary }}>Schimbă</T>
                    </Pressable>
                  );
                })}
              </Field>
            ) : null}

            {existing ? (
              <View style={styles.actions}>
                {existing.kind === 'task' ? (
                  <Button
                    label={existing.status === 'done' ? 'Redeschide' : 'Marchează finalizat'}
                    variant="ghost"
                    disabled={busy}
                    onPress={() => run(() => setDone(store, existing, existing.status !== 'done'), existing.status === 'done' ? 'Redeschis.' : 'Finalizat. Bravo!')}
                  />
                ) : null}
                {!existing.fixed && existing.kind === 'task' && existing.status !== 'done' ? (
                  <Button label="Amână pe mâine" variant="ghost" disabled={busy} onPress={() => run(() => postponeOneDay(store, existing, tz), 'Mutat pe mâine.')} />
                ) : null}
                {confirmDelete ? (
                  <Button label={rec ? 'Confirm: doar această zi' : 'Confirm ștergerea'} variant="danger" disabled={busy} onPress={() => run(() => deleteTask(store, existing), 'Șters.')} />
                ) : (
                  <Button label={rec ? 'Șterge doar această zi' : 'Șterge'} variant="danger" disabled={busy} onPress={() => setConfirmDelete(true)} />
                )}
                {rec ? (
                  confirmDeleteAll ? (
                    <Button label="Confirm: toată seria" variant="danger" disabled={busy} onPress={() => run(() => deleteRecurrence(store, rec.id), 'Seria a fost oprită. Ce ai finalizat rămâne în istoric.')} />
                  ) : (
                    <Button label="Șterge toată seria" variant="danger" disabled={busy} onPress={() => setConfirmDeleteAll(true)} />
                  )
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          {depWarn ? (
            <View style={[styles.recBox, { marginBottom: space.sm }]} accessibilityLiveRegion="polite">
              <T v="label" style={{ color: colors.ink }}>{depWarn}</T>
              <View style={[styles.actions, { marginTop: space.sm }]}>
                <Button label="Programează oricum" variant="ghost" onPress={() => { setDepWarn(null); save(true); }} />
                <Button label="Renunț" variant="ghost" onPress={() => setDepWarn(null)} />
              </View>
            </View>
          ) : null}
          <Button label={existing ? 'Salvează' : 'Adaugă'} onPress={() => save()} disabled={busy} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: space.lg }}>
      <T v="meta" style={{ marginBottom: space.sm }}>{label}</T>
      {children}
      {error ? <T v="label" style={{ color: colors.warning, marginTop: 4 }} accessibilityLiveRegion="polite">{error}</T> : null}
    </View>
  );
}

function Chip({ label, selected, onPress, dot }: { label: string; selected: boolean; onPress: () => void; dot?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, selected && styles.chipOn]}>
      {dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /> : null}
      <T v="label" style={{ color: selected ? colors.onPrimary : colors.ink }}>{label}</T>
    </Pressable>
  );
}

export function Segmented({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[styles.seg, on && styles.segOn]}>
            <T v="label" style={{ color: on ? colors.ink : colors.muted, fontFamily: on ? fonts.sansSemi : fonts.sans }}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

function ToggleRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1 }}>
        <T v="body">{label}</T>
        <T v="label" style={{ fontSize: 13 }}>{hint}</T>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel={label} />
    </View>
  );
}

function StepBtn({ label, onPress, dir }: { label: string; onPress: () => void; dir: 'l' | 'r' }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.iconBtn}>
      {dir === 'l' ? <ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} /> : <ChevronRight size={22} color={colors.ink} strokeWidth={1.5} />}
    </Pressable>
  );
}

/* ---------- Repetare ---------- */

type RepeatMode = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
interface RepeatState { mode: RepeatMode; weekdays: number[]; until: LocalDate | null }
const REPEAT_MODES: { value: RepeatMode; label: string }[] = [
  { value: 'none', label: 'Nu se repetă' },
  { value: 'daily', label: 'Zilnic' },
  { value: 'weekdays', label: 'Zile lucrătoare' },
  { value: 'weekly', label: 'Săptămânal' },
  { value: 'monthly', label: 'Lunar' },
];
const WD_SHORT = ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'];

function toRule(r: RepeatState, date: LocalDate): RepeatRule | null {
  if (r.mode === 'none') return null;
  if (r.mode === 'daily') return { freq: 'daily', interval: 1 };
  if (r.mode === 'weekdays') return { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] };
  if (r.mode === 'weekly') return r.weekdays.length ? { freq: 'weekly', interval: 1, weekdays: [...r.weekdays].sort() } : null;
  return { freq: 'monthly', interval: 1, monthDay: Number(date.slice(8, 10)) };
}

function fromRule(rule: RepeatRule, until: LocalDate | null): RepeatState {
  if (rule.freq === 'daily') return { mode: 'daily', weekdays: [], until };
  if (rule.freq === 'monthly') return { mode: 'monthly', weekdays: [], until };
  const wk = [...rule.weekdays].sort().join();
  return { mode: wk === '1,2,3,4,5' ? 'weekdays' : 'weekly', weekdays: rule.weekdays, until };
}

const styles = StyleSheet.create({
  recBox: { backgroundColor: colors.surfaceMilo, borderRadius: radius.md, padding: space.md, marginTop: space.sm },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(57,61,53,0.28)' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surfaceRaised, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    paddingHorizontal: space.xl, paddingTop: space.sm, maxHeight: '92%', width: '100%', maxWidth: maxContentWidth + 48, alignSelf: 'center',
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.divider, marginBottom: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hint: { marginTop: space.sm, fontSize: 13 },
  input: {
    fontFamily: fonts.sans, fontSize: 16, color: colors.ink, borderWidth: hairline, borderColor: colors.divider,
    borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: 12, backgroundColor: colors.surface,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, backgroundColor: colors.surface },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  segmented: { flexDirection: 'row', backgroundColor: '#EFEBDF', borderRadius: radius.pill, padding: 3, marginTop: space.md },
  seg: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  segOn: { backgroundColor: colors.surfaceRaised },
  overlapRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider, marginTop: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xl },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 168, alignItems: 'center', paddingHorizontal: space.lg },
  toast: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.ink, borderRadius: radius.md,
    paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: space.sm, width: '100%', maxWidth: maxContentWidth,
  },
  toastBtn: { minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center' },
});
