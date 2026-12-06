import { TIMELINE_END, TIMELINE_START } from '@/domain/timeline';
/**
 * Planner — patru perspective pe aceleași date: Daily, Agenda, Weekly, Monthly.
 */
import { ChevronLeft, ChevronRight, Filter } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { useTasksInRange } from '@/data/useTasks';
import { addDays, toLocalDate } from '@/domain/time';
import type { LocalDate } from '@/domain/types';
import { Divider, Screen, T } from '@/ui/components';
import { DayView } from '@/ui/DayView';
import { Fab } from '@/ui/Fab';
import { longDate, monthName, parts, rangeLabel, startOfWeek, weekdayName } from '@/ui/format';
import { AgendaView, MonthView, WeekView } from '@/ui/PlannerViews';
import { Segmented, useTaskSheet } from '@/ui/TaskSheet';
import { categoryColor, colors, hairline, radius, space } from '@/ui/theme';
import { useNow } from '@/ui/useNow';

type View_ = 'daily' | 'agenda' | 'weekly' | 'monthly';

export default function PlannerScreen() {
  const profile = useProfile();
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
  const monthFirst = `${a.y}-${String(a.m).padStart(2, '0')}-01`;
  const rangeFrom = weekStart < monthFirst ? weekStart : monthFirst;
  const rangeTo = addDays(monthFirst, 41) > week[6] ? addDays(monthFirst, 41) : week[6];
  const [hiddenCats, setHiddenCats] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const allTasks = useTasksInRange(rangeFrom, rangeTo);
  const tasks = hiddenCats.length ? allTasks.filter((t) => !t.categoryId || !hiddenCats.includes(t.categoryId)) : allTasks;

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
          <Pressable onPress={() => setFilterOpen(!filterOpen)} accessibilityRole="button" accessibilityLabel={`Filtru pe categorii${hiddenCats.length ? `, ${hiddenCats.length} ascunse` : ''}`} accessibilityState={{ expanded: filterOpen }} style={styles.todayBtn}>
            <Filter size={18} color={hiddenCats.length ? colors.primary : colors.ink} strokeWidth={1.5} fill={hiddenCats.length ? colors.primary : 'none'} />
          </Pressable>
          <Pressable onPress={() => setAnchor(today)} accessibilityRole="button" accessibilityLabel="Mergi la azi" style={styles.todayBtn}>
            <T v="overline" style={{ color: colors.primary }}>Azi</T>
          </Pressable>
        </View>
        {filterOpen ? (
          <View style={styles.filters}>
            {[...categories].sort((x, y) => x.order - y.order).filter((c) => !c.hidden).map((c) => {
              const on = !hiddenCats.includes(c.id);
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setHiddenCats(on ? [...hiddenCats, c.id] : hiddenCats.filter((x) => x !== c.id))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={[styles.fChip, !on && { opacity: 0.45 }]}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: categoryColor(c.color) }} />
                  <T v="label" style={{ color: colors.ink, fontSize: 13, textDecorationLine: on ? 'none' : 'line-through' }}>{c.name}</T>
                </Pressable>
              );
            })}
            {hiddenCats.length ? (
              <Pressable onPress={() => setHiddenCats([])} accessibilityRole="button" style={styles.fChip}>
                <T v="label" style={{ color: colors.primary, fontSize: 13 }}>Arată tot</T>
              </Pressable>
            ) : null}
          </View>
        ) : hiddenCats.length ? (
          <T v="label" style={{ fontSize: 12 }}>Filtru activ: {hiddenCats.length} {hiddenCats.length === 1 ? 'categorie ascunsă' : 'categorii ascunse'}.</T>
        ) : null}
        {isPast ? <T v="label" style={{ fontStyle: 'italic' }}>Zi trecută — activitățile rămân accesibile.</T> : null}
        <Divider style={{ marginTop: space.sm, marginBottom: space.sm }} />

        {view === 'daily' ? <DayView date={anchor} now={now} dense hiddenCategoryIds={hiddenCats} /> : null}
        {view === 'agenda' ? <AgendaView days={week} today={today} tasks={tasks} categories={categories} tz={tz} onPress={(t) => sheet.open({ task: t })} /> : null}
        {view === 'weekly' ? (
          <WeekView
            days={week} today={today} tasks={tasks} categories={categories} tz={tz} dayStart={TIMELINE_START} dayEnd={TIMELINE_END}
            onPress={(t) => sheet.open({ task: t })} onEmpty={(date, time) => sheet.open({ date, startTime: time })}
          />
        ) : null}
        {view === 'monthly' ? (
          <MonthView
            year={a.y} month={a.m} weekStartsOn={profile.weekStartsOn} today={today} selected={anchor} onSelect={setAnchor}
            tasks={tasks.filter((t) => t.kind === 'event')} allTasks={tasks} categories={categories} tz={tz} onPress={(t) => sheet.open({ task: t })}
            onOpenDay={() => setView('daily')}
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
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: space.xs },
  fChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider },
});
