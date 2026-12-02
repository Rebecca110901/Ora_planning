/**
 * Piese pentru My habits: iconițe, inelul zilei, rândul de obicei (interacțiune pe tip),
 * tracker lunar, formulare obicei/rutină și lista de pași a rutinei.
 */
import {
  Apple, Ban, Bed, Bike, BookOpen, Brain, Check, Coffee, Droplet, Dumbbell, Flame, Footprints, Heart, Languages, Leaf,
  ListChecks, Moon, Music, PenLine, Pill, Salad, Smartphone, Sparkles, Sprout, Sun, Trash2,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import {
  addToHabit, confirmSuccess, createHabit, createRoutine, DAY_STATE_LABEL, dayState, deleteRoutine, HABIT_TYPE_HINT, HABIT_TYPE_LABEL, markMissed,
  routineLog, routineMinutes, todayRing, todayValue, toggleHabit, toggleRoutineStep, updateHabit, updateRoutine, validateHabit, validateRoutine,
  type DayState, type HabitDraft, type RoutineDraft,
} from '@/domain/habits';
import { daysInMonth, toLocalDate, weekday } from '@/domain/time';
import type { Habit, HabitLog, HabitType, LocalDate, Routine } from '@/domain/types';
import { newId } from '@/data/ids';
import { Button, T } from './components';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles, ProgressBar, Stepper } from './kit';
import { TimeField } from './pickers';
import { useTaskSheet } from './TaskSheet';
import { categoryColor, colors, fonts, hairline, radius, space } from './theme';

/* ---------- Iconițe și culori ---------- */

export const HABIT_ICONS: Record<string, React.ComponentType<{ size: number; color: string; strokeWidth: number }>> = {
  droplet: Droplet, book: BookOpen, dumbbell: Dumbbell, sparkles: Sparkles, brain: Brain, moon: Moon, sun: Sun, leaf: Leaf,
  heart: Heart, coffee: Coffee, ban: Ban, footprints: Footprints, pen: PenLine, music: Music, pill: Pill, bed: Bed, apple: Apple,
  languages: Languages, flame: Flame, sprout: Sprout, bike: Bike, phone: Smartphone, salad: Salad, list: ListChecks, check: Check,
};
export const HABIT_COLORS = ['sea', 'sage', 'softBlue', 'lavender', 'dustyRose', 'warmGold', 'moss', 'clay', 'primary'];

export function HabitIcon({ h, size = 20 }: { h: Pick<Habit, 'icon' | 'color'>; size?: number }) {
  const I = HABIT_ICONS[h.icon] ?? Sprout;
  return (
    <View style={[styles.iconBubble, { width: size + 18, height: size + 18, borderRadius: (size + 18) / 2, backgroundColor: tint(categoryColor(h.color)) }]}>
      <I size={size} color={categoryColor(h.color)} strokeWidth={1.6} />
    </View>
  );
}

/** Nuanță foarte deschisă a unei culori hex (pentru fundaluri). */
export function tint(hex: string, a = 0.16) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const mix = (c: number) => Math.round(c * a + 250 * (1 - a));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

/* ---------- Inel ---------- */

export function Ring({ done, due, size = 132 }: { done: number; due: number; size?: number }) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = due ? Math.min(1, done / due) : 0;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="progressbar" accessibilityLabel={`${done} din ${due} obiceiuri realizate azi`}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#ECE6DA" strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.primary} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - f)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      <T v="title" style={{ fontSize: 34, lineHeight: 38 }}>{done}<T v="heading" style={{ color: colors.muted, fontSize: 22 }}>/{due}</T></T>
      <T v="meta" style={{ marginTop: 2 }}>azi</T>
    </View>
  );
}

/* ---------- Rândul unui obicei ---------- */

function useRun() {
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<ActionLogEntry | unknown>, msg?: string) => {
    try {
      const r = await fn();
      if (msg) notify(msg, r && typeof r === 'object' && 'changes' in r ? (r as ActionLogEntry).id : undefined);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
}
export { useRun as useHabitRun };

export function HabitRow({ h, date, today, logs, onOpen, onRoutine }: { h: Habit; date: LocalDate; today: LocalDate; logs: HabitLog[]; onOpen: () => void; onRoutine: (r: Routine) => void }) {
  const store = useStore();
  const run = useRun();
  const st = dayState(h, date, logs, today);
  const tv = todayValue(h, logs, date);
  const color = categoryColor(h.color);
  const done = st === 'done';
  const routine = h.routineId ? store.get('routines', h.routineId) : undefined;

  let action: React.ReactNode = null;
  if (h.type === 'quantity' || h.type === 'duration') {
    const step = h.quickAdd ?? (h.type === 'duration' ? 5 : 1);
    action = (
      <Pressable onPress={() => run(() => addToHabit(store, h, date, step))} accessibilityRole="button" accessibilityLabel={`Adaugă ${step} ${h.unit ?? (h.type === 'duration' ? 'minute' : '')} la ${h.title}`} style={[styles.pill, { borderColor: color }]}>
        <T v="label" style={{ color: colors.ink, fontFamily: fonts.sansSemi }}>+{step}{h.unit ? ` ${h.unit}` : h.type === 'duration' ? ' min' : ''}</T>
      </Pressable>
    );
  } else if (h.type === 'limit') {
    action = (
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Pressable onPress={() => run(() => addToHabit(store, h, date, 1))} accessibilityRole="button" accessibilityLabel={`Încă una: ${h.title}`} style={[styles.pill, { borderColor: color }]}>
          <T v="label" style={{ color: colors.ink, fontFamily: fonts.sansSemi }}>+1</T>
        </Pressable>
        {st !== 'done' && st !== 'missed' ? (
          <Pressable onPress={() => run(() => confirmSuccess(store, h, date), 'Zi reușită.')} accessibilityRole="button" accessibilityLabel={`Confirm ziua reușită: ${h.title}`} style={[styles.pill, { borderColor: color }]}>
            <Check size={16} color={colors.ink} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>
    );
  } else if (h.type === 'quit') {
    action = st === 'done' || st === 'missed' ? (
      <T v="label" style={{ color: done ? colors.primary : colors.warning }}>{done ? 'Zi fără ✓' : 'Alunecare'}</T>
    ) : (
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Pressable onPress={() => run(() => confirmSuccess(store, h, date), 'Zi fără — bravo.')} accessibilityRole="button" accessibilityLabel={`Confirm o zi fără: ${h.title}`} style={[styles.pill, { borderColor: color }]}>
          <T v="label" style={{ color: colors.ink, fontFamily: fonts.sansSemi }}>Zi fără</T>
        </Pressable>
        <Pressable onPress={() => run(() => markMissed(store, h, date), 'Notat. Mâine e o zi nouă.')} accessibilityRole="button" accessibilityLabel={`Am alunecat: ${h.title}`} style={styles.pillGhost}>
          <T v="label">Am alunecat</T>
        </Pressable>
      </View>
    );
  } else if (h.type === 'routine' && routine) {
    action = (
      <Pressable onPress={() => onRoutine(routine)} accessibilityRole="button" accessibilityLabel={`Deschide rutina ${routine.title}`} style={[styles.pill, { borderColor: color }, done && { backgroundColor: color }]}>
        <T v="label" style={{ color: done ? colors.onPrimary : colors.ink, fontFamily: fonts.sansSemi }}>{done ? 'Gata' : 'Pași'}</T>
      </Pressable>
    );
  } else {
    action = (
      <Pressable onPress={() => run(() => toggleHabit(store, h, date))} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={h.title} style={[styles.check, { borderColor: color }, done && { backgroundColor: color }]}>
        {done ? <Check size={18} color={colors.onPrimary} strokeWidth={2.4} /> : null}
      </Pressable>
    );
  }

  const meta: string[] = [];
  if (tv.label) meta.push(tv.label);
  if (h.frequency.kind === 'per_week') meta.push(`de ${h.frequency.times} ori pe săptămână`);
  if (st === 'paused') meta.push('pe pauză');
  if (st === 'not_scheduled' && h.frequency.kind !== 'per_week') meta.push('nu e programat azi');

  return (
    <View style={[kitStyles.row, st === 'paused' && { opacity: 0.55 }]}>
      <Pressable onPress={onOpen} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flex: 1 }} accessibilityRole="button" accessibilityLabel={`${h.title}, ${DAY_STATE_LABEL[st]}${meta.length ? '. ' + meta.join(', ') : ''}`} accessibilityHint="Deschide istoricul și statisticile">
        <HabitIcon h={h} />
        <View style={{ flex: 1 }}>
          <T v="body" style={done ? { color: colors.muted } : undefined}>{h.title}</T>
          {meta.length ? <T v="label" style={{ fontSize: 13 }}>{meta.join(' · ')}</T> : null}
          {(h.type === 'quantity' || h.type === 'duration') && tv.target ? <View style={{ marginTop: 6 }}><ProgressBar value={tv.value / tv.target} color={color} height={4} label={`${h.title}: ${tv.label}`} /></View> : null}
        </View>
      </Pressable>
      {st === 'paused' ? null : action}
    </View>
  );
}

/* ---------- Tracker lunar ---------- */

const STATE_STYLE: Record<DayState, { bg?: string; border?: string; dashed?: boolean; text?: string }> = {
  done: {}, partial: {}, missed: { bg: '#F1DEDA', text: colors.warning }, unlogged: { border: colors.divider, dashed: true },
  pending: { border: colors.ink }, paused: { bg: '#EFEBDF' }, not_scheduled: {}, future: {}, before_start: {},
};

export function MonthTracker({ h, year, month, logs, today, weekStartsOn, onDay }: { h: Habit; year: number; month: number; logs: HabitLog[]; today: LocalDate; weekStartsOn: 0 | 1; onDay: (d: LocalDate) => void }) {
  const n = daysInMonth(year, month);
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const lead = (weekday(first) - weekStartsOn + 7) % 7;
  const color = categoryColor(h.color);
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${year}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const names = weekStartsOn === 1 ? ['L', 'M', 'M', 'J', 'V', 'S', 'D'] : ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
  return (
    <View>
      <View style={styles.weekRow}>{names.map((x, i) => <T key={i} v="meta" style={styles.wd}>{x}</T>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={styles.weekRow}>
          {cells.slice(w * 7, w * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={styles.cell} />;
            const st = dayState(h, d, logs, today);
            const s = STATE_STYLE[st];
            const bg = st === 'done' ? color : st === 'partial' ? tint(color, 0.45) : s.bg;
            const fg = st === 'done' ? colors.onPrimary : st === 'future' || st === 'before_start' || st === 'not_scheduled' ? colors.faint : s.text ?? colors.ink;
            return (
              <Pressable key={i} disabled={st === 'future' || st === 'before_start'} onPress={() => onDay(d)} accessibilityRole="button" accessibilityLabel={`${Number(d.slice(8))}: ${DAY_STATE_LABEL[st]}`} style={styles.cell}>
                <View style={[styles.dayDot, bg ? { backgroundColor: bg } : null, s.border ? { borderWidth: 1, borderColor: s.border, borderStyle: s.dashed ? 'dashed' : 'solid' } : null, d === today && { borderWidth: 1.5, borderColor: colors.ink }]}>
                  <T v="label" style={{ color: fg, fontSize: 13, fontFamily: st === 'done' ? fonts.sansSemi : fonts.sans }}>{Number(d.slice(8))}</T>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function TrackerLegend({ color }: { color: string }) {
  const items: { label: string; style: object }[] = [
    { label: 'realizat', style: { backgroundColor: color } },
    { label: 'parțial', style: { backgroundColor: tint(color, 0.45) } },
    { label: 'nerealizat', style: { backgroundColor: '#F1DEDA' } },
    { label: 'neînregistrat', style: { borderWidth: 1, borderColor: colors.divider, borderStyle: 'dashed' } },
    { label: 'pauză', style: { backgroundColor: '#EFEBDF' } },
    { label: 'viitor', style: { borderWidth: 1, borderColor: 'transparent' } },
  ];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.sm }}>
      {items.map((x) => (
        <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={[{ width: 12, height: 12, borderRadius: 6 }, x.style]} />
          <T v="label" style={{ fontSize: 12 }}>{x.label}</T>
        </View>
      ))}
    </View>
  );
}

/* ---------- Pașii unei rutine ---------- */

export function RoutineSteps({ r, date }: { r: Routine; date: LocalDate }) {
  const store = useStore();
  const run = useRun();
  useCollection('routineLogs');
  const log = routineLog(store, r.id, date);
  const done = new Set(log?.doneStepIds ?? []);
  const total = routineMinutes(r);
  const habits = useCollection('habits');
  return (
    <View>
      <T v="label" style={{ marginBottom: space.sm }}>{done.size} din {r.steps.length} pași · {total} min{log?.completedAt ? ' · finalizată' : ''}</T>
      <ProgressBar value={r.steps.length ? done.size / r.steps.length : null} label={`Progres ${r.title}`} />
      {r.steps.map((s) => {
        const on = done.has(s.id);
        const hb = s.habitId ? habits.find((x) => x.id === s.habitId) : undefined;
        return (
          <Pressable key={s.id} onPress={() => run(() => toggleRoutineStep(store, store.get('routines', r.id)!, date, s.id), on ? undefined : done.size + 1 === r.steps.length ? 'Rutină finalizată. Obiceiurile legate au fost actualizate.' : undefined)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${s.title}, ${s.minutes} minute`} style={kitStyles.row}>
            <View style={[styles.check, { width: 28, height: 28, borderColor: colors.primary }, on && { backgroundColor: colors.primary }]}>
              {on ? <Check size={15} color={colors.onPrimary} strokeWidth={2.4} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <T v="body" style={on ? { color: colors.muted, textDecorationLine: 'line-through' } : undefined}>{s.title}</T>
              {hb ? <T v="label" style={{ fontSize: 12 }}>→ {hb.title}</T> : null}
            </View>
            <T v="label">{s.minutes} min</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function RoutineRunner({ r, date, onClose, onEdit }: { r: Routine; date: LocalDate; onClose: () => void; onEdit: () => void }) {
  return (
    <BottomSheet title={r.title} onClose={onClose} footer={<View style={{ flexDirection: 'row', gap: space.sm }}><Button label="Editează rutina" variant="ghost" onPress={onEdit} /><Button label="Gata" onPress={onClose} /></View>}>
      <RoutineSteps r={r} date={date} />
    </BottomSheet>
  );
}

/* ---------- Formular obicei ---------- */

const WD_LABEL = ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'];
const WD_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function HabitForm({ habit, onClose, initialTitle, initialDescription, onCreated }: { habit?: Habit; onClose: () => void; initialTitle?: string; initialDescription?: string; onCreated?: (h: Habit) => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const goals = useCollection('goals').filter((g) => !g.deletedAt && (g.status === 'active' || g.id === habit?.goalId));
  const routines = useCollection('routines').filter((r) => !r.deletedAt);
  const [d, setD] = useState<HabitDraft>(() => habit
    ? { title: habit.title, description: habit.description, type: habit.type, color: habit.color, icon: habit.icon, target: habit.target, unit: habit.unit, quickAdd: habit.quickAdd, frequency: habit.frequency, reminderTimes: habit.reminderTimes ?? (habit.reminderTime ? [habit.reminderTime] : []), goalId: habit.goalId, routineId: habit.routineId }
    : { title: initialTitle ?? '', description: initialDescription, type: 'check', color: 'sea', icon: 'sparkles', target: null, unit: null, quickAdd: null, frequency: { kind: 'daily' }, reminderTimes: [] });
  const [targetText, setTargetText] = useState(habit?.target != null ? String(habit.target) : '');
  const [quickText, setQuickText] = useState(habit?.quickAdd != null ? String(habit.quickAdd) : '');
  const [newTime, setNewTime] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<HabitDraft>) => setD((x) => ({ ...x, ...p }));
  const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : null);

  const setType = (type: HabitType) => {
    const presets: Partial<Record<HabitType, Partial<HabitDraft>>> = {
      quantity: { unit: d.unit ?? 'ml', icon: d.icon === 'sparkles' ? 'droplet' : d.icon },
      duration: { unit: 'min', icon: d.icon === 'sparkles' ? 'book' : d.icon },
      frequency: { frequency: { kind: 'per_week', times: 3 }, icon: d.icon === 'sparkles' ? 'dumbbell' : d.icon },
      limit: { icon: d.icon === 'sparkles' ? 'coffee' : d.icon },
      quit: { icon: d.icon === 'sparkles' ? 'ban' : d.icon },
      routine: { icon: d.icon === 'sparkles' ? 'list' : d.icon },
    };
    set({ type, ...(type !== 'frequency' && d.frequency.kind === 'per_week' ? { frequency: { kind: 'daily' } } : {}), ...presets[type] });
    if (type === 'quantity' && !quickText) setQuickText('250');
  };

  const save = async () => {
    const draft: HabitDraft = { ...d, target: d.type === 'quantity' || d.type === 'duration' || d.type === 'limit' ? num(targetText) : null, quickAdd: d.type === 'quantity' || d.type === 'duration' ? num(quickText) : null, unit: d.type === 'duration' ? 'min' : d.unit };
    const err = validateHabit(draft);
    if (err) return setError(err);
    const today = toLocalDate(new Date(), profile.timezone);
    const ok = habit
      ? await run(() => updateHabit(store, habit, { ...draft, title: draft.title.trim() }), 'Salvat.')
      : await run(async () => { const h = await createHabit(store, draft, today); onCreated?.(h); return h; }, 'Obicei creat.');
    if (ok) onClose();
  };

  return (
    <BottomSheet title={habit ? 'Editează obiceiul' : 'Obicei nou'} onClose={onClose} footer={<Button label={habit ? 'Salvează' : 'Creează'} onPress={save} />}>
      <Field label="Nume" error={error}>
        <Input value={d.title} onChangeText={(title) => set({ title })} placeholder="ex. Hidratare" maxLength={80} autoFocus={!habit} accessibilityLabel="Numele obiceiului" />
      </Field>
      <Field label="Tip" hint={HABIT_TYPE_HINT[d.type]}>
        <Chips>{(Object.keys(HABIT_TYPE_LABEL) as HabitType[]).map((t) => <Chip key={t} small label={HABIT_TYPE_LABEL[t]} selected={d.type === t} onPress={() => setType(t)} />)}</Chips>
      </Field>
      {d.type === 'quantity' ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><Field label="Ținta zilnică"><Input value={targetText} onChangeText={setTargetText} keyboardType="decimal-pad" placeholder="2000" accessibilityLabel="Ținta zilnică" /></Field></View>
          <View style={{ flex: 1 }}><Field label="Unitate"><Input value={d.unit ?? ''} onChangeText={(unit) => set({ unit })} placeholder="ml" maxLength={12} accessibilityLabel="Unitatea" /></Field></View>
          <View style={{ flex: 1 }}><Field label="Buton rapid"><Input value={quickText} onChangeText={setQuickText} keyboardType="decimal-pad" placeholder="250" accessibilityLabel="Pasul butonului rapid" /></Field></View>
        </View>
      ) : null}
      {d.type === 'duration' ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><Field label="Minute pe zi"><Input value={targetText} onChangeText={setTargetText} keyboardType="number-pad" placeholder="30" accessibilityLabel="Minute pe zi" /></Field></View>
          <View style={{ flex: 1 }}><Field label="Buton rapid (min)"><Input value={quickText} onChangeText={setQuickText} keyboardType="number-pad" placeholder="5" accessibilityLabel="Minute la o apăsare" /></Field></View>
        </View>
      ) : null}
      {d.type === 'limit' ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><Field label="Maxim pe zi"><Input value={targetText} onChangeText={setTargetText} keyboardType="number-pad" placeholder="2" accessibilityLabel="Maxim pe zi" /></Field></View>
          <View style={{ flex: 1 }}><Field label="Unitate"><Input value={d.unit ?? ''} onChangeText={(unit) => set({ unit })} placeholder="cești" maxLength={12} accessibilityLabel="Unitatea" /></Field></View>
        </View>
      ) : null}
      {d.type === 'routine' ? (
        <Field label="Rutina legată" hint={routines.length ? undefined : 'Creează întâi o rutină din My habits.'}>
          <Chips>{routines.map((r) => <Chip key={r.id} label={r.title} selected={d.routineId === r.id} onPress={() => set({ routineId: r.id })} />)}</Chips>
        </Field>
      ) : null}

      <Field label="Frecvență">
        {d.type === 'frequency' ? (
          <Stepper value={d.frequency.kind === 'per_week' ? d.frequency.times : 3} onChange={(times) => set({ frequency: { kind: 'per_week', times } })} min={1} max={7} label="ori pe săptămână" suffix=" / săpt." />
        ) : (
          <>
            <Chips>
              <Chip label="Zilnic" selected={d.frequency.kind === 'daily'} onPress={() => set({ frequency: { kind: 'daily' } })} />
              <Chip label="Anumite zile" selected={d.frequency.kind === 'weekdays'} onPress={() => set({ frequency: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } })} />
            </Chips>
            {d.frequency.kind === 'weekdays' ? (
              <View style={{ marginTop: space.sm }}>
                <Chips>{WD_ORDER.map((w) => {
                  const days = d.frequency.kind === 'weekdays' ? d.frequency.days : [];
                  const on = days.includes(w);
                  return <Chip key={w} small label={WD_LABEL[w]} selected={on} onPress={() => set({ frequency: { kind: 'weekdays', days: on ? days.filter((x) => x !== w) : [...days, w].sort() } })} />;
                })}</Chips>
              </View>
            ) : null}
          </>
        )}
      </Field>

      <Field label="Culoare și simbol">
        <Chips>{HABIT_COLORS.map((c) => (
          <Pressable key={c} onPress={() => set({ color: c })} accessibilityRole="radio" accessibilityState={{ checked: d.color === c }} accessibilityLabel={`Culoarea ${c}`} style={[styles.swatch, { backgroundColor: categoryColor(c) }, d.color === c && styles.swatchOn]} />
        ))}</Chips>
        <View style={{ height: space.sm }} />
        <Chips>{Object.entries(HABIT_ICONS).map(([k, I]) => (
          <Pressable key={k} onPress={() => set({ icon: k })} accessibilityRole="radio" accessibilityState={{ checked: d.icon === k }} accessibilityLabel={`Simbolul ${k}`} style={[styles.iconPick, d.icon === k && { borderColor: colors.ink, backgroundColor: tint(categoryColor(d.color)) }]}>
            <I size={18} color={d.icon === k ? categoryColor(d.color) : colors.muted} strokeWidth={1.6} />
          </Pressable>
        ))}</Chips>
      </Field>

      <Field label="Remindere" hint="Nu vin dacă obiceiul e deja realizat sau pe pauză. Pentru hidratare poți pune mai multe ore.">
        <Chips>
          {(d.reminderTimes ?? []).map((t) => <Chip key={t} small label={`${t} ✕`} selected onPress={() => set({ reminderTimes: (d.reminderTimes ?? []).filter((x) => x !== t) })} />)}
        </Chips>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', marginTop: space.sm }}>
          <View style={{ flex: 1 }}><TimeField value={newTime} onChange={setNewTime} label="Oră reminder" /></View>
          <Button label="Adaugă" variant="ghost" disabled={!newTime} onPress={() => { if (newTime) set({ reminderTimes: [...new Set([...(d.reminderTimes ?? []), newTime])].sort() }); setNewTime(null); }} />
        </View>
      </Field>

      {goals.length ? (
        <Field label="Servește obiectivul">
          <Chips>
            <Chip small label="Niciunul" selected={!d.goalId} onPress={() => set({ goalId: null })} />
            {goals.map((g) => <Chip key={g.id} small label={g.title} selected={d.goalId === g.id} onPress={() => set({ goalId: g.id })} />)}
          </Chips>
        </Field>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Formular rutină ---------- */

export function RoutineForm({ routine, onClose }: { routine?: Routine; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const habits = useCollection('habits').filter((h) => !h.deletedAt && !h.archived && h.type !== 'routine');
  const [d, setD] = useState<RoutineDraft>(() => routine
    ? { title: routine.title, timeOfDay: routine.timeOfDay, steps: routine.steps.map((s) => ({ ...s })), startTime: routine.startTime ?? null, weekdays: routine.weekdays ?? [0, 1, 2, 3, 4, 5, 6], reminderTime: routine.reminderTime ?? null }
    : { title: '', timeOfDay: 'morning', steps: [{ id: newId(), title: '', minutes: 5 }], startTime: null, weekdays: [0, 1, 2, 3, 4, 5, 6], reminderTime: null });
  const [error, setError] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const set = (p: Partial<RoutineDraft>) => setD((x) => ({ ...x, ...p }));
  const setStep = (i: number, p: Partial<RoutineDraft['steps'][number]>) => set({ steps: d.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  const today = toLocalDate(new Date(), profile.timezone);

  const save = async () => {
    const draft = { ...d, steps: d.steps.filter((s) => s.title.trim() || d.steps.length === 1) };
    const err = validateRoutine(draft);
    if (err) return setError(err);
    const ok = routine
      ? await run(() => updateRoutine(store, routine, draft, today, profile.timezone), 'Rutină salvată.')
      : await run(() => createRoutine(store, draft, today, profile.timezone), draft.startTime ? 'Rutină creată. Apare în planner ca un singur bloc.' : 'Rutină creată.');
    if (ok) onClose();
  };

  return (
    <BottomSheet title={routine ? 'Editează rutina' : 'Rutină nouă'} onClose={onClose} footer={<Button label={routine ? 'Salvează' : 'Creează'} onPress={save} />}>
      <Field label="Nume" error={error}>
        <Input value={d.title} onChangeText={(title) => set({ title })} placeholder="ex. Rutina de seară" maxLength={80} autoFocus={!routine} accessibilityLabel="Numele rutinei" />
      </Field>
      <Field label="Moment">
        <Chips>
          {([['morning', 'Dimineață'], ['evening', 'Seară'], ['custom', 'Personalizată']] as const).map(([v, l]) => <Chip key={v} label={l} selected={d.timeOfDay === v} onPress={() => set({ timeOfDay: v })} />)}
        </Chips>
      </Field>
      <Field label={`Pași · ${routineMinutes(d as Routine)} min în total`}>
        {d.steps.map((s, i) => {
          const hb = s.habitId ? habits.find((h) => h.id === s.habitId) : undefined;
          return (
            <View key={s.id ?? i} style={styles.stepBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <T v="label" style={{ width: 18 }}>{i + 1}.</T>
                <View style={{ flex: 1 }}><Input value={s.title} onChangeText={(title) => setStep(i, { title })} placeholder="Pas" maxLength={80} accessibilityLabel={`Pasul ${i + 1}`} /></View>
                <Pressable onPress={() => set({ steps: d.steps.filter((_, k) => k !== i) })} disabled={d.steps.length === 1} accessibilityRole="button" accessibilityLabel={`Șterge pasul ${i + 1}`} style={[kitStyles.iconBtn, d.steps.length === 1 && { opacity: 0.3 }]}>
                  <Trash2 size={16} color={colors.muted} strokeWidth={1.5} />
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
                <Stepper value={s.minutes} onChange={(minutes) => setStep(i, { minutes })} min={0} max={240} step={5} label={`minutele pasului ${i + 1}`} suffix=" min" />
                <Chip small label={hb ? `→ ${hb.title}` : 'Leagă de un obicei'} selected={!!hb} onPress={() => setLinkFor(linkFor === (s.id ?? String(i)) ? null : (s.id ?? String(i)))} />
              </View>
              {linkFor === (s.id ?? String(i)) ? (
                <View style={{ marginTop: space.sm }}>
                  <Chips>
                    <Chip small label="Niciunul" selected={!s.habitId} onPress={() => { setStep(i, { habitId: null }); setLinkFor(null); }} />
                    {habits.map((h) => <Chip key={h.id} small label={h.title} selected={s.habitId === h.id} onPress={() => { setStep(i, { habitId: h.id }); setLinkFor(null); }} />)}
                  </Chips>
                </View>
              ) : null}
            </View>
          );
        })}
        <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
          <Button label="Adaugă pas" variant="ghost" onPress={() => set({ steps: [...d.steps, { id: newId(), title: '', minutes: 5 }] })} />
        </View>
      </Field>
      <Field label="În planner" hint="Cu oră, rutina apare în Today și Planner ca un singur bloc; pașii se deschid la atingere.">
        <TimeField value={d.startTime ?? null} onChange={(startTime) => set({ startTime })} label="Ora rutinei" />
        {d.startTime ? (
          <View style={{ marginTop: space.sm }}>
            <Chips>
              <Chip small label="Fără oră" selected={false} onPress={() => set({ startTime: null })} />
              {WD_ORDER.map((w) => {
                const on = (d.weekdays ?? []).includes(w);
                return <Chip key={w} small label={WD_LABEL[w]} selected={on} onPress={() => set({ weekdays: on ? (d.weekdays ?? []).filter((x) => x !== w) : [...(d.weekdays ?? []), w].sort() })} />;
              })}
            </Chips>
          </View>
        ) : null}
      </Field>
      {!d.startTime ? (
        <Field label="Reminder (opțional)">
          <TimeField value={d.reminderTime ?? null} onChange={(reminderTime) => set({ reminderTime })} label="Ora reminderului" />
        </Field>
      ) : null}
      {routine ? (
        <View style={kitStyles.actions}>
          {confirmDel
            ? <Button label="Confirm ștergerea" variant="danger" onPress={async () => { if (await run(() => deleteRoutine(store, routine, today), 'Rutină ștearsă. Istoricul obiceiurilor rămâne.')) onClose(); }} />
            : <Button label="Șterge rutina" variant="danger" onPress={() => setConfirmDel(true)} />}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  iconBubble: { alignItems: 'center', justifyContent: 'center' },
  pill: { minHeight: 40, minWidth: 44, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.2, alignItems: 'center', justifyContent: 'center' },
  pillGhost: { minHeight: 40, paddingHorizontal: space.sm, alignItems: 'center', justifyContent: 'center' },
  check: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  weekRow: { flexDirection: 'row' },
  wd: { flex: 1, textAlign: 'center', marginBottom: 4 },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 44 },
  dayDot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 32, height: 32, borderRadius: 16 },
  swatchOn: { borderWidth: 3, borderColor: colors.surfaceRaised, outlineWidth: 2, outlineColor: colors.ink, outlineStyle: 'solid' } as object,
  iconPick: { width: 40, height: 40, borderRadius: 20, borderWidth: hairline, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  stepBox: { borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, padding: space.sm, marginBottom: space.sm, backgroundColor: colors.surface },
});

/* ---------- Rândul discret de pe Today ---------- */

/** Obiceiurile de azi, sub indicatorii din Today: bifezi sau adaugi direct; când sunt toate gata, rândul se restrânge. */
export function HabitsStrip({ today, onOpen }: { today: LocalDate; onOpen: (h?: Habit) => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const habits = useCollection('habits').filter((h) => !h.deletedAt && !h.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const logs = useCollection('habitLogs');
  const due = habits.filter((h) => todayRing([h], logs, today, profile.weekStartsOn).due > 0);
  if (!due.length) return null;
  const ring = todayRing(due, logs, today, profile.weekStartsOn);

  if (ring.done === ring.due) {
    return (
      <Pressable onPress={() => onOpen()} accessibilityRole="button" style={stripStyles.collapsed} accessibilityLabel={`Obiceiurile de azi: toate ${ring.due} gata. Deschide My habits`}>
        <Check size={16} color={colors.primary} strokeWidth={2.2} />
        <T v="label" style={{ flex: 1, color: colors.ink }}>Obiceiurile de azi: toate {ring.due} gata.</T>
        <T v="label">Vezi</T>
      </Pressable>
    );
  }

  const tap = (h: Habit) => {
    if (h.type === 'check' || h.type === 'frequency') return run(() => toggleHabit(store, h, today));
    if ((h.type === 'quantity' || h.type === 'duration') && dayState(h, today, logs, today) !== 'done') {
      const step = h.quickAdd ?? (h.type === 'duration' ? 5 : 1);
      return run(() => addToHabit(store, h, today, step), `${h.title}: +${step}${h.unit ? ' ' + h.unit : h.type === 'duration' ? ' min' : ''}`);
    }
    onOpen(h);
  };

  return (
    <View style={stripStyles.wrap}>
      <Pressable onPress={() => onOpen()} accessibilityRole="button" accessibilityLabel={`Obiceiuri: ${ring.done} din ${ring.due} azi. Deschide My habits`} style={stripStyles.summary}>
        <MiniRing value={ring.due ? ring.done / ring.due : 0} size={40} color={colors.primary}>
          <T v="label" style={{ fontSize: 12, color: colors.ink, fontFamily: fonts.sansSemi }}>{ring.done}/{ring.due}</T>
        </MiniRing>
      </Pressable>
      <View style={stripStyles.vr} />
      <View style={stripStyles.items}>
        {due.map((h) => {
          const st = dayState(h, today, logs, today);
          const done = st === 'done';
          const tv = todayValue(h, logs, today);
          const frac = done ? 1 : tv.target ? Math.min(1, tv.value / tv.target) : 0;
          const c = categoryColor(h.color);
          const I = HABIT_ICONS[h.icon] ?? Sprout;
          const hint = h.type === 'quantity' || h.type === 'duration' ? `Atinge pentru +${h.quickAdd ?? (h.type === 'duration' ? 5 : 1)}` : h.type === 'check' || h.type === 'frequency' ? 'Atinge ca să bifezi' : 'Deschide';
          return (
            <Pressable key={h.id} onPress={() => tap(h)} onLongPress={() => onOpen(h)} accessibilityRole="button"
              accessibilityLabel={`${h.title}, ${DAY_STATE_LABEL[st]}${tv.label ? ', ' + tv.label : ''}`} accessibilityHint={`${hint}. Ține apăsat pentru detalii.`} style={stripStyles.item}>
              <MiniRing value={frac} size={40} color={c}>
                <View style={[stripStyles.bubble, { backgroundColor: done ? c : tint(c) }]}>
                  {done ? <Check size={15} color={colors.onPrimary} strokeWidth={2.4} /> : <I size={15} color={c} strokeWidth={1.7} />}
                </View>
              </MiniRing>
              <T v="label" numberOfLines={1} style={[stripStyles.name, done && { color: colors.faint }]}>{h.title}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function MiniRing({ value, size, color, children }: { value: number; size: number; color: string; children: React.ReactNode }) {
  const stroke = 2.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#ECE6DA" strokeWidth={stroke} fill="none" />
        {value > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - value)} transform={`rotate(-90 ${size / 2} ${size / 2})`} /> : null}
      </Svg>
      {children}
    </View>
  );
}

const stripStyles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space.md, borderTopWidth: hairline, borderTopColor: colors.divider, gap: space.sm },
  summary: { alignItems: 'center', justifyContent: 'center', paddingTop: 0 },
  vr: { width: hairline, alignSelf: 'stretch', backgroundColor: colors.divider, marginHorizontal: 2 },
  items: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm },
  item: { width: 58, alignItems: 'center', gap: 2 },
  bubble: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 10, lineHeight: 13, color: colors.muted, maxWidth: 56, textAlign: 'center' },
  collapsed: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, borderTopWidth: hairline, borderTopColor: colors.divider },
});
