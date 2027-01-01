/**
 * Timeline-ul zilei, proporțional cu durata reală (30/60/120 min → 1:2:4).
 * Activitățile foarte scurte au o înălțime minimă, cât să li se citească titlul; durata și orele rămân cele reale.
 *
 * Parallel Activities:
 *  - activitățile integrate apar în cardul celei principale (fundal mai deschis, umbră fină, retrase);
 *  - activitățile simultane se stivuiesc pe toată lățimea, într-un grup cu indicatorul „În paralel”;
 *  - suprapunerile neconfirmate apar ca „Simultan”; doar conflictele păstrate de tine au un contur discret terracotta.
 */
import { useEffect, useRef } from 'react';
import { Blend, Bookmark, Check, Repeat, Timer, TriangleAlert } from 'lucide-react-native';
import { Animated, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { overlapPairs } from '@/domain/parallel';
import { useCollection } from '@/data/StoreProvider';
import { quietProjectIds } from '@/domain/projects';
import { isOverdue } from '@/domain/tasks';
import { formatDuration, toLocalDate, toLocalTime } from '@/domain/time';
import { layoutDay, type BlockGroup } from '@/domain/timeline';
import type { Category, LocalDate, OverlapLink, Task } from '@/domain/types';
import { T } from './components';
import { Swipe } from './Swipe';
import { hhmm } from './format';
import { categoryColor, colors, fonts, lining, pastel, radius, space } from './theme';

export const PX_PER_MIN = 1.6;
const TIME_COL = 58;
const MIN_TOUCH = 44;
const OVERLAY_MIN = 30;
/** Cea mai mică înălțime a unei activități: cât să i se citească titlul, oricât de scurtă ar fi. */
const CARD_MIN = 30;
const QUARTER = 15 * 60000;
const GROUP_INSET = 6;

/** Contur terracotta, discret (nuanța de avertizare a paletei, atenuată). */
const TERRACOTTA = colors.warning;
const TERRACOTTA_SOFT = 'rgba(183,124,114,0.07)';
const PARALLEL_SOFT = 'rgba(119,125,89,0.07)';

export function DayTimeline({ tasks, categories, date, tz, dayStart, dayEnd, now, onPressTask, onPressEmpty, pxPerMinute = PX_PER_MIN, onComplete, onPostpone, onMove, activeTaskId, links = [], onResolveOverlap, soft = false }: {
  tasks: Task[];
  categories: Category[];
  date: LocalDate;
  tz: string;
  dayStart: string;
  dayEnd: string;
  now: Date;
  onPressTask: (t: Task) => void;
  /** atingerea unui interval liber: ora precompletată și cât e liber de acolo (max. 60 min) */
  onPressEmpty?: (time: string, minutes: number) => void;
  /** Today: cardurile iau nuanța pastel a categoriei, iar ora curentă e marcată mai discret */
  soft?: boolean;
  pxPerMinute?: number;
  onComplete?: (t: Task) => void;
  onPostpone?: (t: Task) => void;
  onMove?: (t: Task) => void;
  activeTaskId?: string | null;
  links?: OverlapLink[];
  /** deschide „A little overlap.” pentru o pereche */
  onResolveOverlap?: (a: Task, b: Task) => void;
}) {
  const quiet = quietProjectIds(useCollection('projects'));
  const PPM = pxPerMinute;
  const L = layoutDay(tasks, date, tz, { pxPerMinute: PPM, dayStart, dayEnd, links, titleStrip: 46, minCard: CARD_MIN, minOverlay: OVERLAY_MIN });
  const isToday = toLocalDate(now, tz) === date;
  // Atingerea din grilă → ora din dreptul degetului (la sfert de oră), fără să intre peste activitatea de dinainte.
  const pressAt = (e: GestureResponderEvent, top: number, hourStart: number) => {
    const n = e.nativeEvent as unknown as { locationY?: number; offsetY?: number };
    const y = top + Math.max(0, n.locationY ?? n.offsetY ?? 0);
    let at = hourStart;
    while (at + QUARTER < hourStart + 3600000 && L.yAt(at + QUARTER) <= y) at += QUARTER;
    for (const b of L.blocks) if (b.startMs <= at && b.endMs > at) at = b.endMs;
    const next = Math.min(L.windowEnd, ...L.blocks.filter((b) => b.startMs >= at).map((b) => b.startMs));
    onPressEmpty!(toLocalTime(new Date(at), tz), Math.max(5, Math.min(60, Math.round((next - at) / 60000))));
  };
  const nowTop = isToday && now.getTime() >= L.windowStart && now.getTime() <= L.windowEnd ? L.yAt(now.getTime()) : null;
  const cat = (id?: string) => categories.find((c) => c.id === id);
  const pairs = onResolveOverlap ? overlapPairs(tasks, date, tz, links) : [];
  const resolveFor = (g: BlockGroup) => {
    const ids = new Set(g.taskIds);
    const inGroup = pairs.filter((p) => ids.has(p.a.id) && ids.has(p.b.id));
    const p = inGroup.find((x) => x.mode === 'unconfirmed') ?? inGroup.find((x) => x.mode === 'conflict') ?? inGroup[0];
    return p ? () => onResolveOverlap!(p.b, p.a) : undefined;
  };

  return (
    <View style={{ height: L.height + 24, marginTop: space.sm }}>
      {L.hours.map((h, i) => (
        <View key={i} style={[styles.hourRow, { top: h.top }]} pointerEvents="box-none">
          <T style={styles.hourLabel}>{h.label}</T>
          {onPressEmpty && i < L.hours.length - 1 ? (
            <Pressable
              style={[styles.hourHit, { height: L.hours[i + 1].top - h.top }]}
              onPress={(e) => pressAt(e, h.top, L.windowStart + i * 3600000)}
              accessibilityRole="button"
              accessibilityLabel={`Adaugă la ${h.label}`}
            />
          ) : null}
          <View style={styles.hourLine} pointerEvents="none" />
        </View>
      ))}

      <View style={styles.blocksArea} pointerEvents="box-none">
        {L.groups.map((g) => (
          <GroupFrame key={g.id} g={g} tz={tz} onResolve={resolveFor(g)} />
        ))}

        {L.blocks.map((b) => {
          const t = b.task;
          const c = cat(t.categoryId);
          const color = categoryColor(c?.color);
          const done = t.status === 'done';
          const overdue = isOverdue(t, now) && !(t.projectId && quiet.has(t.projectId));
          const conflict = !!b.conflict;
          const inGroup = !!b.group && !b.overlay;
          const minutes = Math.round((b.endMs - b.startMs) / 60000);
          const shownH = b.height;
          const compact = shownH < (inGroup ? 52 : 64);
          const padV = Math.max(0, (MIN_TOUCH - shownH) / 2);
          const status = done ? 'finalizat' : overdue ? 'restant' : '';
          const canComplete = !!onComplete && t.kind === 'task';
          const canPostpone = !!onPostpone && t.kind === 'task' && !t.fixed && !done;
          const interval = `${hhmm(new Date(b.startMs).toISOString(), tz)}–${hhmm(new Date(b.endMs).toISOString(), tz)}`;
          // mini-card îngust (două activități scurte alăturate): titlul și ora de început, fără alte semne
          const narrow = !!b.overlay && b.width < 0.5;
          const rich = inGroup || b.overlay || b.hasNested;
          const container = b.nestedIn ? L.blocks.find((x) => x.task.id === b.nestedIn)?.task : undefined;
          const relationLabel = b.overlay && container ? `, în timpul activității ${container.title}` : b.parallel ? ', în paralel cu altă activitate' : '';
          // în grup: retras puțin de la marginile grupului, pe toată lățimea
          const leftPct = (b.left * 100).toFixed(3);
          const widthPct = (b.width * 100).toFixed(3);
          const bg = b.overlay ? (soft && c ? pastel(color, done ? 0.06 : 0.12, colors.surfaceRaised) : colors.surfaceRaised) : soft && c ? pastel(color, done ? 0.12 : 0.22) : t.kind === 'event' ? '#F1EEE6' : '#F6F2EA';
          // conturul: grupul are deja contur → cardurile din grup rămân curate
          const outline = activeTaskId === t.id ? colors.primary : conflict && !inGroup ? TERRACOTTA : 'transparent';
          return (
            <View
              key={t.id}
              style={[
                styles.block,
                {
                  top: b.top,
                  height: b.height - (inGroup ? 0 : 2),
                  left: inGroup ? GROUP_INSET : (`${leftPct}%` as `${number}%`),
                  width: inGroup ? undefined : (`${widthPct}%` as `${number}%`),
                  right: inGroup ? GROUP_INSET : undefined,
                },
                b.overlay && styles.overlay,
                inGroup && { paddingRight: 0, zIndex: 1 },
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
                  accessibilityLabel={`${interval}, ${formatDuration(minutes)}, ${t.title}${c ? `, ${c.name}` : ''}${t.isPriority ? ', prioritate' : ''}${status ? `, ${status}` : ''}${relationLabel}${conflict ? ', se suprapune cu altă activitate' : ''}${t.recurrenceId ? ', recurent' : ''}`}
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
                  <View style={[styles.inner, b.overlay && styles.innerNested, inGroup && styles.innerStacked, { backgroundColor: bg, borderColor: outline }]}>
                    <View style={[styles.catLine, { backgroundColor: color }, b.overlay && { width: 2.5 }]} />
                    <View style={{ flex: 1, justifyContent: compact ? 'center' : 'flex-start', paddingVertical: compact ? 0 : 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <T
                          numberOfLines={1}
                          style={[styles.title, (compact || b.overlay) && { fontSize: b.overlay ? 15 : 16, lineHeight: b.overlay ? 18 : 19 }, done && { color: colors.muted, textDecorationLine: 'line-through' }]}
                        >
                          {t.title}
                        </T>
                        {compact ? <T style={styles.metaInline} numberOfLines={1}>{narrow ? hhmm(t.start!, tz) : rich ? interval : formatDuration(minutes)}</T> : null}
                      </View>
                      {!compact ? (
                        <T style={styles.meta} numberOfLines={1}>
                          {b.hasNested ? interval : <>{rich ? `${interval} · ${formatDuration(minutes)}` : `${hhmm(t.start!, tz)} · ${formatDuration(minutes)}`}{c ? ` · ${c.name}` : ''}{t.kind === 'event' ? ' · eveniment' : ''}</>}
                        </T>
                      ) : null}
                    </View>
                    <View style={[styles.marks, b.hasNested && !compact && { alignSelf: 'flex-start', marginTop: 11 }]}>
                      {activeTaskId === t.id ? <Timer size={15} color={colors.primary} strokeWidth={1.8} /> : null}
                      {t.recurrenceId && !narrow ? <Repeat size={13} color={colors.muted} strokeWidth={1.6} /> : null}
                      {conflict && !inGroup ? <TriangleAlert size={15} color={TERRACOTTA} strokeWidth={1.6} /> : null}
                      {overdue && !compact ? <T style={[styles.metaInline, { color: colors.warning }]}>Restant</T> : null}
                      {t.isPriority ? <Bookmark size={16} color={colors.primary} fill={colors.primary} strokeWidth={1.4} /> : null}
                      {done ? <View style={[styles.check, b.overlay && { width: 18, height: 18 }]}><Check size={11} color={colors.onPrimary} strokeWidth={2.4} /></View> : null}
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
          <View style={[styles.nowDot, soft && styles.nowDotSoft]} />
          <View style={[styles.nowLine, soft && styles.nowLineSoft]} />
        </View>
      ) : null}
    </View>
  );
}

/** Ramă discretă pentru un grup stivuit, cu indicatorul „În paralel” sau „Suprapunere”. */
function GroupFrame({ g, tz, onResolve }: { g: BlockGroup; tz: string; onResolve?: () => void }) {
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [fade, g.kind]);
  const range = `${hhmm(new Date(g.startMs).toISOString(), tz)}–${hhmm(new Date(g.endMs).toISOString(), tz)}`;
  const conflict = g.kind === 'conflict';
  const label = conflict ? 'Suprapunere' : g.kind === 'parallel' ? 'În paralel' : 'Simultan';
  const Badge = (
    <View style={styles.badge}>
      {conflict ? <TriangleAlert size={12} color={TERRACOTTA} strokeWidth={1.8} /> : <Blend size={12} color={colors.primary} strokeWidth={1.7} />}
      <T style={[styles.badgeText, conflict && { color: TERRACOTTA }]}>{label}</T>
      <T style={styles.badgeRange}>· {g.count} · {range}</T>
      {conflict && onResolve ? <T style={[styles.badgeText, { color: TERRACOTTA, textDecorationLine: 'underline', marginLeft: 4 }]}>Alege</T> : null}
    </View>
  );
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.group,
        { top: g.top, height: g.height - 2, opacity: fade },
        conflict ? { borderColor: TERRACOTTA, backgroundColor: TERRACOTTA_SOFT, borderStyle: 'dashed' } : { borderColor: 'rgba(119,125,89,0.28)', backgroundColor: PARALLEL_SOFT },
      ]}
    >
      {onResolve ? (
        <Pressable onPress={onResolve} accessibilityRole="button" accessibilityLabel={`${label}: ${g.count} activități, ${range}. Alege cum le afișez.`} hitSlop={{ top: 10, bottom: 10 }} style={{ alignSelf: 'flex-start' }}>
          {Badge}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={`${label}: ${g.count} activități, ${range}`} style={{ alignSelf: 'flex-start' }}>{Badge}</View>
      )}
    </Animated.View>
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
  innerStacked: { shadowColor: '#3B3A33', shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  innerNested: { borderRadius: 12, paddingRight: 6, gap: 6 },
  catLine: { width: 3 },
  // activitate integrată în cardul principal: ridicată ușor, cu o umbră fină, ca să se distingă
  overlay: { zIndex: 3, elevation: 3, shadowColor: '#3B3A33', shadowOpacity: 0.12, shadowRadius: 5, shadowOffset: { width: 0, height: 1 } },
  group: { position: 'absolute', left: 0, right: 2, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: GROUP_INSET + 4, paddingTop: 5, zIndex: 0 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 16 },
  badgeText: { fontFamily: fonts.sansMedium, fontSize: 11, letterSpacing: 0.4, color: colors.primary },
  badgeRange: { fontFamily: fonts.sans, fontSize: 11, color: colors.muted },
  title: { ...lining, fontFamily: fonts.serifItalic, fontSize: 19, lineHeight: 23, color: colors.ink, flexShrink: 1 },
  meta: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 2 },
  metaInline: { fontFamily: fonts.sansMedium, fontSize: 11, color: colors.muted, letterSpacing: 0.5, flexShrink: 0 },
  marks: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  check: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  now: { position: 'absolute', left: TIME_COL - 5, right: 0, flexDirection: 'row', alignItems: 'center', marginTop: -4, zIndex: 5 },
  nowDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.warning },
  nowLine: { flex: 1, height: 1.5, backgroundColor: colors.warning },
  nowDotSoft: { width: 6, height: 6, borderRadius: 3, marginLeft: 1 },
  nowLineSoft: { height: 1, opacity: 0.55 },
});
