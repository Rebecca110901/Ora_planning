/**
 * My habits. — data (cu navigare pentru corecturi), inelul zilei (realizate / datorate),
 * obiceiurile cu interacțiunea potrivită tipului și rutinele.
 */
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { habitStats, routineDone, routineMinutes, todayRing } from '@/domain/habits';
import { addDays, toLocalDate } from '@/domain/time';
import type { Habit, Routine } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { longDate, weekdayName } from '@/ui/format';
import { HabitForm, HabitRow, Ring, RoutineForm, RoutineRunner } from '@/ui/habitsUi';
import { BackButton, kitStyles } from '@/ui/kit';
import { colors, hairline, space } from '@/ui/theme';

export default function HabitsScreen() {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [date, setDate] = useState(today);
  const habits = useCollection('habits').filter((h) => !h.deletedAt).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
  const logs = useCollection('habitLogs');
  const routines = useCollection('routines').filter((r) => !r.deletedAt && !r.archived);
  useCollection('routineLogs');
  const [form, setForm] = useState<Habit | 'new' | null>(null);
  const [rForm, setRForm] = useState<Routine | 'new' | null>(null);
  const [runner, setRunner] = useState<Routine | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const active = habits.filter((h) => !h.archived);
  const archived = habits.filter((h) => h.archived);
  const ring = todayRing(active, logs, date, profile.weekStartsOn);
  const bestStreak = active.map((h) => ({ h, s: habitStats(h, logs, today, profile.weekStartsOn, 60) })).sort((a, b) => b.s.streak - a.s.streak)[0];

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={48}>
        <BackButton />
        <EditorialHeader title="My habits." />

        <View style={styles.dateRow}>
          <Pressable onPress={() => setDate(addDays(date, -1))} accessibilityRole="button" accessibilityLabel="Ziua anterioară" style={kitStyles.iconBtn}>
            <ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} />
          </Pressable>
          <Pressable onPress={() => setDate(today)} style={{ flex: 1, alignItems: 'center' }} accessibilityRole="button" accessibilityHint="Revino la azi">
            <T v="overline">{date === today ? 'Azi' : weekdayName(date)}</T>
            <T v="label">{longDate(date)}</T>
          </Pressable>
          <Pressable onPress={() => setDate(addDays(date, 1))} disabled={date >= today} accessibilityRole="button" accessibilityLabel="Ziua următoare" style={[kitStyles.iconBtn, date >= today && { opacity: 0.25 }]}>
            <ChevronRight size={22} color={colors.ink} strokeWidth={1.5} />
          </Pressable>
        </View>

        {active.length ? (
          <View style={styles.ringRow}>
            <Ring done={ring.done} due={ring.due} />
            <View style={{ flex: 1, gap: 4 }}>
              <T v="body">{ring.due === 0 ? 'Nimic datorat azi.' : ring.done === ring.due ? 'Toate gata. Frumos.' : `${ring.due - ring.done} ${ring.due - ring.done === 1 ? 'a rămas' : 'au rămas'} pentru ${date === today ? 'azi' : 'ziua aceasta'}.`}</T>
              {bestStreak && bestStreak.s.streak > 1 ? <T v="label">Cea mai lungă serie activă: {bestStreak.h.title}, {bestStreak.s.streak} {bestStreak.s.streakUnit}.</T> : null}
              <T v="label" style={{ fontSize: 12 }}>Obiceiurile săptămânale nu apar ca datorie în zilele libere.</T>
            </View>
          </View>
        ) : null}

        {active.length === 0 ? (
          <EmptyState title="Niciun obicei încă." body="Bifare simplă, cantitate (ex. apă), durată, de N ori pe săptămână, limitare, renunțare sau rutină cu pași." action={<Button label="Obicei nou" onPress={() => setForm('new')} />} />
        ) : (
          active.map((h) => (
            <HabitRow key={h.id} h={h} date={date} today={today} logs={logs}
              onOpen={() => router.push({ pathname: '/habits/[id]', params: { id: h.id } })}
              onRoutine={(r) => setRunner(r)} />
          ))
        )}
        {active.length ? (
          <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}>
            <Button label="Obicei nou" onPress={() => setForm('new')} />
          </View>
        ) : null}

        <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.xs }}>Rutine</T>
        {routines.length === 0 ? <T v="label">O rutină e o listă de pași (ex. dimineața: apă, skincare, 10 min stretching). Poate apărea în planner ca un singur bloc.</T> : null}
        {routines.map((r) => {
          const done = routineDone(store, r.id, date);
          return (
            <Pressable key={r.id} onPress={() => setRunner(r)} style={kitStyles.row} accessibilityRole="button" accessibilityLabel={`${r.title}, ${r.steps.length} pași, ${routineMinutes(r)} minute${done ? ', finalizată' : ''}`}>
              <View style={{ flex: 1 }}>
                <T v="itemTitle" style={{ fontSize: 19, color: done ? colors.muted : colors.ink }}>{r.title}</T>
                <T v="label" style={{ fontSize: 13 }}>
                  {r.steps.length} pași · {routineMinutes(r)} min{r.startTime ? ` · în planner la ${r.startTime}` : r.reminderTime ? ` · reminder ${r.reminderTime}` : ''}{done ? ' · finalizată' : ''}
                </T>
              </View>
              <ChevronRight size={18} color={colors.faint} strokeWidth={1.5} />
            </Pressable>
          );
        })}
        <View style={{ alignSelf: 'flex-start', marginTop: space.md }}>
          <Button label="Rutină nouă" variant="ghost" onPress={() => setRForm('new')} />
        </View>

        {archived.length ? (
          <>
            <Pressable onPress={() => setShowArchived(!showArchived)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: space.xl }}>
              <T v="meta">{showArchived ? 'Ascunde' : 'Arată'} arhivate ({archived.length})</T>
            </Pressable>
            {showArchived ? archived.map((h) => (
              <Pressable key={h.id} onPress={() => router.push({ pathname: '/habits/[id]', params: { id: h.id } })} style={kitStyles.row} accessibilityRole="button">
                <T v="body" style={{ color: colors.muted }}>{h.title}</T>
              </Pressable>
            )) : null}
          </>
        ) : null}
      </Screen>
      {form ? <HabitForm habit={form === 'new' ? undefined : form} onClose={() => setForm(null)} /> : null}
      {rForm ? <RoutineForm routine={rForm === 'new' ? undefined : rForm} onClose={() => setRForm(null)} /> : null}
      {runner ? <RoutineRunner r={runner} date={date} onClose={() => setRunner(null)} onEdit={() => { const r = runner; setRunner(null); setRForm(r); }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dateRow: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: space.xl, paddingVertical: space.lg, marginBottom: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
