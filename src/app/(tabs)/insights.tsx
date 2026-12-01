/**
 * My insights. (spec cap. 13) — săptămână / lună / an, comparat cu perioada anterioară.
 * Doar cifre calculate din datele reale; lipsa datelor e spusă explicit. Ciclul nu intră aici.
 */
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { miloClient } from '@/data/miloClient';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { categoryName, fmtMoney } from '@/domain/finance';
import {
  collectInsightData, estimateAdvice, habitInsights, kitchenInsights, moneyInsights, periodRange, planInsights, postponeInsights,
  previousRange, shiftRange, summaryText, timeInsights, type PeriodKind, type Range,
} from '@/domain/insights';
import { generateReflection, latestReflection } from '@/domain/milo/reflection';
import { formatDuration, toLocalDate } from '@/domain/time';
import type { Collections } from '@/domain/types';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { Donut, Legend } from '@/ui/financeUi';
import { rangeLabel } from '@/ui/format';
import { kitStyles, ProgressBar, Stat, Tabs } from '@/ui/kit';
import { categoryColor, colors, fonts, space } from '@/ui/theme';

const PREV: Record<PeriodKind, string> = { week: 'săpt. trecută', month: 'luna trecută', year: 'anul trecut' };
const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const hours = (m: number) => (m >= 600 ? `${Math.round(m / 60)}h` : formatDuration(m));

function delta(cur: number, prev: number, kind: PeriodKind, fmt: (n: number) => string = String) {
  if (cur === prev) return `la fel ca ${PREV[kind]}`;
  return `${cur > prev ? '+' : '−'}${fmt(Math.abs(cur - prev))} față de ${PREV[kind]}`;
}

function useAllData(from: string, to: string) {
  const c = {
    tasks: useCollection('tasks'), recurrences: useCollection('recurrences'), scheduleBlocks: useCollection('scheduleBlocks'), categories: useCollection('categories'),
    habits: useCollection('habits'), habitLogs: useCollection('habitLogs'), transactions: useCollection('transactions'), financeCategories: useCollection('financeCategories'),
    savingGoals: useCollection('savingGoals'), goals: useCollection('goals'), goalLinks: useCollection('goalLinks'), projects: useCollection('projects'),
    milestones: useCollection('milestones'), mealPlans: useCollection('mealPlans'), recipes: useCollection('recipes'), profile: useCollection('profile'),
  };
  return useMemo(() => collectInsightData(<K extends keyof Collections>(k: K) => ((c as Record<string, unknown[]>)[k] ?? []) as Collections[K][], from, to),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [from, to, ...Object.values(c)]);
}

export default function InsightsScreen() {
  const profile = useProfile();
  const now = new Date();
  const today = toLocalDate(now, profile.timezone);
  const [kind, setKind] = useState<PeriodKind>('week');
  const [range, setRange] = useState<Range>(() => periodRange('week', today, profile.weekStartsOn));
  const prev = previousRange(kind, range, profile.weekStartsOn);
  const d = useAllData(prev.from, range.to);
  const isCurrent = today >= range.from && today <= range.to;

  const t = timeInsights(d, range), tp = timeInsights(d, prev);
  const h = habitInsights(d, range, today), hp = habitInsights(d, prev, today);
  const m = moneyInsights(d, range), mp = moneyInsights(d, prev);
  const p = postponeInsights(d, range, now);
  const plan = planInsights(d, today);
  const k = kitchenInsights(d, range);
  const catName = (id: string | null) => d.categories.find((c) => c.id === id)?.name ?? 'Fără categorie';
  const advice = estimateAdvice(t.estimateVsActual, catName);
  const empty = !t.plannedTasks && !h.rows.length && !m.income && !m.expense && !m.saved;

  const top = t.byCategory.slice(0, 5);
  const restMin = t.byCategory.slice(5).reduce((s, x) => s + x.minutes, 0);
  const timeParts = [
    ...top.map((c) => ({ value: c.minutes, color: categoryColor(d.categories.find((x) => x.id === c.categoryId)?.color), label: catName(c.categoryId) })),
    ...(restMin ? [{ value: restMin, color: colors.faint, label: 'Altele' }] : []),
  ];

  const pick = (v: PeriodKind) => { setKind(v); setRange(periodRange(v, today, profile.weekStartsOn)); };
  const title = kind === 'year' ? range.from.slice(0, 4) : rangeLabel(range.from, range.to);

  return (
    <Screen>
      <EditorialHeader title="My insights." />
      <Tabs value={kind} onChange={(v) => pick(v as PeriodKind)} options={[{ value: 'week', label: 'Săptămână' }, { value: 'month', label: 'Lună' }, { value: 'year', label: 'An' }]} />
      <View style={styles.nav}>
        <Pressable onPress={() => setRange(shiftRange(kind, range, -1, profile.weekStartsOn))} accessibilityRole="button" accessibilityLabel="Perioada anterioară" style={styles.arrow}><ChevronLeft size={22} color={colors.ink} strokeWidth={1.6} /></Pressable>
        <T v="body" style={{ flex: 1, textAlign: 'center', fontFamily: fonts.sansMedium }}>{title}</T>
        <Pressable disabled={isCurrent} onPress={() => setRange(shiftRange(kind, range, 1, profile.weekStartsOn))} accessibilityRole="button" accessibilityLabel="Perioada următoare" style={[styles.arrow, isCurrent && { opacity: 0.3 }]}><ChevronRight size={22} color={colors.ink} strokeWidth={1.6} /></Pressable>
      </View>

      <View style={styles.grid}>
        <Kpi value={String(t.doneTasks)} label="Sarcini finalizate" sub={delta(t.doneTasks, tp.doneTasks, kind)} />
        <Kpi value={hours(t.plannedMinutes)} label="Timp planificat" sub={delta(t.plannedMinutes, tp.plannedMinutes, kind, hours)} />
      </View>
      <View style={styles.grid}>
        <Kpi value={pct(h.average)} label="Consecvență obiceiuri" sub={h.average == null ? 'fără zile înregistrate' : hp.average == null ? `fără date ${PREV[kind]}` : delta(Math.round(h.average * 100), Math.round(hp.average * 100), kind, (n) => `${n} pp`)} />
        <Kpi value={fmtMoney(m.saved, 'RON', { decimals: false })} label="Economisit" sub={delta(m.saved, mp.saved, kind, (n) => fmtMoney(n, 'RON', { decimals: false }))} />
      </View>

      <Reflection kind={kind} range={range} prev={prev} d={d} empty={empty} />

      <Section title="Where my time goes">
        {timeParts.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
            <Donut parts={timeParts} size={140} center={<T v="label" style={{ textAlign: 'center', fontSize: 12 }}>{hours(t.plannedMinutes)}{'\n'}planificat</T>} />
            <Legend items={timeParts.map((x) => ({ label: x.label, value: hours(x.value), color: x.color }))} />
          </View>
        ) : <T v="label">Nicio activitate programată în această perioadă.</T>}
      </Section>

      <Section title="Planificat vs. efectiv">
        <T v="body">{t.doneTasks} din {t.plannedTasks} sarcini finalizate.</T>
        <T v="label" style={{ marginTop: 4 }}>
          {t.measuredCount ? `Durata reală e măsurată la ${t.measuredCount} din ${t.doneCount} sarcini finalizate (cu cronometrul).` : 'Nicio durată măsurată încă — folosește cronometrul ca să compar estimările cu realitatea.'}
        </T>
        {t.estimateVsActual.slice(0, 4).map((x) => (
          <View key={String(x.categoryId)} style={kitStyles.row}>
            <T v="body" style={{ flex: 1 }}>{catName(x.categoryId)}</T>
            <T v="label">estimat {hours(x.estimated)} · real {hours(x.actual)}</T>
          </View>
        ))}
        {advice.map((a) => <T key={a} v="label" style={{ marginTop: space.sm, color: colors.ink }}>{a}</T>)}
      </Section>

      <Section title="Amânări">
        {p.postponedTasks || p.overdue ? (
          <>
            <T v="body">{p.postponedTasks} sarcini amânate ({p.totalPostpones} amânări) · {p.overdue} restante acum</T>
            {p.overdue ? <T v="label" style={{ marginTop: 4 }}>Ca să recuperezi restanțele ai nevoie de aproximativ {hours(p.recoverMinutes)}.</T> : null}
            {p.top.map((x) => <T key={x.id} v="label" style={{ marginTop: 4 }}>· {x.title} — amânată de {x.count} ori</T>)}
          </>
        ) : <T v="label">Nicio amânare în această perioadă.</T>}
      </Section>

      <Section title="Obiceiuri" onMore={() => router.push('/habits')}>
        {h.rows.length ? h.rows.map((x) => (
          <View key={x.habit.id} style={{ marginBottom: space.md }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T v="body">{x.habit.title}</T>
              <T v="label">{x.consistency == null ? `${x.done} zile` : pct(x.consistency)}{x.streak ? ` · serie ${x.streak}` : ''}</T>
            </View>
            <ProgressBar value={x.consistency} color={categoryColor(x.habit.color)} />
            {x.unlogged ? <T v="label" style={{ fontSize: 12, marginTop: 2 }}>{x.unlogged} zile neînregistrate (nu intră în calcul)</T> : null}
          </View>
        )) : <T v="label">Niciun obicei activ.</T>}
      </Section>

      <Section title="Bani" onMore={() => router.push('/finance')}>
        {m.income || m.expense || m.saved ? (
          <>
            <View style={styles.grid}>
              <Stat value={fmtMoney(m.income, 'RON', { decimals: false })} label="Venituri" />
              <Stat value={fmtMoney(m.expense, 'RON', { decimals: false })} label="Cheltuieli" />
            </View>
            <T v="label" style={{ marginTop: space.sm }}>Cheltuieli: {delta(m.expense, mp.expense, kind, (n) => fmtMoney(n, 'RON', { decimals: false }))}.</T>
            {m.byCategory.slice(0, 4).map((c) => (
              <View key={String(c.categoryId)} style={kitStyles.row}>
                <T v="body" style={{ flex: 1 }}>{categoryName(d.financeCategories, c.categoryId)}</T>
                <T v="body">{fmtMoney(c.amount, 'RON', { decimals: false })}</T>
              </View>
            ))}
          </>
        ) : <T v="label">Nicio tranzacție înregistrată în această perioadă.</T>}
      </Section>

      <Section title="Obiective și proiecte">
        {plan.goals.length || plan.projects.length ? (
          <>
            {plan.goals.map((g) => (
              <Pressable key={g.goal.id} onPress={() => router.push(`/goals/${g.goal.id}`)} style={{ marginBottom: space.md }} accessibilityRole="button">
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T v="body">{g.goal.title}</T><T v="label">{g.progress.label}</T></View>
                <ProgressBar value={g.progress.fraction} />
              </Pressable>
            ))}
            {plan.projects.map((x) => (
              <Pressable key={x.project.id} onPress={() => router.push(`/projects/${x.project.id}`)} style={{ marginBottom: space.md }} accessibilityRole="button">
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T v="body">{x.project.title}</T><T v="label">{pct(x.progress)}</T></View>
                <ProgressBar value={x.progress} />
              </Pressable>
            ))}
          </>
        ) : <T v="label">Niciun obiectiv sau proiect activ.</T>}
      </Section>

      <Section title="Echilibru">
        <T v="body">Timp liber în fereastra zilelor: {hours(t.freeMinutes)}</T>
        <T v="label" style={{ marginTop: 4 }}>{t.byCategory.length > 1 ? `Cea mai mare parte a timpului planificat a mers la ${catName(t.byCategory[0].categoryId)} (${Math.round((t.byCategory[0].minutes / Math.max(1, t.byCategory.reduce((s, x) => s + x.minutes, 0))) * 100)}%).` : 'Prea puține date pentru o comparație între domenii.'}</T>
      </Section>

      {k.planned ? (
        <Section title="Bucătărie" onMore={() => router.push('/kitchen')}>
          <T v="body">{k.cooked} din {k.planned} mese planificate gătite · {k.distinctRecipes} rețete diferite</T>
          {k.avgCookMinutes ? <T v="label" style={{ marginTop: 4 }}>În medie ~{k.avgCookMinutes} min de preparare pe masă (după rețete).</T> : null}
        </Section>
      ) : null}

      <StatusNote>Toate cifrele sunt calculate din ce ai înregistrat. Datele despre ciclu nu apar aici.</StatusNote>
    </Screen>
  );
}

function Kpi({ value, label, sub }: { value: string; label: string; sub: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Stat value={value} label={label} />
      <T v="label" style={{ fontSize: 12, marginTop: 2 }}>{sub}</T>
    </View>
  );
}

function Section({ title, children, onMore }: { title: string; children: React.ReactNode; onMore?: () => void }) {
  return (
    <View style={{ marginTop: space.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space.sm }}>
        <T v="title" style={{ fontSize: 24, lineHeight: 30 }}>{title}</T>
        {onMore ? <Pressable onPress={onMore} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><T v="label">Deschide</T></Pressable> : null}
      </View>
      {children}
    </View>
  );
}

function Reflection({ kind, range, prev, d, empty }: { kind: PeriodKind; range: Range; prev: Range; d: ReturnType<typeof collectInsightData>; empty: boolean }) {
  const store = useStore();
  const profile = useProfile();
  const messages = useCollection('messages');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const summary = useMemo(() => summaryText(d, range, prev, new Date()), [d, range, prev]);
  const prefix = `insights:${kind}:${range.from}`;
  const r = latestReflection(messages, prefix, summary);
  const ask = async () => {
    setBusy(true); setErr(null);
    try {
      await generateReflection(store, profile, miloClient, { prefix, summary, title: 'Reflecție Insights', instruction: `Scrie o reflecție scurtă (3–4 propoziții) despre ${range.label} aceasta: ce a mers, ce s-a schimbat față de perioada anterioară și o singură sugestie concretă și blândă.` });
    } catch (e) { setErr(e instanceof Error ? e.message : 'Milo nu a putut răspunde acum.'); }
    finally { setBusy(false); }
  };
  if (empty && !r) return null;
  return (
    <View style={kitStyles.box}>
      <T v="meta">Milo · reflecție</T>
      {r ? <T v="body" style={{ marginTop: space.xs }}>{r.message.text}</T> : <T v="label" style={{ marginTop: space.xs }}>Milo poate citi cifrele de mai jos și îți scrie câteva rânduri despre perioada aceasta.</T>}
      {r && !r.fresh ? <T v="label" style={{ fontSize: 12, marginTop: space.xs }}>Datele s-au schimbat de la această reflecție.</T> : null}
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.xs }}>{err}</T> : null}
      {!r || !r.fresh ? <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label={busy ? 'Milo scrie…' : r ? 'Actualizează reflecția' : 'Cere reflecția lui Milo'} variant="ghost" disabled={busy} onPress={ask} /></View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg },
  arrow: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', gap: space.lg, marginBottom: space.lg },
});
