/**
 * Perspectivele Planner: Agenda, Weekly, Monthly — toate citesc aceleași activități din store.
 */
import { TriangleAlert } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { unresolvedConflicts } from '@/domain/parallel';
import { useCollection } from '@/data/StoreProvider';
import { addDays, daysInMonth, formatDuration, weekday } from '@/domain/time';
import { layoutDay } from '@/domain/timeline';
import { tasksForDay } from '@/domain/today';
import type { Category, LocalDate, Task } from '@/domain/types';
import { Divider, T } from './components';
import { hhmm, parts, weekdayName } from './format';
import { categoryColor, colors, fonts, lining, radius, space } from './theme';

const SHORT = ['Du', 'Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ'];

/* ---------- Agenda ---------- */

export function AgendaView({ days, today, tasks, categories, tz, onPress }: {
  days: LocalDate[]; today: LocalDate; tasks: Task[]; categories: Category[]; tz: string; onPress: (t: Task) => void;
}) {
  return (
    <View>
      {days.map((d) => {
        const { scheduled, unscheduled } = tasksForDay(tasks, d, tz);
        const items = [...unscheduled, ...scheduled];
        const isToday = d === today;
        return (
          <View key={d}>
            <View style={[styles.aDay, isToday && styles.aToday]}>
              <T style={[styles.aNum, isToday && { color: colors.primary }]} accessibilityLabel={`${weekdayName(d)} ${parts(d).d}${isToday ? ', azi' : ''}`}>{parts(d).d}</T>
              <View style={styles.vr} />
              <View style={{ flex: 1, gap: 2 }}>
                <T style={styles.aWeekday}>{weekdayName(d)}</T>
                {items.length === 0 ? <T v="label" style={{ fontStyle: 'italic' }}>Liber</T> : null}
                {items.map((t) => (
                  <Pressable key={t.id} onPress={() => onPress(t)} accessibilityRole="button" style={styles.aEntry}>
                    <View style={[styles.dot, { backgroundColor: categoryColor(categories.find((c) => c.id === t.categoryId)?.color) }]} />
                    <T v="meta" style={{ color: t.status === 'done' ? colors.muted : colors.ink, flexShrink: 1, textDecorationLine: t.status === 'done' ? 'line-through' : 'none' }} numberOfLines={1}>
                      {t.title}{t.start ? `  ·  ${hhmm(t.start, tz)}` : ''}
                    </T>
                  </Pressable>
                ))}
              </View>
            </View>
            {!isToday ? <Divider /> : null}
          </View>
        );
      })}
    </View>
  );
}

/* ---------- Weekly ---------- */

const COL_W = 88;
const WEEK_PX = 0.8;
/** o activitate scurtă rămâne cât un rând de text, ca să i se vadă titlul */
const WEEK_MIN = 18;

export function WeekView({ days, today, tasks, categories, tz, dayStart, dayEnd, onPress, onEmpty }: {
  days: LocalDate[]; today: LocalDate; tasks: Task[]; categories: Category[]; tz: string; dayStart: string; dayEnd: string;
  onPress: (t: Task) => void; onEmpty: (date: LocalDate, time: string) => void;
}) {
  const links = useCollection('overlapLinks');
  // Aceeași fereastră orară pentru toate zilele, ca rândurile să se alinieze.
  const first = days.map((d) => layoutDay(tasks, d, tz, { pxPerMinute: WEEK_PX, dayStart, dayEnd, links, mode: 'lanes' }));
  const startLabel = first.map((l) => l.hours[0]?.label ?? dayStart).sort()[0];
  const endLabel = first.map((l) => l.hours[l.hours.length - 1]?.label ?? dayEnd).sort().reverse()[0];
  const layouts = days.map((d) => layoutDay(tasks, d, tz, { pxPerMinute: WEEK_PX, dayStart: startLabel, dayEnd: endLabel === '00:00' ? '24:00' : endLabel, links, mode: 'lanes', minCard: WEEK_MIN, minOverlay: WEEK_MIN }));
  const H = Math.max(...layouts.map((l) => l.height));
  const hours = layouts[0].hours;

  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ width: 30, marginTop: 46 }}>
        {hours.map((h, i) => (
          <T key={i} style={[styles.wHour, { top: h.top }]}>{h.label.slice(0, 2)}</T>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: space.lg }}>
        {days.map((d, i) => {
          const L = layouts[i];
          const isToday = d === today;
          return (
            <View key={d} style={{ width: COL_W }}>
              <View style={[styles.wHead, isToday && { backgroundColor: '#EFEBDF' }]}>
                <T v="meta">{SHORT[weekday(d)]}</T>
                <T style={[styles.wNum, isToday && { color: colors.primary }]}>{parts(d).d}</T>
              </View>
              <View style={{ height: H, borderLeftWidth: 1, borderLeftColor: colors.divider }}>
                {hours.slice(0, -1).map((h, k) => (
                  <Pressable
                    key={k}
                    onPress={() => onEmpty(d, h.label)}
                    accessibilityLabel={`Adaugă ${weekdayName(d)} la ${h.label}`}
                    style={[styles.wCell, { top: h.top, height: 60 * WEEK_PX }]}
                  />
                ))}
                {L.blocks.map((b) => {
                  const c = categories.find((x) => x.id === b.task.categoryId);
                  const w = COL_W - 6;
                  return (
                    <Pressable
                      key={b.task.id}
                      onPress={() => onPress(b.task)}
                      accessibilityRole="button"
                      accessibilityLabel={`${b.task.title}, ${hhmm(b.task.start!, tz)}, ${formatDuration(Math.round((b.endMs - b.startMs) / 60000))}`}
                      hitSlop={{ top: Math.max(0, (44 - b.height) / 2), bottom: Math.max(0, (44 - b.height) / 2) }}
                      style={[styles.wBlock, {
                        top: b.top, height: b.height - 2, left: 3 + b.left * w, width: b.width * w - 2, zIndex: b.overlay ? 2 : b.endMs - b.startMs < 30 * 60000 ? 2 : 1,
                        borderLeftColor: categoryColor(c?.color), borderColor: b.conflict ? colors.warning : 'transparent',
                      }]}
                    >
                      <T numberOfLines={b.height > 30 ? 2 : 1} style={[styles.wTitle, b.height < 20 && { lineHeight: 12, marginTop: -1 }, b.task.status === 'done' && { color: colors.muted, textDecorationLine: 'line-through' }]}>{b.task.title}</T>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

/* ---------- Monthly ---------- */

/** Lunar: doar ce e marcat ca prioritate (restul rămâne în zi / săptămână / agendă). */
export function MonthView({ year, month, weekStartsOn, today, selected, onSelect, tasks, allTasks, categories, tz, onPress, onOpenDay }: {
  year: number; month: number; weekStartsOn: 0 | 1; today: LocalDate; selected: LocalDate; onSelect: (d: LocalDate) => void;
  tasks: Task[]; allTasks?: Task[]; categories: Category[]; tz: string; onPress: (t: Task) => void; onOpenDay?: () => void;
}) {
  const links = useCollection('overlapLinks');
  const other = allTasks ? (() => { const x = tasksForDay(allTasks, selected, tz); return [...x.unscheduled, ...x.scheduled].filter((t) => !t.isPriority).length; })() : 0;
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const lead = (weekday(first) - weekStartsOn + 7) % 7;
  const n = daysInMonth(year, month);
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  const heads = Array.from({ length: 7 }, (_, i) => SHORT[(i + weekStartsOn) % 7]);
  const sel = tasksForDay(tasks, selected, tz);
  const selItems = [...sel.unscheduled, ...sel.scheduled];
  const deadlinesOn = (d: LocalDate) =>
    tasks.filter((t) => t.deadline && !t.deletedAt && t.status !== 'done' && new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t.deadline)) === d);

  return (
    <View>
      <View style={styles.mRow}>
        {heads.map((h) => <T key={h} v="meta" style={styles.mHead}>{h}</T>)}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={styles.mRow}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={styles.mCell} />;
            const { scheduled, unscheduled } = tasksForDay(tasks, d, tz);
            const items = [...unscheduled, ...scheduled];
            const conflict = unresolvedConflicts(scheduled, tz, links).length > 0;
            const dl = deadlinesOn(d).length;
            const isSel = d === selected;
            const isToday = d === today;
            return (
              <Pressable
                key={d}
                onPress={() => onSelect(d)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSel }}
                accessibilityLabel={`${parts(d).d}, ${items.length} ${items.length === 1 ? 'prioritate' : 'priorități'}${dl ? `, ${dl} termene` : ''}${conflict ? ', conflict' : ''}${isToday ? ', azi' : ''}`}
                style={[styles.mCell, isSel && styles.mSel]}
              >
                <T style={[styles.mNum, isToday && { color: colors.primary, fontFamily: fonts.serifSemiItalic }, isSel && { color: colors.onPrimary }]}>{parts(d).d}</T>
                <View style={styles.mDots}>
                  {items.slice(0, 3).map((t) => (
                    <View key={t.id} style={[styles.mDot, { backgroundColor: isSel ? colors.onPrimary : categoryColor(categories.find((c) => c.id === t.categoryId)?.color) }]} />
                  ))}
                  {items.length > 3 ? <T style={[styles.mMore, isSel && { color: colors.onPrimary }]}>+</T> : null}
                </View>
                {dl ? <View style={[styles.mDeadline, isSel && { borderColor: colors.onPrimary }]} /> : null}
                {conflict ? <View style={styles.mConflict}><TriangleAlert size={10} color={isSel ? colors.onPrimary : colors.warning} strokeWidth={2} /></View> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={styles.legend}>
        <View style={styles.legendItem}><View style={[styles.mDot, { backgroundColor: colors.sage }]} /><T v="label" style={{ fontSize: 12 }}>prioritate</T></View>
        <View style={styles.legendItem}><View style={[styles.mDeadline, { position: 'relative', top: 0, right: 0 }]} /><T v="label" style={{ fontSize: 12 }}>termen</T></View>
        <View style={styles.legendItem}><TriangleAlert size={12} color={colors.warning} strokeWidth={2} /><T v="label" style={{ fontSize: 12 }}>suprapunere</T></View>
      </View>

      <T v="heading" style={{ marginTop: space.lg, marginBottom: space.xs, fontSize: 22, lineHeight: 26 }}>{weekdayName(selected)}, {parts(selected).d}</T>
      {selItems.length === 0 ? <T v="label" style={{ fontStyle: 'italic' }}>Nicio prioritate.</T> : null}
      {selItems.map((t) => (
        <Pressable key={t.id} onPress={() => onPress(t)} accessibilityRole="button" style={styles.selRow}>
          <T style={styles.selTime}>{t.start ? hhmm(t.start, tz) : '—'}</T>
          <View style={[styles.dot, { backgroundColor: categoryColor(categories.find((c) => c.id === t.categoryId)?.color) }]} />
          <T v="itemTitle" style={[{ flex: 1, fontSize: 18, lineHeight: 22 }, t.status === 'done' && { color: colors.muted, textDecorationLine: 'line-through' }]} numberOfLines={1}>{t.title}</T>
        </Pressable>
      ))}
      {deadlinesOn(selected).map((t) => (
        <Pressable key={`dl-${t.id}`} onPress={() => onPress(t)} accessibilityRole="button" style={styles.selRow}>
          <T style={[styles.selTime, { color: colors.warning }]}>termen</T>
          <T v="body" style={{ flex: 1 }} numberOfLines={1}>{t.title}</T>
        </Pressable>
      ))}
      {other && onOpenDay ? (
        <Pressable onPress={onOpenDay} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: space.xs }}>
          <T v="label" style={{ color: colors.ink }}>+ {other} {other === 1 ? 'activitate' : 'activități'} în ziua asta · Vezi ziua →</T>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  aDay: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md, paddingHorizontal: space.sm },
  aToday: { backgroundColor: '#EFEBDF', borderRadius: radius.lg },
  aNum: { ...lining, fontFamily: fonts.serifItalic, fontSize: 30, lineHeight: 34, width: 44, textAlign: 'center', color: colors.ink },
  aWeekday: { fontFamily: fonts.serifItalic, fontSize: 20, lineHeight: 24, color: colors.ink },
  aEntry: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 26 },
  vr: { width: 1, alignSelf: 'stretch', backgroundColor: colors.divider },
  dot: { width: 7, height: 7, borderRadius: 4 },

  wHour: { ...lining, position: 'absolute', fontFamily: fonts.serifItalic, fontSize: 13, color: colors.muted, marginTop: -8 },
  wHead: { height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  wNum: { ...lining, fontFamily: fonts.serifItalic, fontSize: 19, lineHeight: 22, color: colors.ink },
  wCell: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderTopColor: '#EEE8DD' },
  wBlock: { position: 'absolute', backgroundColor: '#F3EEE4', borderRadius: 6, borderLeftWidth: 3, borderWidth: 1, paddingHorizontal: 4, paddingVertical: 2, overflow: 'hidden' },
  wTitle: { fontFamily: fonts.sansMedium, fontSize: 11, lineHeight: 13, color: colors.ink },

  mRow: { flexDirection: 'row' },
  mHead: { flex: 1, textAlign: 'center', paddingVertical: space.xs },
  mCell: { flex: 1, height: 44, alignItems: 'center', paddingTop: 3, borderRadius: radius.sm, margin: 1 },
  mSel: { backgroundColor: colors.primary },
  mNum: { ...lining, fontFamily: fonts.serifItalic, fontSize: 17, lineHeight: 20, color: colors.ink },
  mDots: { flexDirection: 'row', gap: 2, marginTop: 3, alignItems: 'center' },
  mDot: { width: 4, height: 4, borderRadius: 2 },
  mMore: { fontSize: 10, color: colors.muted, lineHeight: 10 },
  mDeadline: { position: 'absolute', top: 4, right: 4, width: 6, height: 6, borderRadius: 4, borderWidth: 1.5, borderColor: colors.warning },
  mConflict: { position: 'absolute', bottom: 2, right: 3 },
  legend: { flexDirection: 'row', gap: space.lg, marginTop: space.sm, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.divider },
  selTime: { ...lining, width: 48, fontFamily: fonts.serifItalic, fontSize: 16, color: colors.ink },
});
