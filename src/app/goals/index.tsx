/**
 * My goals. — selector de perioadă, total / în desfășurare / realizate, reflecție cu Milo,
 * listă pe categorii cu descriere, progres (sau eticheta calitativă) și status.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { GOAL_CATEGORIES, GOAL_STATUS_LABEL, goalProgress, inPeriodFilter, periodLabel, type GoalPeriod } from '@/domain/goals';
import { toLocalDate } from '@/domain/time';
import type { Goal } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { MiloAvatar } from '@/ui/brand';
import { GoalForm } from '@/ui/GoalForm';
import { BackButton, Chip, Chips, ProgressBar, Stat } from '@/ui/kit';
import { colors, hairline, radius, space } from '@/ui/theme';

const FILTERS: { value: 'all' | GoalPeriod; label: string }[] = [
  { value: 'all', label: 'Toate' }, { value: 'year', label: 'An' }, { value: 'quarter', label: 'Trimestru' }, { value: 'month', label: 'Lună' }, { value: 'ongoing', label: 'Continue' },
];

export default function GoalsScreen() {
  const profile = useProfile();
  const tz = profile.timezone;
  const today = toLocalDate(new Date(), tz);
  const goals = useCollection('goals').filter((g) => !g.deletedAt);
  const data = { links: useCollection('goalLinks'), projects: useCollection('projects'), milestones: useCollection('milestones'), tasks: useCollection('tasks'), habits: useCollection('habits'), habitLogs: useCollection('habitLogs'), today };
  const [filter, setFilter] = useState<'all' | GoalPeriod>('all');
  const [creating, setCreating] = useState(false);
  const [showClosed, setShowClosed] = useState(false);

  const inFilter = goals.filter((g) => inPeriodFilter(g, filter, today));
  const visible = inFilter.filter((g) => g.status === 'active' || g.status === 'paused' || g.status === 'done' || showClosed);
  const cats = [...GOAL_CATEGORIES, ...new Set(visible.map((g) => g.category).filter((c) => !GOAL_CATEGORIES.includes(c)))];
  const closedCount = inFilter.filter((g) => g.status === 'archived' || g.status === 'abandoned').length;

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={48}>
        <BackButton />
        <EditorialHeader title="My goals." />
        <Chips>{FILTERS.map((f) => <Chip key={f.value} small label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />)}</Chips>
        <View style={styles.stats}>
          <Stat value={inFilter.length} label="Total" />
          <Stat value={inFilter.filter((g) => g.status === 'active').length} label="În desfășurare" />
          <Stat value={inFilter.filter((g) => g.status === 'done').length} label="Realizate" />
        </View>

        {goals.length ? (
          <Pressable
            onPress={() => router.push({ pathname: '/milo', params: { draft: 'Fă-mi o reflecție scurtă despre obiectivele mele: unde progresez, unde nu, și dacă agenda mea zilnică le susține.' } })}
            accessibilityRole="button"
            style={styles.milo}
          >
            <MiloAvatar size={36} animated={false} />
            <T v="label" style={{ flex: 1, color: colors.ink }}>Cere-i lui Milo o reflecție: unde progresezi, unde nu și dacă agenda îți susține obiectivele.</T>
          </Pressable>
        ) : null}

        {visible.length === 0 ? (
          <EmptyState
            title={goals.length ? 'Niciun obiectiv în perioada aleasă.' : 'Niciun obiectiv încă.'}
            body="Obiectivele dau direcția; proiectele și obiceiurile sunt mijloacele, sarcinile sunt pașii. Nu toate trebuie măsurate în procente."
            action={<Button label="Obiectiv nou" onPress={() => setCreating(true)} />}
          />
        ) : (
          <>
            {cats.map((c) => {
              const list = visible.filter((g) => g.category === c).sort((a, b) => order(a) - order(b) || a.createdAt.localeCompare(b.createdAt));
              if (!list.length) return null;
              return (
                <View key={c} style={{ marginTop: space.lg }}>
                  <T v="meta" style={{ marginBottom: space.xs }}>{c}</T>
                  {list.map((g) => {
                    const pr = goalProgress(g, data, tz);
                    return (
                      <Pressable key={g.id} onPress={() => router.push({ pathname: '/goals/[id]', params: { id: g.id } })} accessibilityRole="button" accessibilityLabel={`${g.title}. ${GOAL_STATUS_LABEL[g.status]}. ${pr.label}`} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
                        <T v="itemTitle" style={g.status !== 'active' ? { color: colors.muted } : undefined}>{g.title}</T>
                        {g.description ? <T v="label" numberOfLines={1} style={{ marginTop: 2 }}>{g.description}</T> : null}
                        {g.measure !== 'qualitative' ? <View style={{ marginTop: space.sm }}><ProgressBar value={pr.fraction} label={`Progres ${g.title}`} /></View> : null}
                        <T v="label" style={{ marginTop: 6, fontSize: 13 }}>{GOAL_STATUS_LABEL[g.status]} · {periodLabel(g)} · {pr.label}</T>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
            <View style={{ alignSelf: 'flex-start', marginTop: space.xl }}>
              <Button label="Obiectiv nou" onPress={() => setCreating(true)} />
            </View>
          </>
        )}
        {closedCount ? (
          <Pressable onPress={() => setShowClosed(!showClosed)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: space.xl }}>
            <T v="meta">{showClosed ? 'Ascunde' : 'Arată'} arhivate și abandonate ({closedCount})</T>
          </Pressable>
        ) : null}
      </Screen>
      {creating ? <GoalForm onClose={() => setCreating(false)} /> : null}
    </View>
  );
}

const order = (g: Goal) => ({ active: 0, paused: 1, done: 2, archived: 3, abandoned: 4 })[g.status];

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.lg, marginTop: space.lg, paddingBottom: space.lg, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  row: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  milo: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surfaceMilo, borderRadius: radius.md, padding: space.md, marginTop: space.lg },
});
