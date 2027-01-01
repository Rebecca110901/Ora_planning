import { TIMELINE_END, TIMELINE_START } from '@/domain/timeline';
/**
 * Conținutul unei zile: activitățile neprogramate (clar marcate) + timeline-ul proporțional.
 * Folosit identic în Today și în Planner › Daily — aceleași date, aceeași logică.
 */
import { Check, Circle } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { useTasksInRange } from '@/data/useTasks';
import { activeSession } from '@/domain/focus';
import { tasksForDay } from '@/domain/today';
import type { LocalDate } from '@/domain/types';
import { T } from './components';
import { Swipe } from './Swipe';
import { DayTimeline } from './DayTimeline';
import { useTaskSheet } from './TaskSheet';
import { categoryColor, colors, space } from './theme';

export function DayView({ date, now, dense = false, scale, hiddenCategoryIds, soft }: { date: LocalDate; now: Date; dense?: boolean; scale?: number; hiddenCategoryIds?: string[]; soft?: boolean }) {
  const profile = useProfile();
  const allTasks = useTasksInRange(date, date);
  const tasks = hiddenCategoryIds?.length ? allTasks.filter((t) => !t.categoryId || !hiddenCategoryIds.includes(t.categoryId)) : allTasks;
  const categories = useCollection('categories');
  const links = useCollection('overlapLinks');
  const sheet = useTaskSheet();
  const active = activeSession(useCollection('focusSessions'));
  const { unscheduled } = tasksForDay(tasks, date, profile.timezone);

  return (
    <View>
      {unscheduled.length > 0 ? (
        <View style={{ marginBottom: space.lg }}>
          <T v="meta" style={{ marginBottom: space.xs }}>Fără oră · {unscheduled.length}</T>
          {unscheduled.map((t) => {
            const c = categories.find((x) => x.id === t.categoryId);
            const done = t.status === 'done';
            return (
              <Swipe key={t.id} onSwipeRight={() => sheet.complete(t)} onSwipeLeft={!t.fixed && !done ? () => sheet.postpone(t) : undefined}>
              <View style={styles.row}>
                <Pressable
                  onPress={() => sheet.complete(t)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: done }}
                  accessibilityLabel={`${t.title}, ${done ? 'finalizat' : 'nefinalizat'}`}
                  style={styles.check}
                >
                  {done ? (
                    <View style={styles.checked}><Check size={14} color={colors.onPrimary} strokeWidth={2.4} /></View>
                  ) : (
                    <Circle size={22} color={c ? categoryColor(c.color) : colors.faint} strokeWidth={1.5} />
                  )}
                </Pressable>
                <Pressable
                  style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => sheet.open({ task: t })}
                  onLongPress={() => sheet.openMove(t)}
                  delayLongPress={400}
                  accessibilityRole="button"
                  accessibilityHint="Deschide detaliile. Apăsare lungă: mută."
                  accessibilityActions={[{ name: 'postpone', label: 'Amână pe mâine' }, { name: 'move', label: 'Programează la o oră' }]}
                  onAccessibilityAction={(e) => {
                    if (e.nativeEvent.actionName === 'postpone') sheet.postpone(t);
                    if (e.nativeEvent.actionName === 'move') sheet.openMove(t);
                  }}
                >
                  <T v="itemTitle" style={[{ fontSize: 18, lineHeight: 22 }, done && { color: colors.muted, textDecorationLine: 'line-through' }]}>{t.title}</T>
                  {c ? <T v="label" style={{ fontSize: 12 }}>{c.name}{t.isPriority ? ' · prioritate' : ''}{t.recurrenceId ? ' · recurent' : ''}</T> : null}
                </Pressable>
              </View>
              </Swipe>
            );
          })}
        </View>
      ) : null}

      <DayTimeline
        tasks={tasks}
        categories={categories}
        date={date}
        tz={profile.timezone}
        dayStart={TIMELINE_START}
        dayEnd={TIMELINE_END}
        now={now}
        onPressTask={(t) => sheet.open({ task: t })}
        onPressEmpty={(time, durationMinutes) => sheet.open({ date, startTime: time, durationMinutes })}
        soft={soft}
        onComplete={sheet.complete}
        onPostpone={sheet.postpone}
        onMove={sheet.openMove}
        activeTaskId={active?.taskId ?? null}
        links={links}
        onResolveOverlap={sheet.openOverlap}
        pxPerMinute={scale ?? (dense ? 1.1 : undefined)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs, borderBottomWidth: 1, borderBottomColor: colors.divider },
  check: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  checked: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
