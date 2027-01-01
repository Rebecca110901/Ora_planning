/**
 * Piese comune Wellness: date, segmented control, calendarul săptămânii, stepper rapid
 * și indicatorul compact de pe Today.
 */
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { dayProgress as doseProgress, doseData, type DoseData } from '@/domain/dose';
import { activeWorkout, doneWorkouts, movementData, nextSession, plannedOn, sessionsOn, sessionState, type MovementData } from '@/domain/movement';
import { addDays, toLocalDate, weekday } from '@/domain/time';
import type { LocalDate } from '@/domain/types';
import { T } from './components';
import { colors, fonts, hairline, lining, radius, space } from './theme';

export const SAGE = colors.sage;
export const BEIGE = '#E6D9C3';
const TRACK = '#EFE9DE';
export const DAY_SHORT = ['Dum', 'Lun', 'Mar', 'Mie', 'Joi', 'Vin', 'Sâm'];

export function useMovementData(): MovementData {
  const routines = useCollection('workoutRoutines');
  const overrides = useCollection('planOverrides');
  const workouts = useCollection('workouts');
  const settings = useCollection('wellnessSettings');
  const programs = useCollection('trainingPrograms');
  const sessions = useCollection('plannedSessions');
  return useMemo(() => {
    const m: Record<string, unknown[]> = { workoutRoutines: routines, planOverrides: overrides, workouts, wellnessSettings: settings, trainingPrograms: programs, plannedSessions: sessions };
    return movementData((k) => m[k] ?? []);
  }, [routines, overrides, workouts, settings, programs, sessions]);
}

/** Un rând despre mișcare, pentru My life și Wellness. */
export function movementLine(d: MovementData, today: LocalDate) {
  const active = activeWorkout(d);
  if (active) return `${active.name} · în desfășurare`;
  const ss = sessionsOn(d, today).filter((x) => sessionState(d, x) !== 'skipped');
  if (ss.length) return `Azi: ${ss.map((x) => `${x.title}${sessionState(d, x) === 'done' ? ' ✓' : ''}`).join(', ')}`;
  const ps = plannedOn(d, today);
  if (ps.length) return `Azi: ${ps.map((p) => p.routine.name).join(', ')}`;
  const n = nextSession(d, today);
  return n ? `Rest day · urmează ${n.title}, ${DAY_SHORT[weekday(n.date)]} ${Number(n.date.slice(8))}` : 'Antrenamente, plan, provocări și progres';
}

export function useDoseData(): DoseData {
  const supplements = useCollection('supplements');
  const logs = useCollection('doseLogs');
  const settings = useCollection('wellnessSettings');
  return useMemo(() => {
    const m: Record<string, unknown[]> = { supplements, doseLogs: logs, wellnessSettings: settings };
    return doseData((k) => m[k] ?? []);
  }, [supplements, logs, settings]);
}

/* ---------- Segmented control ---------- */

export function Segmented<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  return (
    <View style={s.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.segItem, options.length > 3 && { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', paddingHorizontal: 6 }, on && s.segOn]}>
            <T numberOfLines={1} maxFontSizeMultiplier={options.length > 3 ? 1.15 : 1.6} style={{ fontFamily: on ? fonts.sansSemi : fonts.sans, fontSize: options.length > 3 ? 13 : 15, color: on ? colors.ink : colors.muted }}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ---------- Calendar săptămânal ---------- */

export function WeekRow({ weekStart, selected, today, onSelect, onShift, mark }: {
  weekStart: LocalDate; selected: LocalDate; today: LocalDate; onSelect: (d: LocalDate) => void; onShift: (dir: -1 | 1) => void;
  mark: (d: LocalDate) => { fill?: string; ring?: string; dot?: string; label: string };
}) {
  return (
    <View style={s.week}>
      <Pressable onPress={() => onShift(-1)} accessibilityRole="button" accessibilityLabel="Săptămâna anterioară" style={s.arrow}><ChevronLeft size={18} color={colors.muted} strokeWidth={1.5} /></Pressable>
      {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => {
        const m = mark(d);
        const sel = d === selected, isToday = d === today;
        return (
          <Pressable key={d} onPress={() => onSelect(d)} accessibilityRole="button" accessibilityState={{ selected: sel }} accessibilityLabel={`${DAY_SHORT[weekday(d)]} ${Number(d.slice(8))}${isToday ? ', azi' : ''}: ${m.label}`} style={s.day}>
            <T v="meta" style={{ fontSize: 10, color: isToday ? colors.ink : colors.muted }}>{DAY_SHORT[weekday(d)]}</T>
            <View style={[s.num, m.fill ? { backgroundColor: m.fill } : null, m.ring ? { borderWidth: 1.4, borderColor: m.ring } : null, sel && { borderWidth: 1.6, borderColor: colors.ink }]}>
              <T style={{ ...lining, fontFamily: sel || isToday ? fonts.sansSemi : fonts.sans, fontSize: 14, color: d > today && !m.ring ? colors.faint : colors.ink }}>{Number(d.slice(8))}</T>
            </View>
            <View style={[s.dot, m.dot ? { backgroundColor: m.dot } : null]} />
          </Pressable>
        );
      })}
      <Pressable onPress={() => onShift(1)} accessibilityRole="button" accessibilityLabel="Săptămâna următoare" style={s.arrow}><ChevronRight size={18} color={colors.muted} strokeWidth={1.5} /></Pressable>
    </View>
  );
}

/* ---------- Stepper rapid (greutate / repetări) ---------- */

export function QuickNumber({ value, onChange, step, label, suffix, min = 0, width = 44 }: { value: number | null | undefined; onChange: (v: number | null) => void; step: number; label: string; suffix?: string; min?: number; width?: number }) {
  const v = value ?? null;
  const set = (n: number) => onChange(Math.max(min, Math.round(n * 100) / 100));
  return (
    <View style={s.qn} accessibilityLabel={label}>
      <Pressable onPress={() => set((v ?? 0) - step)} accessibilityRole="button" accessibilityLabel={`${label} minus ${step}`} hitSlop={6} style={s.qnBtn}><Minus size={14} color={colors.ink} strokeWidth={1.8} /></Pressable>
      <TextInput
        value={v == null ? '' : String(v).replace('.', ',')}
        onChangeText={(t) => { const n = Number(t.replace(',', '.')); onChange(t.trim() === '' ? null : Number.isFinite(n) ? n : v); }}
        keyboardType="decimal-pad" selectTextOnFocus accessibilityLabel={label} placeholder="–" placeholderTextColor={colors.faint}
        style={[s.qnInput, { width }]}
      />
      {suffix ? <T v="label" style={{ fontSize: 11, marginLeft: -2 }}>{suffix}</T> : null}
      <Pressable onPress={() => set((v ?? 0) + step)} accessibilityRole="button" accessibilityLabel={`${label} plus ${step}`} hitSlop={6} style={s.qnBtn}><Plus size={14} color={colors.ink} strokeWidth={1.8} /></Pressable>
    </View>
  );
}

/* ---------- Today ---------- */

export function WellnessTodayCard() {
  const profile = useProfile();
  const md = useMovementData();
  const dd = useDoseData();
  const today = toLocalDate(new Date(), profile.timezone);
  const planned = plannedOn(md, today);
  const done = doneWorkouts(md, today);
  const active = activeWorkout(md);
  const dp = doseProgress(dd, today);
  const moveText = active ? `${active.name} în desfășurare` : done.length ? `${done.map((w) => w.name).join(', ')} ✓` : planned.length ? `${planned.map((p) => p.routine.name).join(', ')} planned` : null;
  if (!moveText && !dp.total) return null;
  return (
    <View style={s.today}>
      <T v="meta" style={{ marginBottom: 4 }}>Wellness</T>
      {moveText ? (
        <Pressable onPress={() => router.push(active ? '/movement/workout' : '/movement')} accessibilityRole="button" style={s.todayRow}>
          <T v="body" style={{ flex: 1 }}><T v="body" style={{ fontFamily: fonts.sansMedium }}>Movement</T><T v="body" style={{ color: colors.muted }}> · {moveText}</T></T>
          <ChevronRight size={16} color={colors.faint} strokeWidth={1.4} />
        </Pressable>
      ) : null}
      {dp.total ? (
        <Pressable onPress={() => router.push({ pathname: '/wellness', params: { tab: 'dose' } })} accessibilityRole="button" style={s.todayRow}>
          <T v="body" style={{ flex: 1 }}><T v="body" style={{ fontFamily: fonts.sansMedium }}>Daily Dose</T><T v="body" style={{ color: colors.muted }}> · {dp.taken === dp.total ? 'complete ✓' : `${dp.taken}/${dp.total} taken`}</T></T>
          <ChevronRight size={16} color={colors.faint} strokeWidth={1.4} />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  seg: { flexDirection: 'row', backgroundColor: TRACK, borderRadius: radius.pill, padding: 3, marginBottom: space.lg },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, borderRadius: radius.pill },
  segOn: { backgroundColor: colors.surfaceRaised, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  week: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg },
  arrow: { width: 26, height: 60, alignItems: 'center', justifyContent: 'center' },
  day: { flex: 1, alignItems: 'center', gap: 4, minHeight: 60 },
  num: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2 },
  qn: { flexDirection: 'row', alignItems: 'center', borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised },
  qnBtn: { width: 30, height: 40, alignItems: 'center', justifyContent: 'center' },
  qnInput: { ...lining, textAlign: 'center', fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink, paddingVertical: 6 } as object,
  today: { paddingVertical: space.md, borderTopWidth: hairline, borderTopColor: colors.divider },
  todayRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
});
