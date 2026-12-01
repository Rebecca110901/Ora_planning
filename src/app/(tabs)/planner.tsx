/**
 * Planner — patru perspective pe aceleași date: Daily, Agenda, Weekly, Monthly.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { addDays, toLocalDate } from '@/domain/time';
import type { LocalDate } from '@/domain/types';
import { Divider, Screen, T } from '@/ui/components';
import { DayView } from '@/ui/DayView';
import { Fab } from '@/ui/Fab';
import { longDate, monthName, parts, rangeLabel, startOfWeek, weekdayName } from '@/ui/format';
import { AgendaView, MonthView, WeekView } from '@/ui/PlannerViews';
import { Segmented, useTaskSheet } from '@/ui/TaskSheet';
import { colors, space } from '@/ui/theme';
import { useNow } from '@/ui/useNow';

type View_ = 'daily' | 'agenda' | 'weekly' | 'monthly';

export default function PlannerScreen() {
  const profile = useProfile();
  const tasks = useCollection('tasks');
  const categories = useCollection('categories');
  const sheet = useTaskSheet();
  const now = useNow();
  const tz = profile.timezone;
  const today = toLocalDate(now, tz);
  const [view, setView] = useState<View_>('agenda');
  const [anchor, setAnchor] = useState<LocalDate>(today);

  const weekStart = startOfWeek(anchor, profile.weekStartsOn);
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const a = parts(anchor);

  const step = (dir: 1 | -1) => {
    if (view === 'daily') setAnchor(addDays(anchor, dir));
    else if (view === 'monthly') {
      const m = a.m + dir;
      const y = a.y + (m > 12 ? 1 : m < 1 ? -1 : 0);
      const mm = ((m + 11) % 12) + 1;
      setAnchor(`${y}-${String(mm).padStart(2, '0')}-01`);
    } else setAnchor(addDays(anchor, 7 * dir));
  };

  const title =
    view === 'daily' ? `${weekdayName(anchor)}, ${longDate(anchor).replace(/ \d{4}$/, '')}`
      : view === 'monthly' ? `${monthName(a.m)[0].toUpperCase()}${monthName(a.m).slice(1)}`
        : rangeLabel(week[0], week[6]);
  const isPast = view === 'daily' && anchor < today;

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={styles.top}>
          <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Anterior" style={styles.nav}>
            <ChevronLeft size={24} color={colors.ink} strokeWidth={1.4} />
          </Pressable>
          <T v="overline">{`${monthName(a.m)} ${a.y}`}</T>
          <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="Următor" style={styles.nav}>
            <ChevronRight size={24} color={colors.ink} strokeWidth={1.4} />
          </Pressable>
        </View>

        <Segmented
          value={view}
          onChange={(v) => setView(v as View_)}
          options={[{ value: 'daily', label: 'Daily' }, { value: 'agenda', label: 'Agenda' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]}
        />

        <View style={styles.titleRow}>
          <T v="heading" style={{ flex: 1 }}>{title}</T>
          <Pressable onPress={() => setAnchor(today)} accessibilityRole="button" accessibilityLabel="Mergi la azi" style={styles.todayBtn}>
            <T v="overline" style={{ color: colors.primary }}>Azi</T>
          </Pressable>
        </View>
        {isPast ? <T v="label" style={{ fontStyle: 'italic' }}>Zi trecută — activitățile rămân accesibile.</T> : null}
        <Divider style={{ marginTop: space.sm, marginBottom: space.sm }} />

        {view === 'daily' ? <DayView date={anchor} now={now} dense /> : null}
        {view === 'agenda' ? <AgendaView days={week} today={today} tasks={tasks} categories={categories} tz={tz} onPress={(t) => sheet.open({ task: t })} /> : null}
        {view === 'weekly' ? (
          <WeekView
            days={week} today={today} tasks={tasks} categories={categories} tz={tz} dayStart={profile.dayStart} dayEnd={profile.dayEnd}
            onPress={(t) => sheet.open({ task: t })} onEmpty={(date, time) => sheet.open({ date, startTime: time })}
          />
        ) : null}
        {view === 'monthly' ? (
          <MonthView
            year={a.y} month={a.m} weekStartsOn={profile.weekStartsOn} today={today} selected={anchor} onSelect={setAnchor}
            tasks={tasks} categories={categories} tz={tz} onPress={(t) => sheet.open({ task: t })}
          />
        ) : null}
      </Screen>
      <Fab onPress={() => sheet.open({ date: view === 'daily' || view === 'monthly' ? anchor : today })} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginTop: space.md },
  todayBtn: { minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
});
