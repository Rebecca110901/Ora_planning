/**
 * Today — rezumatul zilei: antet, Milo, Daily rituals. și timeline proporțional.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { resolveTask } from '@/domain/milo/tools';
import { ArrowRight, Bell, Search, Settings2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { miloClient } from '@/data/miloClient';
import { getAccessCode } from '@/data/secret';
import { dueRitual, findRitual, generateRitual, ritualKey } from '@/domain/milo/rituals';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { useDayCalendar, useTasksInRange } from '@/data/useTasks';
import { dayTypeText, workWindow } from '@/domain/dayType';
import { unresolvedConflicts } from '@/domain/parallel';
import { formatDuration, toLocalDate } from '@/domain/time';
import { quoteOfDay } from '@/domain/quotes';
import { dayIndicators, tasksForDay } from '@/domain/today';
import { MiloAvatar } from '@/ui/brand';
import { Divider, EditorialHeader, EmptyState, Screen, SectionTitle, T } from '@/ui/components';
import { DailyRituals } from '@/ui/dailyRituals';
import { EveningWellness } from '@/ui/wellnessToday';
import { DayView } from '@/ui/DayView';
import { Fab } from '@/ui/Fab';
import { longDate, weekdayName } from '@/ui/format';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, lining, radius, space } from '@/ui/theme';
import { useNow } from '@/ui/useNow';

export default function TodayScreen() {
  const profile = useProfile();
  const blocks = useCollection('scheduleBlocks');
  const sheet = useTaskSheet();
  const now = useNow(60_000);
  const tz = profile.timezone;
  const today = toLocalDate(now, tz);
  const tasks = useTasksInRange(today, today);

  const cal = useDayCalendar();
  const dayInfo = cal(today);
  const ind = dayIndicators(tasks, blocks, today, profile, workWindow(profile, today, cal));
  const { scheduled, unscheduled } = tasksForDay(tasks, today, tz);
  const links = useCollection('overlapLinks');
  const conflicts = unresolvedConflicts(scheduled, tz, links);
  const empty = scheduled.length === 0 && unscheduled.length === 0;

  // Ritualuri: Morning Briefing (după 07:00) și Evening Review (după 22:00), generate o dată pe zi.
  const store = useStore();
  const messages = useCollection('messages');
  const rituals = useCollection('rituals');
  const due = dueRitual(rituals, now, tz);
  const key = due ? ritualKey(due, now, tz) : null;
  const ritualMsg = key ? findRitual(messages, key) : undefined;
  const [ritualState, setRitualState] = useState<{ key: string | null; state: 'loading' | 'failed' } | null>(null);
  useEffect(() => {
    if (!due || !key || ritualMsg || !getAccessCode() || ritualState?.key === key) return;
    setRitualState({ key, state: 'loading' });
    generateRitual(store, profile, miloClient, due)
      .then((m) => setRitualState(m ? null : { key, state: 'failed' }))
      .catch(() => setRitualState({ key, state: 'failed' }));
  }, [due, key, ritualMsg, ritualState?.key, store, profile]);
  const unreadCount = useCollection('notifications').filter((n) => n.status === 'delivered').length;

  // Deschiderea dintr-o notificare: /?task=ID → detaliile activității.
  const { task: taskParam } = useLocalSearchParams<{ task?: string }>();
  useEffect(() => {
    if (!taskParam) return;
    const t = resolveTask(store, taskParam);
    if (t) sheet.open({ task: t });
    router.setParams({ task: undefined });
  }, [taskParam, store, sheet]);
  const cardLabel = due === 'morning' ? 'Morning briefing' : due === 'evening' ? 'Evening review' : 'Rezumatul zilei';
  const cardText = ritualMsg?.text ?? briefing(ind, scheduled.length + unscheduled.length, conflicts.length);

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={{ height: space.xl }} />
        <EditorialHeader
          compact
          script
          overline={longDate(today)}
          title={weekdayName(today)}
          right={
            <>
              <IconButton label="Caută" onPress={() => router.push('/search')}>
                <Search size={22} color={colors.ink} strokeWidth={1.4} />
              </IconButton>
              <IconButton label={`Notificări${unreadCount ? `, ${unreadCount} noi` : ''}`} onPress={() => router.push('/notifications')}>
                <Bell size={24} color={colors.ink} strokeWidth={1.4} />
                {unreadCount ? <View style={styles.badge} /> : null}
              </IconButton>
              <IconButton label="Setări" onPress={() => router.push('/settings')}>
                <Settings2 size={22} color={colors.ink} strokeWidth={1.4} />
              </IconButton>
            </>
          }
        />

        <Pressable onPress={() => router.push({ pathname: '/schedule', params: { date: today } })} accessibilityRole="link" accessibilityLabel={`${dayTypeText(dayInfo)}. Schimbă tipul zilei`} hitSlop={10} style={styles.dayType}>
          <View style={[styles.dayDot, { backgroundColor: dayInfo.working ? colors.primary : colors.clay }]} />
          <T v="label" style={{ fontSize: 13, flexShrink: 1 }}>{dayTypeText(dayInfo)}</T>
        </Pressable>

        <T style={styles.quote} accessibilityLabel={`Gândul zilei: ${quoteOfDay(today)}`}>„{quoteOfDay(today)}”</T>

        <View style={styles.milo}>
          <MiloAvatar size={34} mood={ritualState?.state === 'loading' ? 'thinking' : conflicts.length ? 'worried' : 'relaxed'} />
          <View style={{ flex: 1 }}>
            <View style={styles.miloHead}>
              <T v="itemTitle">Milo</T>
              <T v="label" style={{ fontStyle: 'italic' }}>{cardLabel}</T>
            </View>
            <T style={styles.miloText}>{cardText}</T>
            {ritualState?.key === key && ritualState?.state === 'loading' ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Milo pregătește {due === 'evening' ? 'bilanțul de seară' : 'rezumatul de dimineață'}…</T> : null}
            {due === 'evening' ? <EveningWellness /> : null}
            {due === 'evening' && ritualMsg ? (
              <Pressable onPress={() => router.push({ pathname: '/milo', params: { draft: 'Ajută-mă să organizez pentru mâine ce a rămas nefinalizat azi.' } })} accessibilityRole="button" style={{ marginTop: 6, minHeight: 36, justifyContent: 'center' }}>
                <T v="label" style={{ color: colors.primary, fontFamily: fonts.sansSemi }}>Planifică mâine cu Milo →</T>
              </Pressable>
            ) : null}
          </View>
        </View>

        <DailyRituals today={today} />
        <Divider />

        <SectionTitle
          small
          title="Programul meu"
          action={
            <Pressable onPress={() => router.push('/planner')} accessibilityRole="link" style={styles.link}>
              <T v="label" style={{ color: colors.ink }}>Vezi în calendar</T>
              <ArrowRight size={16} color={colors.ink} strokeWidth={1.4} />
            </Pressable>
          }
        />
        {empty ? (
          <EmptyState title="Ziua e liberă deocamdată." body="Apasă + sau atinge o oră din grila de mai jos ca să adaugi ceva. Timpul liber e legitim." />
        ) : null}
        <DayView date={today} now={now} scale={0.9} soft />
      </Screen>
      <Fab onPress={() => sheet.open({ date: today })} />
    </View>
  );
}

/** Rezumat determinist din date (nu AI). Milo cu AI se activează în etapa 2. */
function briefing(ind: ReturnType<typeof dayIndicators>, count: number, conflicts: number) {
  if (count === 0) return 'Nu ai nimic planificat azi. Timpul liber e legitim — îl păstrăm așa.';
  const pr = ind.prioritiesTotal ? `${ind.prioritiesTotal} ${ind.prioritiesTotal === 1 ? 'prioritate' : 'priorități'}` : 'nicio prioritate marcată';
  const base = `Astăzi ai ${pr}, ${count} ${count === 1 ? 'activitate' : 'activități'} și ${formatDuration(ind.freeMinutes)} pentru tine.`;
  if (conflicts) return `${base} Atenție: ${conflicts === 1 ? 'două activități se suprapun' : `${conflicts} suprapuneri`} — le-am marcat.`;
  return base;
}

function IconButton({ children, label, onPress }: { children: React.ReactNode; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={styles.iconBtn}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  milo: { flexDirection: 'row', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg, borderRadius: radius.lg, backgroundColor: colors.surfaceMilo, marginBottom: space.lg },
  dayType: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', marginTop: -space.lg, marginBottom: space.sm },
  dayDot: { width: 6, height: 6, borderRadius: 3 },
  miloHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 },
  quote: { fontFamily: fonts.serifItalic, fontSize: 18, lineHeight: 25, color: colors.muted, marginTop: space.xs, marginBottom: space.lg, paddingRight: space.lg },
  miloText: { ...lining, fontFamily: fonts.serifItalic, fontSize: 17, lineHeight: 22, color: colors.ink },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.warning, borderWidth: 1.5, borderColor: colors.surface },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
});
