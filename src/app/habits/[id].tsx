/**
 * Detaliul unui obicei: statistici (consecvență, serie, cea mai bună, total) cu explicație,
 * tracker lunar cu legendă, evoluție săptămânală, pauze, editarea oricărei zile.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import {
  addPause, addToHabit, clearLog, confirmSuccess, DAY_STATE_LABEL, dayState, deleteHabit, HABIT_TYPE_LABEL, habitStats, logFor, markMissed,
  isPaused, removePause, resumeFromToday, setHabitValue, toggleHabit, updateHabit,
} from '@/domain/habits';
import { addDays, toLocalDate, weekday } from '@/domain/time';
import type { Habit, LocalDate } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { longDate, monthName } from '@/ui/format';
import { HabitForm, HabitIcon, MonthTracker, TrackerLegend, useHabitRun } from '@/ui/habitsUi';
import { BackButton, BottomSheet, DateField, Field, Input, kitStyles, Stat } from '@/ui/kit';
import { categoryColor, colors, space } from '@/ui/theme';

export default function HabitScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const h = useCollection('habits').find((x) => x.id === id && !x.deletedAt);
  if (!h) {
    return (
      <Screen bottomInset={48}>
        <BackButton fallback="/habits" />
        <EmptyState title="Obiceiul nu mai există." />
      </Screen>
    );
  }
  return <Detail h={h} />;
}

function freqLabel(h: Habit) {
  if (h.frequency.kind === 'daily') return 'zilnic';
  if (h.frequency.kind === 'per_week') return `de ${h.frequency.times} ori pe săptămână`;
  const n = ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'];
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => (h.frequency as { days: number[] }).days.includes(d)).map((d) => n[d]).join(', ');
}

function Detail({ h }: { h: Habit }) {
  const store = useStore();
  const profile = useProfile();
  const run = useHabitRun();
  const today = toLocalDate(new Date(), profile.timezone);
  const logs = useCollection('habitLogs');
  const goals = useCollection('goals');
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }));
  const [day, setDay] = useState<LocalDate | null>(null);
  const [editing, setEditing] = useState(false);
  const [pausing, setPausing] = useState<{ from: string; to: string; reason: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const st = habitStats(h, logs, today, profile.weekStartsOn);
  const goal = h.goalId ? goals.find((g) => g.id === h.goalId) : undefined;
  const color = categoryColor(h.color);

  const shiftMonth = (d: number) => setYm(({ y, m }) => { const t = m + d; return t < 1 ? { y: y - 1, m: 12 } : t > 12 ? { y: y + 1, m: 1 } : { y, m: t }; });
  const isCurrentMonth = ym.y === Number(today.slice(0, 4)) && ym.m === Number(today.slice(5, 7));

  // Evoluție: ultimele 8 săptămâni
  const wsToday = addDays(today, -((weekday(today) - profile.weekStartsOn + 7) % 7));
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(wsToday, -7 * (7 - i)));
  const weekVals = weeks.map((w) => {
    const ds = Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((d) => d <= today);
    if (h.type === 'quantity' || h.type === 'duration') return ds.reduce((s, d) => s + (logFor(logs, h.id, d)?.value ?? 0), 0) / Math.max(1, ds.length);
    return ds.filter((d) => dayState(h, d, logs, today) === 'done').length;
  });
  const goalLine = h.type === 'quantity' || h.type === 'duration' ? h.target ?? null : h.frequency.kind === 'per_week' ? h.frequency.times : h.frequency.kind === 'weekdays' ? h.frequency.days.length : 7;
  const maxV = Math.max(1, goalLine ?? 0, ...weekVals);

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={64}>
        <BackButton fallback="/habits" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm }}>
          <HabitIcon h={h} size={22} art={48} />
          <T v="meta">{HABIT_TYPE_LABEL[h.type]} · {freqLabel(h)}{h.archived ? ' · arhivat' : ''}</T>
        </View>
        <EditorialHeader title={h.title} compact small />
        {goal ? (
          <Pressable onPress={() => router.push({ pathname: '/goals/[id]', params: { id: goal.id } })} accessibilityRole="link" style={{ marginTop: -space.sm, marginBottom: space.md }}>
            <T v="label">Servește obiectivul „{goal.title}” →</T>
          </Pressable>
        ) : null}

        <View style={styles.stats}>
          <Stat value={st.consistency == null ? '—' : `${Math.round(st.consistency * 100)}%`} label="Consecvență" />
          <Stat value={st.streak} label={`Serie (${st.streakUnit})`} />
          <Stat value={st.best} label="Cea mai bună" />
        </View>
        <T v="label" style={{ marginTop: space.sm }}>Total: {st.totalLabel}.</T>
        <T v="label" style={{ fontSize: 13, marginTop: 4 }}>{st.explanation}</T>

        <View style={styles.monthHead}>
          <Pressable onPress={() => shiftMonth(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
          <T v="heading" style={{ flex: 1, textAlign: 'center', fontSize: 22 }}>{monthName(ym.m)} {ym.y}</T>
          <Pressable onPress={() => shiftMonth(1)} disabled={isCurrentMonth} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, isCurrentMonth && { opacity: 0.25 }]}><ChevronRight size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
        </View>
        <MonthTracker h={h} year={ym.y} month={ym.m} logs={logs} today={today} weekStartsOn={profile.weekStartsOn} onDay={setDay} />
        <TrackerLegend color={color} />
        <T v="label" style={{ fontSize: 12, marginTop: 6 }}>Atinge o zi ca s-o corectezi.</T>

        <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Evoluție · ultimele 8 săptămâni</T>
        <View style={styles.chart} accessible accessibilityLabel={`Evoluție săptămânală: ${weekVals.map((v) => Math.round(v * 10) / 10).join(', ')}`}>
          {goalLine ? <View style={[styles.goalLine, { bottom: (goalLine / maxV) * 96 }]}><T v="label" style={styles.goalLabel}>țintă</T></View> : null}
          {weekVals.map((v, i) => (
            <View key={i} style={styles.barCol}>
              <View style={[styles.bar, { height: Math.max(2, (v / maxV) * 96), backgroundColor: i === weekVals.length - 1 ? color : categoryColor(h.color) + 'AA' }]} />
              <T v="label" style={{ fontSize: 10 }}>{Number(weeks[i].slice(8))}.{Number(weeks[i].slice(5, 7))}</T>
            </View>
          ))}
        </View>
        <T v="label" style={{ fontSize: 12 }}>{h.type === 'quantity' || h.type === 'duration' ? `Media zilnică (${h.unit ?? 'min'}) pe săptămână.` : 'Zile reușite pe săptămână.'}</T>

        <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Pauze</T>
        <T v="label" style={{ marginBottom: space.sm }}>Pentru concedii, boală sau perioade încărcate. Nu rup seria și nu intră în statistici.</T>
        {h.pauses.map((p, i) => (
          <View key={i} style={kitStyles.row}>
            <T v="body" style={{ flex: 1 }}>{longDate(p.from)} – {longDate(p.to)}{p.reason ? ` · ${p.reason}` : ''}</T>
            <Pressable onPress={() => run(() => removePause(store, h, i), 'Pauză ștearsă.')} accessibilityRole="button" accessibilityLabel="Șterge pauza" style={kitStyles.iconBtn}><Trash2 size={16} color={colors.muted} strokeWidth={1.5} /></Pressable>
          </View>
        ))}
        {pausing ? (
          <View style={kitStyles.box}>
            <Field label="De la"><DateField value={pausing.from} onChange={(v) => v && setPausing({ ...pausing, from: v })} label="Începutul pauzei" defaultDate={today} /></Field>
            <Field label="Până la"><DateField value={pausing.to} onChange={(v) => v && setPausing({ ...pausing, to: v })} label="Sfârșitul pauzei" defaultDate={addDays(today, 6)} /></Field>
            <Field label="Motiv (opțional)"><Input value={pausing.reason} onChangeText={(reason) => setPausing({ ...pausing, reason })} placeholder="ex. concediu" maxLength={80} accessibilityLabel="Motivul pauzei" /></Field>
            <View style={kitStyles.actions}>
              <Button label="Salvează pauza" onPress={async () => { if (await run(() => addPause(store, h, pausing.from, pausing.to, pausing.reason), 'Pauză adăugată.')) setPausing(null); }} />
              <Button label="Renunț" variant="ghost" onPress={() => setPausing(null)} />
            </View>
          </View>
        ) : isPaused(h, today) ? (
          <View style={{ alignSelf: 'flex-start' }}><Button label="Reia de azi" onPress={() => run(() => resumeFromToday(store, h, today), 'Reluat de azi. Zilele de pauză rămân în istoric.')} /></View>
        ) : (
          <View style={{ alignSelf: 'flex-start' }}><Button label="Pune pe pauză" variant="ghost" onPress={() => setPausing({ from: today, to: addDays(today, 6), reason: '' })} /></View>
        )}

        <View style={kitStyles.actions}>
          <Button label="Editează" variant="ghost" onPress={() => setEditing(true)} />
          <Button label={h.archived ? 'Reactivează' : 'Arhivează'} variant="ghost" onPress={() => run(() => updateHabit(store, h, { archived: !h.archived }), h.archived ? 'Reactivat.' : 'Arhivat. Istoricul rămâne.')} />
          {confirmDel
            ? <Button label="Confirm: șterge și istoricul" variant="danger" onPress={async () => { if (await run(() => deleteHabit(store, h), 'Obicei șters.')) router.replace('/habits'); }} />
            : <Button label="Șterge" variant="danger" onPress={() => setConfirmDel(true)} />}
        </View>
        {confirmDel ? <T v="label" style={{ marginTop: space.sm }}>Se șterge și tot istoricul. Dacă vrei doar să nu-l mai urmărești, alege „Arhivează”.</T> : null}
      </Screen>
      {editing ? <HabitForm habit={h} onClose={() => setEditing(false)} /> : null}
      {day ? <DayEditor h={h} date={day} today={today} onClose={() => setDay(null)} /> : null}
    </View>
  );
}

function DayEditor({ h, date, today, onClose }: { h: Habit; date: LocalDate; today: LocalDate; onClose: () => void }) {
  const store = useStore();
  const run = useHabitRun();
  const logs = useCollection('habitLogs');
  const st = dayState(h, date, logs, today);
  const log = logFor(logs, h.id, date);
  const [value, setValue] = useState(log ? String(log.value) : '');
  const numeric = h.type === 'quantity' || h.type === 'duration' || h.type === 'limit';
  return (
    <BottomSheet title={longDate(date)} onClose={onClose}>
      <T v="body">Stare: {DAY_STATE_LABEL[st]}</T>
      {numeric ? (
        <Field label={`Valoare${h.unit ? ` (${h.unit})` : h.type === 'duration' ? ' (min)' : ''}`}>
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <View style={{ flex: 1 }}><Input value={value} onChangeText={setValue} keyboardType="decimal-pad" accessibilityLabel="Valoarea zilei" /></View>
            <Button label="Salvează" disabled={!value.trim()} onPress={() => run(() => setHabitValue(store, h, date, Number(value.replace(',', '.'))), 'Corectat.')} />
          </View>
          {h.quickAdd ? <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label={`+${h.quickAdd}`} variant="ghost" onPress={() => run(() => addToHabit(store, h, date, h.quickAdd!), 'Adăugat.')} /></View> : null}
        </Field>
      ) : null}
      <View style={kitStyles.actions}>
        {h.type === 'check' || h.type === 'frequency' || h.type === 'routine' ? (
          <Button label={st === 'done' ? 'Debifează' : 'Marchează realizat'} onPress={() => run(() => toggleHabit(store, h, date), 'Actualizat.')} />
        ) : null}
        {h.type === 'quit' || h.type === 'limit' ? <Button label="Zi reușită" onPress={() => run(() => confirmSuccess(store, h, date), 'Actualizat.')} /> : null}
        {st !== 'missed' ? <Button label="Nerealizat" variant="ghost" onPress={() => run(() => markMissed(store, h, date), 'Notat ca nerealizat.')} /> : null}
        {log ? <Button label="Șterge înregistrarea" variant="ghost" onPress={() => run(() => clearLog(store, h, date), 'Ziua e din nou neînregistrată.')} /> : null}
      </View>
      <T v="label" style={{ fontSize: 13, marginTop: space.md }}>„Neînregistrat” nu se socotește nici reușită, nici ratare.</T>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.lg, marginTop: space.md },
  monthHead: { flexDirection: 'row', alignItems: 'center', marginTop: space.xl, marginBottom: space.sm },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 6, marginBottom: space.xs, position: 'relative' },
  barCol: { flex: 1, alignItems: 'center', gap: 4, justifyContent: 'flex-end' },
  bar: { width: '70%', borderRadius: 4 },
  goalLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.ink, opacity: 0.4, marginBottom: 18 },
  goalLabel: { position: 'absolute', right: 0, top: -16, fontSize: 10 },
});
