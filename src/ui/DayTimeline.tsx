/**
 * Timeline-ul zilei, proporțional cu durata reală (30/60/120 min → 1:2:4).
 * Blocurile foarte scurte păstrează scara; zona de atingere se extinde fără a deforma graficul.
 */
import { Bookmark, Check, Repeat, Timer, TriangleAlert } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { findConflicts, isOverdue } from '@/domain/tasks';
import { formatDuration, toLocalDate } from '@/domain/time';
import { layoutDay } from '@/domain/timeline';
import type { Category, LocalDate, Task } from '@/domain/types';
import { T } from './components';
import { Swipe } from './Swipe';
import { hhmm } from './format';
import { categoryColor, colors, fonts, lining, radius, space } from './theme';

export const PX_PER_MIN = 1.6;
const TIME_COL = 58;
const MIN_TOUCH = 44;
const OVERLAY_MIN = 30;

export function DayTimeline({ tasks, categories, date, tz, dayStart, dayEnd, now, onPressTask, onPressEmpty, pxPerMinute = PX_PER_MIN, onComplete, onPostpone, onMove, activeTaskId }: {
  tasks: Task[];
  categories: Category[];
  date: LocalDate;
  tz: string;
  dayStart: string;
  dayEnd: string;
  now: Date;
  onPressTask: (t: Task) => void;
  onPressEmpty?: (time: string) => void;
  pxPerMinute?: number;
  onComplete?: (t: Task) => void;
  onPostpone?: (t: Task) => void;
  onMove?: (t: Task) => void;
  activeTaskId?: string | null;
}) {
  const PPM = pxPerMinute;
  const L = layoutDay(tasks, date, tz, { pxPerMinute: PPM, dayStart, dayEnd });
  // O activitate scurtă așezată peste una lungă (ex. suplimentul în timpul programului) nu e un conflict.
  const conflictIds = new Set([
    ...findConflicts(L.blocks.filter((b) => !b.overlay).map((b) => b.task)),
    ...findConflicts(L.blocks.filter((b) => b.overlay).map((b) => b.task)),
  ].flatMap((c) => [c.a, c.b]));
  const isToday = toLocalDate(now, tz) === date;
  const nowTop = isToday && now.getTime() >= L.windowStart && now.getTime() <= L.windowEnd ? ((now.getTime() - L.windowStart) / 60000) * PPM : null;
  const cat = (id?: string) => categories.find((c) => c.id === id);

  return (
    <View style={{ height: L.height + 24, marginTop: space.sm }}>
      {L.hours.map((h, i) => (
        <View key={i} style={[styles.hourRow, { top: h.top }]} pointerEvents="box-none">
          <T style={styles.hourLabel}>{h.label}</T>
          {onPressEmpty && i < L.hours.length - 1 ? (
            <Pressable
              style={[styles.hourHit, { height: 60 * PPM }]}
              onPress={() => onPressEmpty(h.label)}
              accessibilityRole="button"
              accessibilityLabel={`Adaugă la ${h.label}`}
            />
          ) : null}
          <View style={styles.hourLine} pointerEvents="none" />
        </View>
      ))}

      <View style={styles.blocksArea} pointerEvents="box-none">
      {L.blocks.map((b) => {
        const t = b.task;
        const c = cat(t.categoryId);
        const color = categoryColor(c?.color);
        const done = t.status === 'done';
        const overdue = isOverdue(t, now);
        const conflict = conflictIds.has(t.id);
        const minutes = Math.round((b.endMs - b.startMs) / 60000);
        const compact = (b.overlay ? Math.max(b.height, OVERLAY_MIN) : b.height) < 64;
        const padV = Math.max(0, (MIN_TOUCH - (b.overlay ? Math.max(b.height, OVERLAY_MIN) : b.height)) / 2);
        const status = done ? 'finalizat' : overdue ? 'restant' : '';
        const canComplete = !!onComplete && t.kind === 'task';
        const canPostpone = !!onPostpone && t.kind === 'task' && !t.fixed && !done;
        return (
          <View
            key={t.id}
            style={[
              styles.block,
              {
                // Peste o activitate lungă, una foarte scurtă (ex. 5 min) se desenează ca o etichetă lizibilă.
                top: b.overlay && b.height < OVERLAY_MIN ? b.top - (OVERLAY_MIN - b.height) / 2 : b.top,
                height: b.overlay ? Math.max(b.height - 2, OVERLAY_MIN) : Math.max(b.height - 2, 2),
                left: `${(b.left * 100).toFixed(3)}%` as `${number}%`,
                width: `${(b.width * 100).toFixed(3)}%` as `${number}%`,
              },
              b.overlay && styles.overlay,
            ]}
          >
            <Swipe
              fill
              onSwipeRight={canComplete ? () => onComplete!(t) : undefined}
              onSwipeLeft={canPostpone ? () => onPostpone!(t) : undefined}
            >
              <Pressable
                onPress={() => onPressTask(t)}
                onLongPress={onMove ? () => onMove(t) : undefined}
                delayLongPress={400}
                hitSlop={{ top: padV, bottom: padV }}
                accessibilityRole="button"
                accessibilityLabel={`${hhmm(t.start!, tz)}, ${formatDuration(minutes)}, ${t.title}${c ? `, ${c.name}` : ''}${t.isPriority ? ', prioritate' : ''}${status ? `, ${status}` : ''}${conflict ? ', se suprapune cu altă activitate' : ''}${t.recurrenceId ? ', recurent' : ''}`}
                accessibilityHint="Deschide detaliile"
                accessibilityActions={[
                  ...(canComplete ? [{ name: 'complete', label: done ? 'Redeschide' : 'Finalizează' }] : []),
                  ...(canPostpone ? [{ name: 'postpone', label: 'Amână pe mâine' }] : []),
                  ...(onMove ? [{ name: 'move', label: 'Mută' }] : []),
                ]}
                onAccessibilityAction={(e) => {
                  if (e.nativeEvent.actionName === 'complete') onComplete?.(t);
                  if (e.nativeEvent.actionName === 'postpone') onPostpone?.(t);
                  if (e.nativeEvent.actionName === 'move') onMove?.(t);
                }}
                style={({ pressed }) => [{ flex: 1, opacity: pressed ? 0.7 : 1 }]}
              >
                <View style={[styles.inner, { backgroundColor: b.overlay ? colors.surfaceRaised : t.kind === 'event' ? '#F1EEE6' : '#F6F2EA', borderColor: conflict ? colors.warning : activeTaskId === t.id ? colors.primary : 'transparent' }]}>
                  <View style={[styles.catLine, { backgroundColor: color }]} />
                  <View style={{ flex: 1, justifyContent: compact ? 'center' : 'flex-start', paddingVertical: compact ? 0 : 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <T
                        numberOfLines={1}
                        style={[styles.title, compact && { fontSize: 16, lineHeight: 19 }, done && { color: colors.muted, textDecorationLine: 'line-through' }]}
                      >
                        {t.title}
                      </T>
                      {compact ? <T style={styles.metaInline}>{formatDuration(minutes)}</T> : null}
                    </View>
                    {!compact ? (
                      <T style={styles.meta} numberOfLines={1}>
                        {hhmm(t.start!, tz)} · {formatDuration(minutes)}{c ? ` · ${c.name}` : ''}{t.kind === 'event' ? ' · eveniment' : ''}
                      </T>
                    ) : null}
                  </View>
                  <View style={styles.marks}>
                    {activeTaskId === t.id ? <Timer size={15} color={colors.primary} strokeWidth={1.8} /> : null}
                    {t.recurrenceId ? <Repeat size={13} color={colors.muted} strokeWidth={1.6} /> : null}
                    {conflict ? <TriangleAlert size={16} color={colors.warning} strokeWidth={1.6} /> : null}
                    {overdue && !compact ? <T style={[styles.metaInline, { color: colors.warning }]}>Restant</T> : null}
                    {t.isPriority ? <Bookmark size={16} color={colors.primary} fill={colors.primary} strokeWidth={1.4} /> : null}
                    {done ? <View style={styles.check}><Check size={12} color={colors.onPrimary} strokeWidth={2.4} /></View> : null}
                  </View>
                </View>
              </Pressable>
            </Swipe>
          </View>
        );
      })}
      </View>

      {nowTop !== null ? (
        <View style={[styles.now, { top: nowTop }]} pointerEvents="none" accessibilityLabel={`Acum, ${hhmm(now.toISOString(), tz)}`}>
          <View style={styles.nowDot} />
          <View style={styles.nowLine} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hourRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start' },
  hourLabel: { ...lining, width: TIME_COL, fontFamily: fonts.serifItalic, fontSize: 15, lineHeight: 16, color: colors.muted, marginTop: -9 },
  hourLine: { flex: 1, height: 1, backgroundColor: colors.divider, opacity: 0.7 },
  hourHit: { position: 'absolute', left: TIME_COL, right: 0, top: 0 },
  block: { position: 'absolute', paddingRight: 2 },
  blocksArea: { position: 'absolute', left: TIME_COL, right: 0, top: 0, bottom: 0 },
  inner: { flex: 1, flexDirection: 'row', borderRadius: radius.sm, overflow: 'hidden', borderWidth: 1, paddingRight: space.sm, gap: space.sm },
  catLine: { width: 3 },
  // activitate scurtă deasupra uneia lungi: ridicată ușor, cu o umbră fină, ca să se distingă
  overlay: { zIndex: 2, elevation: 2, shadowColor: '#3B3A33', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  title: { ...lining, fontFamily: fonts.serifItalic, fontSize: 19, lineHeight: 23, color: colors.ink, flexShrink: 1 },
  meta: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 2 },
  metaInline: { fontFamily: fonts.sansMedium, fontSize: 11, color: colors.muted, letterSpacing: 0.5 },
  marks: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  check: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  now: { position: 'absolute', left: TIME_COL - 5, right: 0, flexDirection: 'row', alignItems: 'center', marginTop: -4 },
  nowDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.warning },
  nowLine: { flex: 1, height: 1.5, backgroundColor: colors.warning },
});
