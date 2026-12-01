/**
 * Planner — etapa 0: perspectiva Agenda (săptămână verticală, editorială), pe datele reale.
 * Daily, Weekly, Monthly și editarea vin în etapa 1.
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { useState } from 'react';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { addDays, toLocalDate } from '@/domain/time';
import { tasksForDay } from '@/domain/today';
import { Divider, Screen, StatusNote, T } from '@/ui/components';
import { hhmm, monthName, parts, rangeLabel, startOfWeek, weekdayName } from '@/ui/format';
import { categoryColor, colors, fonts, lining, radius, space } from '@/ui/theme';
import { useNow } from '@/ui/useNow';

export default function PlannerScreen() {
  const profile = useProfile();
  const tasks = useCollection('tasks');
  const categories = useCollection('categories');
  const now = useNow();
  const tz = profile.timezone;
  const today = toLocalDate(now, tz);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(today, profile.weekStartsOn));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const head = parts(days[3]);

  return (
    <Screen>
      <View style={styles.top}>
        <Pressable onPress={() => setWeekStart(addDays(weekStart, -7))} accessibilityRole="button" accessibilityLabel="Săptămâna anterioară" style={styles.nav}>
          <T v="button">‹</T>
        </Pressable>
        <T v="overline">{`${monthName(head.m)} ${head.y}`}</T>
        <Pressable onPress={() => setWeekStart(addDays(weekStart, 7))} accessibilityRole="button" accessibilityLabel="Săptămâna următoare" style={styles.nav}>
          <T v="button">›</T>
        </Pressable>
      </View>
      <Pressable onPress={() => setWeekStart(startOfWeek(today, profile.weekStartsOn))} accessibilityRole="button" style={{ alignSelf: 'flex-end' }}>
        <T v="overline" style={{ color: colors.primary }}>Azi</T>
      </Pressable>

      <T v="title" style={{ textAlign: 'center', marginTop: space.lg }}>{rangeLabel(days[0], days[6])}</T>
      <Divider style={{ marginTop: space.lg, marginBottom: space.md, marginHorizontal: space.xxl }} />

      {days.map((d) => {
        const { scheduled, unscheduled } = tasksForDay(tasks, d, tz);
        const items = [...unscheduled, ...scheduled];
        const isToday = d === today;
        return (
          <View key={d}>
            <View style={[styles.day, isToday && styles.today]} accessible accessibilityLabel={`${weekdayName(d)} ${parts(d).d}${isToday ? ', azi' : ''}, ${items.length} activități`}>
              <T style={[styles.num, isToday && { color: colors.primary }]}>{parts(d).d}</T>
              <View style={styles.vr} />
              <View style={{ flex: 1, gap: 6 }}>
                <T style={styles.weekday}>{weekdayName(d)}</T>
                {items.length === 0 ? <T v="label" style={{ fontStyle: 'italic' }}>Liber</T> : null}
                {items.map((t) => (
                  <View key={t.id} style={styles.entry}>
                    <View style={[styles.dot, { backgroundColor: categoryColor(categories.find((c) => c.id === t.categoryId)?.color) }]} />
                    <T v="meta" style={{ color: colors.ink, flexShrink: 1 }} numberOfLines={1}>
                      {t.title}{t.start ? `  ·  ${hhmm(t.start, tz)}` : ''}
                    </T>
                  </View>
                ))}
              </View>
            </View>
            {!isToday ? <Divider /> : null}
          </View>
        );
      })}
      <StatusNote>Agenda citește datele reale. Vizualizările Daily, Weekly și Monthly, plus crearea și editarea activităților, vin în etapa 1.</StatusNote>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  day: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.xl, gap: space.xl, paddingHorizontal: space.md },
  today: { backgroundColor: '#EFEBDF', borderRadius: radius.lg },
  num: { ...lining, fontFamily: fonts.serifItalic, fontSize: 52, lineHeight: 58, width: 72, textAlign: 'center', color: colors.ink },
  vr: { width: 1, alignSelf: 'stretch', backgroundColor: colors.divider },
  weekday: { fontFamily: fonts.serifItalic, fontSize: 32, lineHeight: 38, color: colors.ink },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
