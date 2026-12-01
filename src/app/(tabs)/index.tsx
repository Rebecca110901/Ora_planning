/**
 * Today — etapa 0: antet, rezumat din date reale, trei indicatori calculați determinist.
 * Timeline-ul proporțional, gesturile și bottom sheet-ul sunt livrate în etapa 1.
 */
import { router } from 'expo-router';
import { Bell, Clock, Coffee, Settings2, Target } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { formatDuration, toLocalDate } from '@/domain/time';
import { dayIndicators, tasksForDay } from '@/domain/today';
import { MiloAvatar } from '@/ui/brand';
import { CategoryTag, Divider, EditorialHeader, EmptyState, Screen, SectionTitle, StatusNote, T } from '@/ui/components';
import { hhmm, longDate, weekdayName } from '@/ui/format';
import { categoryColor, colors, radius, space } from '@/ui/theme';
import { useNow } from '@/ui/useNow';

export default function TodayScreen() {
  const profile = useProfile();
  const tasks = useCollection('tasks');
  const blocks = useCollection('scheduleBlocks');
  const categories = useCollection('categories');
  const now = useNow(60_000);
  const tz = profile.timezone;
  const today = toLocalDate(now, tz);

  const ind = dayIndicators(tasks, blocks, today, profile);
  const { scheduled, unscheduled } = tasksForDay(tasks, today, tz);
  const catOf = (id?: string) => categories.find((c) => c.id === id);

  return (
    <Screen>
      <EditorialHeader
        overline={longDate(today)}
        title={weekdayName(today)}
        right={
          <>
            <IconButton label="Notificări" onPress={() => router.push('/module/notifications')}>
              <Bell size={24} color={colors.ink} strokeWidth={1.4} />
            </IconButton>
            <IconButton label="Setări" onPress={() => router.push('/settings')}>
              <Settings2 size={22} color={colors.ink} strokeWidth={1.4} />
            </IconButton>
          </>
        }
      />

      <View style={styles.milo}>
        <MiloAvatar size={40} mood="relaxed" />
        <View style={{ flex: 1 }}>
          <View style={styles.miloHead}>
            <T v="itemTitle">Milo</T>
            <T v="label" style={{ fontStyle: 'italic' }}>Rezumatul zilei</T>
          </View>
          <T v="body" style={{ fontFamily: 'CormorantGaramond_500Medium_Italic', fontSize: 19, lineHeight: 25, fontVariant: ['lining-nums'] }}>
            {briefing(ind, scheduled.length + unscheduled.length)}
          </T>
        </View>
      </View>

      <View style={styles.indicators} accessibilityRole="summary">
        <Indicator icon={<Target size={20} color={colors.muted} strokeWidth={1.4} />} label="Priorități" value={`${ind.prioritiesDone}/${ind.prioritiesTotal}`}
          sub={ind.prioritiesTotal ? undefined : 'niciuna marcată'} progress={ind.prioritiesTotal ? ind.prioritiesDone / ind.prioritiesTotal : 0} />
        <View style={styles.vr} />
        <Indicator icon={<Clock size={20} color={colors.muted} strokeWidth={1.4} />} label="Planificat" value={formatDuration(ind.plannedMinutes)} sub={`${ind.plannedCount} activități`} />
        <View style={styles.vr} />
        <Indicator icon={<Coffee size={20} color={colors.muted} strokeWidth={1.4} />} label="Timp liber" value={formatDuration(ind.freeMinutes)} sub={`între ${profile.dayStart}–${profile.dayEnd}`} />
      </View>
      <Divider />

      <SectionTitle title="Programul meu" />
      {scheduled.length === 0 && unscheduled.length === 0 ? (
        <EmptyState
          title="Ziua e liberă deocamdată."
          body="Adăugarea activităților vine în etapa 1. Până atunci poți încărca date demo din Setări ca să vezi cum arată."
        />
      ) : (
        <>
          {scheduled.map((t) => {
            const c = catOf(t.categoryId);
            return (
              <View key={t.id} style={styles.item} accessible accessibilityLabel={`${hhmm(t.start!, tz)}, ${t.title}${t.status === 'done' ? ', finalizat' : ''}${t.isPriority ? ', prioritate' : ''}`}>
                <T v="time" style={{ width: 70 }}>{hhmm(t.start!, tz)}</T>
                <View style={[styles.catLine, { backgroundColor: categoryColor(c?.color) }]} />
                <View style={{ flex: 1 }}>
                  <T v="itemTitle" style={t.status === 'done' ? { color: colors.muted } : undefined}>{t.title}</T>
                  {c ? <CategoryTag name={c.name} color={categoryColor(c.color)} /> : null}
                </View>
                {t.isPriority ? <T v="meta" style={{ color: colors.primary }}>Prioritate</T> : null}
                {t.status === 'done' ? <T v="meta">Gata</T> : null}
              </View>
            );
          })}
          {unscheduled.length > 0 ? (
            <>
              <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Neprogramate</T>
              {unscheduled.map((t) => (
                <View key={t.id} style={styles.item}>
                  <T v="itemTitle">{t.title}</T>
                </View>
              ))}
            </>
          ) : null}
          <StatusNote>
            Lista de mai sus citește datele reale salvate pe dispozitiv. Timeline-ul proporțional cu durata, gesturile (swipe, long press) și editarea vin în etapa 1.
          </StatusNote>
        </>
      )}
    </Screen>
  );
}

/** Rezumat determinist din date (nu AI). Milo cu AI se activează în etapa 2. */
function briefing(ind: ReturnType<typeof dayIndicators>, count: number) {
  if (count === 0) return 'Nu ai nimic planificat azi. Timpul liber e legitim — îl păstrăm așa.';
  const pr = ind.prioritiesTotal ? `${ind.prioritiesTotal} ${ind.prioritiesTotal === 1 ? 'prioritate' : 'priorități'}` : 'nicio prioritate marcată';
  return `Astăzi ai ${pr}, ${count} activități și ${formatDuration(ind.freeMinutes)} de timp liber.`;
}

function Indicator({ icon, label, value, sub, progress }: { icon: React.ReactNode; label: string; value: string; sub?: string; progress?: number }) {
  return (
    <View style={styles.indicator} accessible accessibilityLabel={`${label}: ${value}${sub ? `, ${sub}` : ''}`}>
      <View style={styles.indHead}>{icon}<T v="label" style={{ color: colors.ink }}>{label}</T></View>
      <T v="title" style={{ marginTop: 2 }}>{value}</T>
      {progress !== undefined ? (
        <View style={styles.track}><View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} /></View>
      ) : null}
      {sub ? <T v="label" style={{ marginTop: 2, fontSize: 13 }}>{sub}</T> : null}
    </View>
  );
}

function IconButton({ children, label, onPress }: { children: React.ReactNode; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={styles.iconBtn}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  milo: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surfaceMilo, marginBottom: space.xl },
  miloHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 },
  indicators: { flexDirection: 'row', paddingBottom: space.lg },
  indicator: { flex: 1, alignItems: 'center' },
  indHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  vr: { width: 1, backgroundColor: colors.divider, marginVertical: space.sm },
  track: { height: 4, width: '70%', backgroundColor: colors.divider, borderRadius: 2, marginTop: 6, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.primary },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider, minHeight: 60 },
  catLine: { width: 3, alignSelf: 'stretch', borderRadius: 2 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
