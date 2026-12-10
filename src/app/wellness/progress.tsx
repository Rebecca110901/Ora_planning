/**
 * My Progress — evoluția pe termen lung: tratament, apă, mișcare, somn, energie, concentrare, investigații.
 * Minimalist, fără clasamente sau vină.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { scheduledOn } from '@/domain/dose';
import { addDays, toLocalDate } from '@/domain/time';
import { accentOf, isTreatment, treatmentProgress } from '@/domain/treatment';
import type { CheckinKey, LocalDate } from '@/domain/types';
import { checkinSeries, fmtHours, MOVE_GOALS, sleepStats, splitDay, waterStats } from '@/domain/wellnessDaily';
import { EditorialHeader, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, Chip, Chips, ProgressBar } from '@/ui/kit';
import { colors, fonts, hairline, lining, space } from '@/ui/theme';
import { BLUE_DEEP, LAVENDER } from '@/ui/wellnessToday';

const MESSAGES = ['Small steps, meaningful changes.', 'Consistency over perfection.', 'Taking care of yourself is productive, too.', 'A little better every day.', 'Rest is part of progress.'];
type Period = 'week' | 'month' | 'quarter';

function range(p: Period, today: LocalDate): [LocalDate, LocalDate, LocalDate, LocalDate] {
  const n = p === 'week' ? 7 : p === 'month' ? 30 : 90;
  const from = addDays(today, -(n - 1));
  return [from, today, addDays(from, -n), addDays(from, -1)];
}

export default function Progress() {
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [p, setP] = useState<Period>('week');
  const sups = useCollection('supplements').filter((x) => !x.deletedAt);
  const logs = useCollection('doseLogs').filter((x) => !x.deletedAt);
  const water = useCollection('hydrationLogs');
  const workouts = useCollection('workouts');
  const sleep = useCollection('sleepLogs');
  const checkins = useCollection('wellnessCheckins');
  const health = useCollection('healthItems').filter((x) => !x.deletedAt);
  const settings = useCollection('wellnessSettings').filter((x) => !x.deletedAt)[0];
  const [from, to, pFrom, pTo] = range(p, today);
  const days = (a: LocalDate, b: LocalDate) => { const xs: LocalDate[] = []; for (let d = a; d <= b; d = addDays(d, 1)) xs.push(d); return xs; };

  // Consecvența tratamentului în perioadă (zilele de pauză nu contează; azi doar dacă e deja bifat).
  const consistency = (a: LocalDate, b: LocalDate) => {
    let due = 0, taken = 0;
    for (const s of sups.filter(isTreatment)) for (const d of days(a, b)) {
      if (!scheduledOn(s, d)) continue;
      const t = logs.filter((l) => l.supplementId === s.id && l.date === d && l.status === 'taken').length;
      if (d === today && t < s.slots.length) continue;
      due += s.slots.length; taken += Math.min(s.slots.length, t);
    }
    return due ? taken / due : null;
  };
  const move = (a: LocalDate, b: LocalDate) => {
    const g = settings?.moveGoals ?? MOVE_GOALS;
    const xs = days(a, b).map((d) => splitDay(workouts, d, g.dailyMin));
    return { active: xs.filter((x) => x.daily >= g.dailyMin).length, minutes: xs.reduce((s, x) => s + x.total, 0), intense: xs.reduce((s, x) => s + x.intense, 0) };
  };
  const c = consistency(from, to), cPrev = consistency(pFrom, pTo);
  const w = waterStats(water, from, to, today), wPrev = waterStats(water, pFrom, pTo, today);
  const m = move(from, to), mPrev = move(pFrom, pTo);
  const sl = sleepStats(sleep, from, to), slPrev = sleepStats(sleep, pFrom, pTo);
  const treatments = sups.filter((s) => isTreatment(s) && !s.needsConfirmation && s.startDate <= today);
  const msg = MESSAGES[(Number(today.slice(8)) + p.length) % MESSAGES.length];
  const cmp = (a: number | null, b: number | null, unit = '') => (a == null || b == null || !b ? '' : a === b ? 'la fel ca înainte' : `${a > b ? '↑' : '↓'} față de perioada trecută${unit}`);

  return (
    <Screen>
      <BackButton fallback="/wellness" />
      <EditorialHeader title="My Progress." compact />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>{msg}</T>
      <Chips>{([['week', 'Săptămână'], ['month', 'Lună'], ['quarter', 'Ultimele 3 luni']] as const).map(([k, l]) => <Chip key={k} label={l} selected={p === k} onPress={() => setP(k)} />)}</Chips>
      <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>{longDate(from)} – {longDate(to)}</T>

      <Section title="Tratament">
        <Big n={c == null ? '—' : `${Math.round(c * 100)}%`} l="consecvență" sub={cmp(c, cPrev)} />
        {treatments.map((s) => {
          const tp = treatmentProgress(s, logs, today);
          return (
            <View key={s.id} style={{ marginTop: space.sm }}>
              <View style={{ flexDirection: 'row' }}><T v="label" style={{ flex: 1, color: colors.ink }} numberOfLines={1}>{s.name}</T><T v="label" style={{ fontSize: 12, ...lining }}>{tp.taken}/{tp.total}</T></View>
              <ProgressBar value={tp.total ? tp.taken / tp.total : 0} color={accentOf(s)} height={3} label={s.name} />
            </View>
          );
        })}
      </Section>

      <Section title="Hidratare">
        <Big n={`${w.avg} ml`} l="media pe zi" sub={cmp(w.avg, wPrev.avg)} />
        <Spark values={days(from, to).slice(-30).map((d) => water.filter((x) => !x.deletedAt && x.date === d).reduce((s, x) => s + x.ml, 0))} color={BLUE_DEEP} />
      </Section>

      <Section title="Mișcare">
        <View style={{ flexDirection: 'row' }}>
          <Big n={`${m.active}`} l="zile cu 30 min" sub={cmp(m.active, mPrev.active)} />
          <Big n={`${m.minutes}`} l="minute în total" />
          <Big n={`${m.intense}`} l="minute mediu-intense" />
        </View>
      </Section>

      <Section title="Somn">
        <View style={{ flexDirection: 'row' }}>
          <Big n={sl.avgMin != null ? fmtHours(sl.avgMin) : '—'} l="media pe noapte" sub={cmp(sl.avgMin, slPrev.avgMin)} />
          <Big n={sl.avgQuality != null ? sl.avgQuality.toFixed(1).replace('.', ',') : '—'} l="calitate (1–5)" />
        </View>
      </Section>

      <Section title="Cum te simți">
        {(['energy', 'focus', 'mood'] as CheckinKey[]).map((k) => {
          const series = checkinSeries(checkins, k, p === 'week' ? addDays(today, -56) : from, to);
          return (
            <View key={k} style={{ marginTop: space.sm }}>
              <T v="label" style={{ color: colors.ink }}>{k === 'energy' ? 'Energie' : k === 'focus' ? 'Concentrare' : 'Stare de spirit'}</T>
              {series.length ? <Spark values={series.map((x) => x.v)} max={5} color={LAVENDER} dots /> : <T v="label" style={{ fontSize: 12 }}>Apare după primul check-in de duminică.</T>}
            </View>
          );
        })}
      </Section>

      <Section title="Health Journey">
        <Big n={`${health.filter((x) => x.done).length}/${health.length || 0}`} l="investigații și repere finalizate" />
      </Section>
      <T v="label" style={{ fontSize: 12, marginTop: space.xl }}>Rest is part of progress. Zilele de pauză nu sunt ratări.</T>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={s.section}><T style={s.h}>{title}</T>{children}</View>;
}

function Big({ n, l, sub }: { n: string; l: string; sub?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <T style={{ fontFamily: fonts.serif, fontSize: 28, color: colors.ink, ...lining }}>{n}</T>
      <T v="label" style={{ fontSize: 12 }}>{l}</T>
      {sub ? <T v="label" style={{ fontSize: 11, color: colors.faint }}>{sub}</T> : null}
    </View>
  );
}

function Spark({ values, color, max, dots }: { values: number[]; color: string; max?: number; dots?: boolean }) {
  const top = max ?? Math.max(1, ...values);
  return (
    <View style={s.spark}>
      {values.map((v, i) => (
        <View key={i} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }}>
          {dots ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color, marginBottom: `${Math.round((v / top) * 85)}%` }} />
            : <View style={{ width: '70%', height: `${Math.round((v / top) * 100)}%`, backgroundColor: color, borderRadius: 2, minHeight: v ? 2 : 0 }} />}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  section: { marginTop: space.xl, paddingTop: space.md, borderTopWidth: hairline, borderTopColor: colors.divider },
  h: { fontFamily: fonts.serifItalic, fontSize: 21, color: colors.ink, marginBottom: space.sm },
  spark: { flexDirection: 'row', height: 44, marginTop: space.sm, gap: 1 },
});
