/**
 * Bottom sheet pentru creare/editare activitate + mesaj de confirmare cu „Anulează” (undo).
 * Oferă alternative prin butoane pentru toate gesturile (finalizare, amânare, ștergere).
 */
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import { createTask, deleteTask, firstFreeSlot, moveToDate, postponeOneDay, setActualMinutes, setDone, taskToDraft, updateTask, validateDraft, ValidationError, type DraftErrors, type TaskDraft } from '@/domain/tasks';
import { dayTypeText, workBusy, type DayCalendar } from '@/domain/dayType';
import { convertToRecurrence, createRecurrence, deleteRecurrence, describeRule, endRecurrenceFrom, occursOn, splitRecurrence, updateRecurrence } from '@/domain/recurrence';
import { useDayCalendar, useTasksInRange } from '@/data/useTasks';
import { addDays, formatDuration, localToInstant, toLocalDate, toLocalTime, weekday } from '@/domain/time';
import type { LocalDate, RecurrenceTemplate, RepeatRule, Task } from '@/domain/types';
import { Button, T } from './components';
import { longDate, weekdayName } from './format';
import { CalendarPicker } from './CalendarPicker';
import { TimeField } from './pickers';
import { FocusBar, MoveSheet } from './QuickSheets';
import { activeSession, startFocus } from '@/domain/focus';
import { dependencyViolation } from '@/domain/projects';
import { RoutineSteps } from './habitsUi';
import { OverlapSheet, type OverlapRequest } from './OverlapSheet';
import { affectedFromEntry, entryDates, MODE_LABEL, overlapPairs, pendingOverlaps } from '@/domain/parallel';
import { categoryColor, colors, fonts, hairline, maxContentWidth, radius, space } from './theme';

type OpenArgs = { task: Task } | { date: LocalDate; startTime?: string | null; durationMinutes?: number; title?: string; description?: string };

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

type Scope = 'one' | 'future' | 'all';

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
          durationMinutes: 'date' in args && args.startTime ? (args.durationMinutes ?? 60) : null,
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
  const [scope, setScope] = useState<Scope>('one');
  const [panel, setPanel] = useState<'date' | 'duration' | 'repeat' | 'until' | 'deadline' | 'move' | null>(null);
  const toggle = (p: typeof panel) => setPanel((x) => (x === p ? null : p));
  const [more, setMore] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const cal = useDayCalendar();
  const [repeatTouched, setRepeatTouched] = useState(false);
  const [repeat, setRepeatState] = useState<RepeatState>(() => (rec ? fromRule(rec.rule, rec.until ?? null) : { mode: 'none', weekdays: [weekday(d.date)], until: null }));
  const setRepeat = (r: RepeatState) => { setRepeatTouched(true); setRepeatState(r); };
  const [actual, setActual] = useState(existing?.actualMinutes != null ? String(existing.actualMinutes) : '');
  const hasActiveTimer = !!activeSession(useCollection('focusSessions'));
  const [customDur, setCustomDur] = useState(d.durationMinutes && !DURATIONS.includes(d.durationMinutes) ? String(d.durationMinutes) : '');
  const [errors, setErrors] = useState<DraftErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteScope, setDeleteScope] = useState<Scope>('one');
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
      ...(rec?.template ?? {}),
      kind: draft.kind, title: draft.title.trim(), description: draft.description?.trim() || undefined, categoryId: draft.categoryId,
      isPriority: draft.isPriority, fixed: draft.kind === 'event' ? true : draft.fixed, startTime: draft.startTime ?? null, durationMinutes: draft.durationMinutes ?? null,
    };
    // regula neatinsă rămâne exact cum era (ex. „lunar, pe 31” nu devine „pe 28” când deschizi apariția din februarie)
    const rule = rec && !repeatTouched ? rec.rule : toRule(repeat, draft.date);
    if (!rule && repeat.mode !== 'none') { setPanel('repeat'); return setErrors({ title: 'Alege cel puțin o zi pentru repetare.' }); }
    if (rule && repeat.mode !== 'none' && scope !== 'one' && !firstOn(rule, draft.date, repeat.until, cal)) { setPanel('repeat'); return setErrors({ title: 'Cu repetarea asta nu mai urmează nicio zi.' }); }
    if (rec && existing) {
      if (scope === 'future') {
        return run(async () => {
          const e = await splitRecurrence(store, rec.id, seriesKey, { template, rule: rule ?? rec.rule, until: repeat.until });
          if (!existing.virtual) await updateTask(store, store.get('tasks', existing.id)!, draft, tz);
          return e;
        }, 'Salvat de acum înainte.');
      }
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
    const slot = firstFreeSlot([...allTasks, ...workBusy(profile, d.date, cal)], d.date, tz, minutes, profile, new Date(), existing?.id);
    if (slot) {
      set({ startTime: slot, durationMinutes: minutes });
      setSlotMsg(`Liber de la ${slot} pentru ${formatDuration(minutes)}.`);
    } else setSlotMsg(`Nu mai e un interval liber de ${formatDuration(minutes)} în ziua aceasta.`);
  };

  const isEvent = d.kind === 'event';
  /** apariția din care începe „De acum înainte” */
  const seriesKey = existing?.occurrenceKey ?? d.date;
  const changeScope = (s: Scope) => {
    setScope(s);
    // „de acum înainte” și „toată seria” schimbă ora, durata și repetarea, nu ziua acestei apariții
    if (s !== 'one' && existing) set({ date: existing.start ? toLocalDate(existing.start, tz) : (existing.allDayDate ?? d.date) });
    setPanel(null);
  };
  const today = toLocalDate(new Date(), tz);
  const repeatRule = rec && !repeatTouched ? rec.rule : toRule(repeat, d.date);
  const firstDate = repeatRule && !rec ? firstOn(repeatRule, d.date, repeat.until, cal) : null;
  const category = categories.find((c) => c.id === d.categoryId);
  const moreSummary = [category?.name, d.isPriority ? 'prioritate' : '', !isEvent && d.fixed ? 'fixă' : '', d.deadline ? 'termen' : '', d.description?.trim() ? 'descriere' : '', projects.find((p) => p.id === d.projectId)?.title].filter(Boolean).join(' · ') || 'categorie, prioritate, termen, note';
  const existingDate = existing?.start ? toLocalDate(existing.start, tz) : (existing?.allDayDate ?? d.date);
  const canMove = !!existing && existing.status !== 'done' && !existing.wellnessKey;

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

          <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.lg }}>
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
                <Segmented value={scope} onChange={(v) => changeScope(v as Scope)} options={[{ value: 'one', label: 'Doar aceasta' }, { value: 'future', label: 'De acum' }, { value: 'all', label: 'Toată seria' }]} />
                <T v="label" style={{ fontSize: 12, marginTop: 6 }}>{scope === 'one' ? 'Restul seriei rămâne neschimbat.' : scope === 'future' ? `De la ${longDate(seriesKey)} înainte. Ce a fost până atunci rămâne la fel.` : 'Titlul, ora și durata se schimbă și în zilele trecute nebifate. Ce ai finalizat rămâne.'}</T>
              </View>
            ) : null}
            <Segmented
              value={d.kind}
              options={[{ value: 'task', label: 'Sarcină' }, { value: 'event', label: 'Eveniment' }]}
              onChange={(v) => set({ kind: v as Task['kind'] })}
            />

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

            {scope === 'one' ? (
              <Field label="Dată" error={errors.date}>
                <View style={styles.stepper}>
                  <StepBtn label="Ziua anterioară" onPress={() => set({ date: addDays(d.date, -1) })} dir="l" />
                  <Pressable onPress={() => toggle('date')} accessibilityRole="button" accessibilityState={{ expanded: panel === 'date' }} accessibilityLabel={`${weekdayName(d.date)}, ${longDate(d.date)}, ${dayTypeText(cal(d.date))}. Deschide calendarul`} style={styles.dateBtn}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                      <CalendarDays size={16} color={colors.primary} strokeWidth={1.5} />
                      <T v="body" numberOfLines={1}>{d.date === today ? 'Azi' : d.date === addDays(today, 1) ? 'Mâine' : weekdayName(d.date)}, {longDate(d.date).replace(/ \d{4}$/, d.date.slice(0, 4) === today.slice(0, 4) ? '' : '$&')}</T>
                    </View>
                    {!cal(d.date).working ? <T v="label" numberOfLines={1} style={{ fontSize: 12, lineHeight: 15 }}>{dayTypeText(cal(d.date))}</T> : null}
                  </Pressable>
                  <StepBtn label="Ziua următoare" onPress={() => set({ date: addDays(d.date, 1) })} dir="r" />
                </View>
                {panel === 'date' ? <CalendarPicker value={d.date} onChange={(date) => { set({ date }); setPanel(null); }} /> : null}
              </Field>
            ) : null}

            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Field label="Ora de început" error={errors.startTime}>
                  <TimeField
                    value={d.startTime ?? null}
                    label="Ora de început"
                    onChange={(v) => { setSlotMsg(null); set({ startTime: v, durationMinutes: v ? (d.durationMinutes ?? 60) : d.durationMinutes }); }}
                  />
                </Field>
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Durată" error={errors.durationMinutes}>
                  <Select label="Durată" value={d.durationMinutes ? formatDuration(d.durationMinutes) : '—'} open={panel === 'duration'} onPress={() => toggle('duration')} />
                </Field>
              </View>
            </View>
            {panel === 'duration' ? (
              <View style={[styles.chips, { marginTop: space.sm }]}>
                {DURATIONS.map((m) => (
                  <Chip key={m} label={formatDuration(m)} selected={d.durationMinutes === m && !customDur} onPress={() => { setCustomDur(''); set({ durationMinutes: m }); setPanel(null); }} />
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
            ) : null}
            <View style={[styles.chips, { marginTop: space.sm }]}>
              {d.date === today && scope === 'one' ? (
                <Chip small label="Acum" selected={false} onPress={() => { setSlotMsg(null); const n = new Date(Math.ceil(Date.now() / 300000) * 300000); set({ startTime: toLocalTime(n, tz), durationMinutes: d.durationMinutes ?? 60 }); }} />
              ) : null}
              <Chip small label="Primul interval liber" selected={false} onPress={pickFreeSlot} />
              {!isEvent ? <Chip small label="Fără oră" selected={!d.startTime} onPress={() => { setSlotMsg(null); set({ startTime: null }); }} /> : null}
            </View>
            {slotMsg ? <T v="label" style={{ marginTop: 6, fontSize: 13 }} accessibilityLiveRegion="polite">{slotMsg}</T> : null}

            {!rec || scope !== 'one' ? (
              <Field label="Repetare">
                <Select label="Repetare" value={repeatRule ? cap(describeRule(repeatRule, repeat.until)) : repeat.mode === 'none' ? 'Nu se repetă' : 'Alege zilele'} open={panel === 'repeat'} onPress={() => toggle('repeat')} />
                {panel === 'repeat' || panel === 'until' ? (
                  <View style={[styles.chips, { marginTop: space.sm }]}>
                    {REPEAT_MODES.filter((m) => !(rec && m.value === 'none')).map((m) => (
                      <Chip small key={m.value} label={m.label} selected={repeat.mode === m.value} onPress={() => setRepeat({ ...repeat, mode: m.value, weekdays: m.value === 'custom' && !repeat.weekdays.length ? [weekday(d.date)] : repeat.weekdays })} />
                    ))}
                  </View>
                ) : null}
                {(panel === 'repeat' || panel === 'until') && repeat.mode === 'custom' ? (
                  <View style={styles.week}>
                    {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
                      const on = repeat.weekdays.includes(wd);
                      return (
                        <Pressable key={wd} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={WD_LONG[wd]} onPress={() => setRepeat({ ...repeat, weekdays: on ? repeat.weekdays.filter((x) => x !== wd) : [...repeat.weekdays, wd] })} style={[styles.wd, on && styles.chipOn]}>
                          <T v="label" style={{ color: on ? colors.onPrimary : colors.ink }}>{WD_SHORT[wd]}</T>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
                {(panel === 'repeat' || panel === 'until') && repeat.mode !== 'none' ? (
                  <>
                    {repeat.mode === 'work' || repeat.mode === 'free' || repeat.mode === 'weekend' ? <T v="label" style={{ marginTop: 6, fontSize: 13 }}>{repeat.mode === 'work' ? 'Se oprește singură în weekend, de sărbătorile legale și în zilele tale libere.' : repeat.mode === 'free' ? 'Weekend, sărbători legale, concediu și zile libere.' : 'Sâmbăta și duminica în care nu lucrezi.'}</T> : null}
                    <View style={[styles.chips, { marginTop: space.sm }]}>
                      <Chip small label="Fără sfârșit" selected={!repeat.until} onPress={() => { setRepeat({ ...repeat, until: null }); setPanel('repeat'); }} />
                      <Chip small label={repeat.until ? `Până pe ${longDate(repeat.until)}` : 'Până la o dată'} selected={!!repeat.until} onPress={() => { if (!repeat.until) setRepeat({ ...repeat, until: addDays(d.date, 30) }); setPanel(panel === 'until' ? 'repeat' : 'until'); }} />
                    </View>
                    {panel === 'until' ? <CalendarPicker value={repeat.until} min={d.date} onChange={(until) => { setRepeat({ ...repeat, until }); setPanel('repeat'); }} /> : null}
                  </>
                ) : null}
                {firstDate && firstDate !== d.date ? <T v="label" style={{ marginTop: 6, fontSize: 13 }}>Prima dată: {weekdayName(firstDate).toLowerCase()}, {longDate(firstDate)}.</T> : null}
              </Field>
            ) : null}

            <Pressable onPress={() => setMore(!more)} accessibilityRole="button" accessibilityState={{ expanded: more }} accessibilityLabel={`Mai multe opțiuni: ${moreSummary}`} style={styles.moreRow}>
              <View style={{ flex: 1 }}>
                <T v="body">Mai multe opțiuni</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {category ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: categoryColor(category.color) }} /> : null}
                  <T v="label" numberOfLines={1} style={{ fontSize: 13, flexShrink: 1 }}>{moreSummary}</T>
                </View>
              </View>
              {more ? <ChevronUp size={20} color={colors.ink} strokeWidth={1.5} /> : <ChevronDown size={20} color={colors.ink} strokeWidth={1.5} />}
            </Pressable>
            {more ? (<>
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
              <View style={{ marginTop: space.sm }}>
                <Select label="Termen-limită" value={`${weekdayName(d.deadline)}, ${longDate(d.deadline)}`} open={panel === 'deadline'} onPress={() => toggle('deadline')} />
                {panel === 'deadline' ? <CalendarPicker value={d.deadline} onChange={(deadline) => { set({ deadline }); setPanel(null); }} /> : null}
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

            </>) : null}

            {overlapsHere.length ? (
              <Field label="Suprapuneri">
                {overlapsHere.map((p) => {
                  const other = p.a.id === existing!.id ? p.b : p.a;
                  const label = p.mode === 'unconfirmed' ? 'Simultane' : p.mode === 'nested' ? (p.relation?.primaryId === existing!.id ? 'Integrată aici' : 'În interiorul ei') : MODE_LABEL[p.mode];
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
                        <T v="label" style={{ fontSize: 13, color: p.mode === 'conflict' ? colors.warning : colors.muted }}>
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
                {canMove ? (
                  <>
                    <Button label={existingDate === today ? 'Mută pe mâine' : 'Mută cu o zi'} variant="ghost" disabled={busy} onPress={() => run(() => (!existing.fixed && existing.kind === 'task' ? postponeOneDay(store, existing, tz) : moveToDate(store, existing, addDays(existingDate, 1), tz)), `Mutat pe ${longDate(addDays(existingDate, 1))}.`)} />
                    <Button label="Altă dată" variant="ghost" disabled={busy} onPress={() => { toggle('move'); setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60); }} />
                  </>
                ) : null}
                {!confirmDelete ? <Button label="Șterge" variant="danger" disabled={busy} onPress={() => setConfirmDelete(true)} /> : null}
              </View>
            ) : null}
            {canMove && panel === 'move' ? <CalendarPicker value={existingDate} onChange={(date) => (date === existingDate ? setPanel(null) : run(() => moveToDate(store, existing, date, tz), `Mutat pe ${longDate(date)}.`))} /> : null}
            {existing && confirmDelete ? (
              <View style={[styles.recBox, { marginTop: space.md }]}>
                <T v="label" style={{ color: colors.ink }}>{rec ? 'Ce ștergi?' : 'Ștergi activitatea?'}</T>
                {rec ? <Segmented value={deleteScope} onChange={(v) => setDeleteScope(v as Scope)} options={[{ value: 'one', label: 'Doar aceasta' }, { value: 'future', label: 'De acum' }, { value: 'all', label: 'Toată seria' }]} /> : null}
                <View style={[styles.actions, { marginTop: space.md }]}>
                  <Button label="Confirm ștergerea" variant="danger" disabled={busy} onPress={() => (!rec || deleteScope === 'one' ? run(() => deleteTask(store, existing), 'Șters.') : deleteScope === 'future' ? run(() => endRecurrenceFrom(store, rec.id, seriesKey), 'Oprit de acum înainte. Istoricul rămâne.') : run(() => deleteRecurrence(store, rec.id), 'Seria a fost oprită. Ce ai finalizat rămâne în istoric.'))} />
                  <Button label="Renunț" variant="ghost" onPress={() => setConfirmDelete(false)} />
                </View>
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

function Chip({ label, selected, onPress, dot, small }: { label: string; selected: boolean; onPress: () => void; dot?: string; small?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} hitSlop={small ? 4 : undefined} style={[styles.chip, small && { minHeight: 36 }, selected && styles.chipOn]}>
      {dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /> : null}
      <T v="label" style={{ color: selected ? colors.onPrimary : colors.ink }}>{label}</T>
    </Pressable>
  );
}

/** Un rând care arată valoarea aleasă și își deschide opțiunile dedesubt. */
function Select({ label, value, open, onPress }: { label: string; value: string; open: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${label}: ${value}`} style={[styles.select, open && { borderColor: colors.primary }]}>
      <T v="body" numberOfLines={1} style={{ flex: 1 }}>{value}</T>
      {open ? <ChevronUp size={18} color={colors.muted} strokeWidth={1.5} /> : <ChevronDown size={18} color={colors.muted} strokeWidth={1.5} />}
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

type RepeatMode = 'none' | 'daily' | 'work' | 'weekend' | 'free' | 'weekly' | 'monthly' | 'custom';
interface RepeatState { mode: RepeatMode; weekdays: number[]; until: LocalDate | null }
const REPEAT_MODES: { value: RepeatMode; label: string }[] = [
  { value: 'none', label: 'Nu se repetă' },
  { value: 'daily', label: 'Zilnic' },
  { value: 'work', label: 'Zile lucrătoare' },
  { value: 'weekend', label: 'Weekend' },
  { value: 'free', label: 'Zile libere' },
  { value: 'weekly', label: 'Săptămânal' },
  { value: 'monthly', label: 'Lunar' },
  { value: 'custom', label: 'Alege zilele' },
];
const WD_SHORT = ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'];
const WD_LONG = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function toRule(r: RepeatState, date: LocalDate): RepeatRule | null {
  if (r.mode === 'none') return null;
  if (r.mode === 'daily') return { freq: 'daily', interval: 1 };
  if (r.mode === 'work' || r.mode === 'weekend' || r.mode === 'free') return { freq: 'daytype', interval: 1, days: r.mode };
  if (r.mode === 'weekly') return { freq: 'weekly', interval: 1, weekdays: [weekday(date)] };
  if (r.mode === 'custom') return r.weekdays.length ? { freq: 'weekly', interval: 1, weekdays: [...r.weekdays].sort() } : null;
  return { freq: 'monthly', interval: 1, monthDay: Number(date.slice(8, 10)) };
}

function fromRule(rule: RepeatRule, until: LocalDate | null): RepeatState {
  if (rule.freq === 'daily') return { mode: 'daily', weekdays: [], until };
  if (rule.freq === 'monthly') return { mode: 'monthly', weekdays: [], until };
  if (rule.freq === 'daytype') return { mode: rule.days, weekdays: [], until };
  return { mode: rule.weekdays.length === 1 ? 'weekly' : 'custom', weekdays: rule.weekdays, until };
}

/** Prima zi, de la `from` încolo, în care regula are o apariție (în următorul an). */
function firstOn(rule: RepeatRule, from: LocalDate, until: LocalDate | null, cal: DayCalendar): LocalDate | null {
  for (let i = 0, x = from; i < 370; i++, x = addDays(x, 1)) if (occursOn(rule, from, until, x, cal)) return x;
  return null;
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
  dateBtn: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  select: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 46, borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, backgroundColor: colors.surface, paddingHorizontal: space.md },
  week: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm },
  wd: { width: 40, height: 40, borderRadius: 20, borderWidth: hairline, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, marginTop: space.lg, paddingVertical: space.sm, borderTopWidth: hairline, borderBottomWidth: hairline, borderColor: colors.divider },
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
