/** Detaliile din Insights: planificat vs. efectiv, amânări, bani, obiective și proiecte, echilibru, bucătărie, rapoarte. */
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { categoryName, fmtMoney } from '@/domain/finance';
import { estimateAdvice, kitchenInsights, moneyInsights, planInsights, postponeInsights, timeInsights, type InsightData, type PeriodKind, type Range } from '@/domain/insights';
import { toLocalDate } from '@/domain/time';
import { Button, T } from './components';
import { delta, hours, pct, Section } from './insightsUi';
import { kitStyles, ProgressBar, Stat } from './kit';
import { colors, space } from './theme';

export function InsightDetails({ d, range, prev, kind }: { d: InsightData; range: Range; prev: Range; kind: PeriodKind }) {
  const now = new Date();
  const t = timeInsights(d, range);
  const m = moneyInsights(d, range), mp = moneyInsights(d, prev);
  const p = postponeInsights(d, range, now);
  const plan = planInsights(d, toLocalDate(now, d.profile.timezone));
  const k = kitchenInsights(d, range);
  const catName = (id: string | null) => d.categories.find((c) => c.id === id)?.name ?? 'Fără categorie';
  const advice = estimateAdvice(t.estimateVsActual, catName);
  return (
    <View>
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

      <Section title="Bani" onMore={() => router.push('/finance')}>
        {m.income || m.expense || m.saved ? (
          <>
            <View style={{ flexDirection: 'row', gap: space.lg, marginBottom: space.lg }}>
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

      <Section title="Rapoarte">
        <View style={kitStyles.actions}>
          <Button label="Weekly Reset" variant="ghost" onPress={() => router.push('/report?kind=week')} />
          <Button label="Monthly Reset" variant="ghost" onPress={() => router.push('/report?kind=month')} />
          <Button label="Quarterly Review" variant="ghost" onPress={() => router.push('/report?kind=quarter')} />
        </View>
      </Section>

    </View>
  );
}
