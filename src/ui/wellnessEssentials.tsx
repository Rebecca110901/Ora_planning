/**
 * Wellness · Today's Essentials — ce ai de făcut azi pentru tine, într-un singur loc:
 * suplimentele (o atingere), apa, mișcarea, somnul; detaliile se deschid din rânduri.
 */
import { router } from 'expo-router';
import { Check, ChevronRight, Footprints, Moon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import { useTasksInRange } from '@/data/useTasks';
import { doseText, dosesOn, scheduledOn, toggleTaken, type DoseData } from '@/domain/dose';
import type { MovementData } from '@/domain/movement';
import { tasksForDay } from '@/domain/today';
import { toLocalDate } from '@/domain/time';
import { accentOf, isTreatment } from '@/domain/treatment';
import type { LocalDate, Task } from '@/domain/types';
import { fmtHours } from '@/domain/wellnessDaily';
import { T } from './components';
import { HabitPicture } from './habitArt';
import { ProgressBar } from './kit';
import { colors, fonts, hairline, lining, space } from './theme';
import { SupplementPicture } from './wellnessArt';
import { HydrationSheet, HydrationWidget, SleepSheet, useWellnessDay } from './wellnessToday';
import { movementLine, SAGE } from './wellnessUi';

const AVOID = /cafea|coffee|espresso|cappuccino|latte|ceai|lapte|lactate|iaurt|brânz|branz|magneziu/i;

/** Avertisment discret: cafea/lactate/ceai/magneziu la mai puțin de ~2 ore de fier (nu mută nimic). */
export function ironSpacingWarnings(d: DoseData, tasks: Task[], date: LocalDate, tz: string) {
  const iron = d.supplements.find((s) => s.spacing && scheduledOn(s, date));
  if (!iron) return [];
  const slot = iron.slots[0];
  const [h, m] = slot.time.split(':').map(Number);
  const { scheduled } = tasksForDay(tasks, date, tz);
  const out: string[] = [];
  for (const t of scheduled) {
    if (!t.start || !AVOID.test(t.title)) continue;
    const local = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(t.start));
    const [th, tm] = local.split(':').map(Number);
    const diff = th * 60 + tm - (h * 60 + m);
    if (Math.abs(diff) < iron.spacing!.beforeMin) out.push(`${t.title} la ${local} e la mai puțin de 2 ore de ${iron.name} (${slot.time}).`);
  }
  return out;
}

export function EssentialsTab({ dd, md, onOpen }: { dd: DoseData; md: MovementData; onOpen: (tab: 'dose') => void }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const w = useWellnessDay(today);
  const tasks = useTasksInRange(today, today);
  const [sheet, setSheet] = useState<null | 'water' | 'sleep'>(null);
  const doses = dosesOn(dd, today);
  const rest = dd.supplements.filter((x) => x.status === 'active' && !x.needsConfirmation && isTreatment(x) && x.frequency.kind !== 'daily' && today >= x.startDate && today <= x.endDate! && !doses.some((i) => i.supplement.id === x.id));
  const warnings = ironSpacingWarnings(dd, tasks, today, profile.timezone);
  return (
    <View>
      <T style={s.h}>Today’s Essentials</T>

      <T v="meta" style={s.meta}>Supplements</T>
      {doses.map((it, i) => {
        const taken = it.log?.status === 'taken';
        const a = it.supplement.accent ? accentOf(it.supplement) : SAGE;
        return (
          <Pressable key={it.key} onPress={() => toggleTaken(store, it)} style={[s.row, i > 0 && s.line]} accessibilityRole="checkbox" accessibilityState={{ checked: taken }} accessibilityLabel={`${it.supplement.name}, ${it.slot.time}`}>
            <SupplementPicture s={it.supplement} color={a} />
            <View style={{ flex: 1 }}>
              <T v="label" style={{ fontSize: 12, ...lining }}>{it.slot.time} · {doseText(it.supplement.dose, it.supplement.doseUnit)}</T>
              <T v="body" style={taken && { color: colors.muted, textDecorationLine: 'line-through' }} numberOfLines={2}>{it.supplement.name}</T>
            </View>
            <View style={[s.check, { borderColor: a }, taken && { backgroundColor: a }]}>{taken ? <Check size={15} color={colors.ink} strokeWidth={2.2} /> : null}</View>
          </Pressable>
        );
      })}
      {!doses.length ? <T v="label" style={{ fontSize: 13 }}>Niciun supliment programat azi.</T> : null}
      {rest.length ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Rest day: {rest.map((x) => x.name).join(', ')}.</T> : null}
      {warnings.map((x, i) => <T key={i} v="label" style={{ fontSize: 12, marginTop: 4, color: colors.warning }}>{x}</T>)}

      <Pressable onPress={() => setSheet('water')} accessibilityRole="button" accessibilityLabel="Hydration, detalii" style={s.section}><T v="meta" style={{ flex: 1 }}>Hydration</T><ChevronRight size={16} color={colors.faint} strokeWidth={1.4} /></Pressable>
      <View style={{ paddingBottom: space.sm }}><HydrationWidget date={today} compact /></View>

      <View style={[s.section, s.tight]}><T v="meta">Movement</T></View>
      <Pressable onPress={() => router.push('/movement')} accessibilityRole="button" style={s.row}>
        <View style={s.art}><HabitPicture art="walking" size={42} fallback={<Footprints size={19} color={SAGE} strokeWidth={1.4} />} /></View>
        <View style={{ flex: 1 }}>
          <T v="body" numberOfLines={2}>{movementLine(md, today)}</T>
          <T v="label" style={{ fontSize: 12, ...lining }}>{w.move.daily} / {w.moveGoal} min</T>
          <View style={{ marginTop: 6 }}><ProgressBar value={w.move.daily / w.moveGoal} color={SAGE} height={3} label="Mișcare zilnică" /></View>
        </View>
        <ChevronRight size={16} color={colors.faint} strokeWidth={1.4} />
      </Pressable>

      <View style={[s.section, s.tight]}><T v="meta">Sleep & Recovery</T></View>
      <Pressable onPress={() => setSheet('sleep')} accessibilityRole="button" style={s.row}>
        <View style={s.art}><HabitPicture art="sleep" size={42} fallback={<Moon size={19} color={colors.lavender} strokeWidth={1.4} />} /></View>
        <View style={{ flex: 1 }}>
          {w.sleepMin != null ? <><T v="body" style={lining}>{fmtHours(w.sleepMin)}</T>{w.night?.quality ? <T v="label" style={{ fontSize: 12, ...lining }}>Calitate {w.night.quality}/5</T> : null}</> : <T v="label">Îl notezi seara, în Evening Review.</T>}
        </View>
        <ChevronRight size={16} color={colors.faint} strokeWidth={1.4} />
      </Pressable>

      <View style={s.nav}>
        {([['Treatment & Supplements', () => onOpen('dose')], ['Health Journey', () => router.push('/wellness/health')], ['My Progress', () => router.push('/wellness/progress')]] as const).map(([l, fn]) => (
          <Pressable key={l} onPress={fn} accessibilityRole="button" style={s.navRow}><T v="body" style={{ flex: 1 }}>{l}</T><ChevronRight size={16} color={colors.faint} strokeWidth={1.4} /></Pressable>
        ))}
      </View>
      {sheet === 'water' ? <HydrationSheet today={today} onClose={() => setSheet(null)} /> : null}
      {sheet === 'sleep' ? <SleepSheet today={today} onClose={() => setSheet(null)} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  h: { fontFamily: fonts.serifItalic, fontSize: 24, color: colors.ink, marginBottom: space.sm },
  meta: { marginBottom: 2, borderTopWidth: hairline, borderTopColor: colors.divider, paddingTop: space.md },
  section: { flexDirection: 'row', alignItems: 'center', minHeight: 40, marginTop: space.sm, borderTopWidth: hairline, borderTopColor: colors.divider },
  tight: { minHeight: 0, paddingTop: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: 6 },
  line: { borderTopWidth: hairline, borderTopColor: colors.divider },
  art: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  check: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.2, alignItems: 'center', justifyContent: 'center' },
  nav: { marginTop: space.sm, borderTopWidth: hairline, borderTopColor: colors.divider },
  navRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
