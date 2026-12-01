/**
 * Conținutul unei zile: activitățile neprogramate (clar marcate) + timeline-ul proporțional.
 * Folosit identic în Today și în Planner › Daily — aceleași date, aceeași logică.
 */
import { Check, Circle } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { setDone } from '@/domain/tasks';
import { tasksForDay } from '@/domain/today';
import type { LocalDate } from '@/domain/types';
import { T } from './components';
import { DayTimeline } from './DayTimeline';
import { useTaskSheet } from './TaskSheet';
import { categoryColor, colors, space } from './theme';

export function DayView({ date, now, dense = false, scale }: { date: LocalDate; now: Date; dense?: boolean; scale?: number }) {
  const store = useStore();
  const profile = useProfile();
  const tasks = useCollection('tasks');
  const categories = useCollection('categories');
  const sheet = useTaskSheet();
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
              <View key={t.id} style={styles.row}>
                <Pressable
                  onPress={async () => {
                    try {
                      const e = await setDone(store, t, !done);
                      sheet.notify(done ? 'Redeschis.' : 'Finalizat.', e.id);
                    } catch (err) {
                      sheet.notify((err as Error).message);
                    }
                  }}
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
                <Pressable style={{ flex: 1, minHeight: 44, justifyContent: 'center' }} onPress={() => sheet.open({ task: t })} accessibilityRole="button" accessibilityHint="Deschide detaliile">
                  <T v="itemTitle" style={[{ fontSize: 18, lineHeight: 22 }, done && { color: colors.muted, textDecorationLine: 'line-through' }]}>{t.title}</T>
                  {c ? <T v="label" style={{ fontSize: 12 }}>{c.name}{t.isPriority ? ' · prioritate' : ''}</T> : null}
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}

      <DayTimeline
        tasks={tasks}
        categories={categories}
        date={date}
        tz={profile.timezone}
        dayStart={profile.dayStart}
        dayEnd={profile.dayEnd}
        now={now}
        onPressTask={(t) => sheet.open({ task: t })}
        onPressEmpty={(time) => sheet.open({ date, startTime: time })}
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
