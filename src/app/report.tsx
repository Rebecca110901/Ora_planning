/**
 * Weekly Reset / Monthly Reset / Quarterly Review (spec cap. 17).
 * /report?kind=week|month|quarter[&quarter=1][&from=YYYY-MM-DD]
 * Secțiuni calculate + povestea lui Milo (la cerere). Weekly include trierea Inbox-ului.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { categoryName, fmtMoney } from '@/domain/finance';
import { periodRange, previousRange, quarterName, type PeriodKind } from '@/domain/insights';
import { aheadRange, lookAhead, REPORT_TITLE, reportInstruction, reportRange, reportSections, type ReportKind } from '@/domain/reports';
import { toLocalDate } from '@/domain/time';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { longDate, monthName, rangeLabel } from '@/ui/format';
import { delta, hours, Kpi, pct, Reflection, Section, useInsightData } from '@/ui/insightsUi';
import { BackButton, kitStyles, ProgressBar, Tabs } from '@/ui/kit';
import { space } from '@/ui/theme';

const AHEAD: Record<ReportKind, string> = { week: 'Săptămâna care vine', month: 'Luna care începe', quarter: 'Trimestrul care începe' };

export default function ReportScreen() {
  const params = useLocalSearchParams<{ kind?: string; quarter?: string; from?: string }>();
  const initial: ReportKind = params.kind === 'month' || params.kind === 'quarter' ? params.kind : 'week';
  const [kind, setKind] = useState<ReportKind>(initial);
  const combined = params.quarter === '1';
  return (
    <Screen>
      <BackButton fallback="/insights" />
      <EditorialHeader title={REPORT_TITLE[kind]} compact />
      {combined ? <Tabs value={kind} onChange={(v) => setKind(v as ReportKind)} options={[{ value: 'month', label: 'Luna' }, { value: 'quarter', label: 'Trimestrul' }]} /> : null}
      <Report key={kind} kind={kind} from={params.from} />
    </Screen>
  );
}

function Report({ kind, from }: { kind: ReportKind; from?: string }) {
  const profile = useProfile();
  const now = new Date();
  const today = toLocalDate(now, profile.timezone);
  const wso = profile.weekStartsOn;
  const range = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? periodRange(kind as PeriodKind, from, wso) : reportRange(kind, today, wso);
  const prev = previousRange(kind as PeriodKind, range, wso);
  const ahead = aheadRange(kind, range, wso);
  const d = useInsightData(prev.from, ahead.to);
  const aheadDays = Math.round((Date.parse(ahead.to) - Date.parse(ahead.from)) / 86400000) + 1;
  const obligations = useCollection('obligations');
  const inbox = useCollection('inbox');
  const s = reportSections(d, range, prev, now);
  const next = lookAhead(d, ahead, obligations, inbox, today);
  const catName = (id: string | null) => d.categories.find((c) => c.id === id)?.name ?? 'Fără categorie';
  const pk = kind as PeriodKind;
  const label = kind === 'week' ? rangeLabel(range.from, range.to) : kind === 'month' ? `${monthName(Number(range.from.slice(5, 7)))} ${range.from.slice(0, 4)}` : quarterName(range);

  const extra = [
    `CE URMEAZĂ (${ahead.from} – ${ahead.to}): ${next.priorities} priorități planificate, ${hours(next.plannedMinutes)} planificate, ${hours(next.freeMinutes)} timp liber.`,
    `Termene: ${next.deadlines.slice(0, 5).map((t) => `${t.title} (${t.deadline!.slice(0, 10)})`).join(', ') || 'niciunul'}. Plăți: ${next.payments.length} (${next.paymentsTotal / 100} lei).`,
    kind === 'week' ? `Inbox: ${next.inboxOpen} elemente netriate.` : '',
  ].filter(Boolean).join('\n');

  return (
    <View>
      <T v="body" style={{ marginBottom: space.lg }}>{label}</T>

      <View style={{ flexDirection: 'row', gap: space.lg, marginBottom: space.lg }}>
        <Kpi value={String(s.t.doneTasks)} label="Sarcini finalizate" sub={delta(s.t.doneTasks, s.tp.doneTasks, pk)} />
        <Kpi value={hours(s.t.plannedMinutes)} label="Timp planificat" sub={delta(s.t.plannedMinutes, s.tp.plannedMinutes, pk, hours)} />
      </View>
      <View style={{ flexDirection: 'row', gap: space.lg, marginBottom: space.lg }}>
        <Kpi value={pct(s.h.average)} label="Consecvență obiceiuri" sub={s.h.average == null ? 'fără zile înregistrate' : s.hp.average == null ? 'fără date anterioare' : delta(Math.round(s.h.average * 100), Math.round(s.hp.average * 100), pk, (n) => `${n} pp`)} />
        <Kpi value={fmtMoney(s.m.expense, 'RON', { decimals: false })} label="Cheltuieli" sub={delta(s.m.expense, s.mp.expense, pk, (n) => fmtMoney(n, 'RON', { decimals: false }))} />
      </View>

      <Reflection d={d} range={range} prev={prev} extra={extra} prefix={`report:${kind}:${range.from}`} title={REPORT_TITLE[kind].replace('.', '')}
        instruction={reportInstruction(kind)} cta={`Cere ${kind === 'quarter' ? 'review-ul' : 'reset-ul'} lui Milo`} />

      <Section title="Ce a mers">
        {s.t.doneTasks || s.bestHabit || s.m.saved || s.plan.goals.length ? (
          <>
            {s.t.doneTasks ? <T v="body">· {s.t.doneTasks} sarcini finalizate{s.t.byCategory[0] ? `; cel mai mult timp: ${catName(s.t.byCategory[0].categoryId)} (${hours(s.t.byCategory[0].minutes)})` : ''}.</T> : null}
            {s.bestHabit ? <T v="body">· {s.bestHabit.habit.title}: {pct(s.bestHabit.consistency)}{s.bestHabit.streak ? `, serie de ${s.bestHabit.streak}` : ''}.</T> : null}
            {s.m.saved ? <T v="body">· Ai pus deoparte {fmtMoney(s.m.saved, 'RON', { decimals: false })}.</T> : null}
          </>
        ) : <T v="label">Puține date înregistrate în această perioadă.</T>}
      </Section>

      {s.p.postponedTasks || s.weakestHabit || s.p.overdue ? (
        <Section title="De privit cu blândețe">
          {s.p.postponedTasks ? <T v="body">· {s.p.postponedTasks} sarcini amânate{s.p.top[0] ? ` (cel mai des: „${s.p.top[0].title}”, de ${s.p.top[0].count} ori)` : ''}.</T> : null}
          {s.p.overdue ? <T v="body">· {s.p.overdue} restante acum — cam {hours(s.p.recoverMinutes)} de recuperat.</T> : null}
          {s.weakestHabit ? <T v="body">· {s.weakestHabit.habit.title}: {pct(s.weakestHabit.consistency)} din zilele înregistrate.</T> : null}
        </Section>
      ) : null}

      <Section title="Bani" onMore={() => router.push('/finance')}>
        {s.m.income || s.m.expense ? (
          <>
            <T v="body">Venituri {fmtMoney(s.m.income, 'RON', { decimals: false })} · cheltuieli {fmtMoney(s.m.expense, 'RON', { decimals: false })}</T>
            {s.topSpend ? <T v="label" style={{ marginTop: 4 }}>Cele mai mari cheltuieli: {categoryName(d.financeCategories, s.topSpend.categoryId)} ({fmtMoney(s.topSpend.amount, 'RON', { decimals: false })}).</T> : null}
          </>
        ) : <T v="label">Nicio tranzacție înregistrată.</T>}
      </Section>

      {kind !== 'week' && (s.plan.goals.length || s.plan.projects.length) ? (
        <Section title="Obiective și proiecte">
          {s.plan.goals.map((g) => (
            <Pressable key={g.goal.id} onPress={() => router.push(`/goals/${g.goal.id}`)} style={{ marginBottom: space.md }} accessibilityRole="button">
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T v="body">{g.goal.title}</T><T v="label">{g.progress.label}</T></View>
              <ProgressBar value={g.progress.fraction} />
            </Pressable>
          ))}
          {s.plan.projects.map((x) => (
            <Pressable key={x.project.id} onPress={() => router.push(`/projects/${x.project.id}`)} style={{ marginBottom: space.md }} accessibilityRole="button">
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T v="body">{x.project.title}</T><T v="label">{pct(x.progress)}</T></View>
              <ProgressBar value={x.progress} />
            </Pressable>
          ))}
        </Section>
      ) : null}

      <Section title={AHEAD[kind]}>
        <T v="body">{next.priorities} priorități · {hours(next.plannedMinutes)} planificate · {kind === 'week' ? `${hours(next.freeMinutes)} timp liber` : `~${hours(Math.round(next.freeMinutes / aheadDays))} liber pe zi`}</T>
        {next.deadlines.length ? (
          <>
            <T v="meta" style={{ marginTop: space.md, marginBottom: space.xs }}>Termene</T>
            {next.deadlines.slice(0, 6).map((t) => (
              <View key={t.id} style={kitStyles.row}><T v="body" style={{ flex: 1 }}>{t.title}</T><T v="label">{longDate(t.deadline!.slice(0, 10))}</T></View>
            ))}
          </>
        ) : null}
        {next.payments.length ? (
          <>
            <T v="meta" style={{ marginTop: space.md, marginBottom: space.xs }}>Plăți · {fmtMoney(next.paymentsTotal, 'RON', { decimals: false })}</T>
            {next.payments.slice(0, 6).map((o) => (
              <View key={o.id} style={kitStyles.row}><T v="body" style={{ flex: 1 }}>{o.title}</T><T v="label">{longDate(o.dueDate)} · {fmtMoney(o.amountMinor, 'RON', { decimals: false })}</T></View>
            ))}
          </>
        ) : null}
        {!next.deadlines.length && !next.payments.length ? <T v="label" style={{ marginTop: 4 }}>Niciun termen și nicio plată în perioada care urmează.</T> : null}
      </Section>

      {kind === 'week' ? (
        <Section title="Inbox">
          <T v="body">{next.inboxOpen ? `${next.inboxOpen} ${next.inboxOpen === 1 ? 'element așteaptă' : 'elemente așteaptă'} să fie triate.` : 'Inbox-ul e gol.'}</T>
          <View style={kitStyles.actions}>
            {next.inboxOpen ? <Button label="Triază Inbox-ul" onPress={() => router.push('/inbox')} /> : null}
            <Button label="Planifică săptămâna cu Milo" variant="ghost" onPress={() => router.push(`/milo?draft=${encodeURIComponent('Hai să planificăm săptămâna care vine: priorități, termene și timp pentru mine.')}`)} />
          </View>
        </Section>
      ) : (
        <View style={kitStyles.actions}>
          <Button label={kind === 'month' ? 'Planifică luna cu Milo' : 'Planifică trimestrul cu Milo'} variant="ghost" onPress={() => router.push(`/milo?draft=${encodeURIComponent(kind === 'month' ? 'Hai să stabilim 1–2 intenții pentru luna asta.' : 'Hai să stabilim prioritățile pentru trimestrul următor.')}`)} />
        </View>
      )}

      <StatusNote>Cifrele sunt calculate din ce ai înregistrat; Milo doar le povestește. Datele despre ciclu nu intră în rapoarte.</StatusNote>
    </View>
  );
}
