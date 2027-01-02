/** Piese comune pentru Insights și rapoarte. */
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { miloClient } from '@/data/miloClient';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { collectInsightData, summaryText, type InsightData, type PeriodKind, type Range } from '@/domain/insights';
import { generateReflection, latestReflection } from '@/domain/milo/reflection';
import { formatDuration } from '@/domain/time';
import type { Collections } from '@/domain/types';
import { Button, T } from './components';
import { kitStyles, Stat } from './kit';
import { colors, space } from './theme';

export const PREV: Record<PeriodKind, string> = { week: 'săpt. trecută', month: 'luna trecută', quarter: 'trim. trecut', year: 'anul trecut' };
export const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);
export const hours = (m: number) => (m >= 600 ? `${Math.round(m / 60)}h` : formatDuration(m));

export function delta(cur: number, prev: number, kind: PeriodKind, fmt: (n: number) => string = String) {
  if (cur === prev) return `la fel ca ${PREV[kind]}`;
  return `${cur > prev ? '+' : '−'}${fmt(Math.abs(cur - prev))} față de ${PREV[kind]}`;
}


/** Toate colecțiile necesare, cu aparițiile recurente pentru [from, to]. */
export function useInsightData(from: string, to: string): InsightData {
  const c = {
    tasks: useCollection('tasks'), recurrences: useCollection('recurrences'), scheduleBlocks: useCollection('scheduleBlocks'), categories: useCollection('categories'),
    habits: useCollection('habits'), habitLogs: useCollection('habitLogs'), transactions: useCollection('transactions'), financeCategories: useCollection('financeCategories'),
    savingGoals: useCollection('savingGoals'), goals: useCollection('goals'), goalLinks: useCollection('goalLinks'), projects: useCollection('projects'),
    milestones: useCollection('milestones'), mealPlans: useCollection('mealPlans'), recipes: useCollection('recipes'), profile: useCollection('profile'),
    overlapLinks: useCollection('overlapLinks'), dayOverrides: useCollection('dayOverrides'),
  };
  return useMemo(() => collectInsightData(<K extends keyof Collections>(k: K) => ((c as Record<string, unknown[]>)[k] ?? []) as Collections[K][], from, to),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [from, to, ...Object.values(c)]);
}

export function Kpi({ value, label, sub }: { value: string; label: string; sub: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Stat value={value} label={label} />
      <T v="label" style={{ fontSize: 12, marginTop: 2 }}>{sub}</T>
    </View>
  );
}

export function Section({ title, children, onMore }: { title: string; children: ReactNode; onMore?: () => void }) {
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

/** Reflecția lui Milo: doar la cerere; arată ultima variantă și dacă cifrele s-au schimbat între timp. */
export function Reflection({ d, range, prev, prefix, title, instruction, hidden, extra = '', cta = 'Cere reflecția lui Milo' }: {
  d: InsightData; range: Range; prev: Range; prefix: string; title: string; instruction: string; hidden?: boolean; extra?: string; cta?: string;
}) {
  const store = useStore();
  const profile = useProfile();
  const messages = useCollection('messages');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const summary = useMemo(() => summaryText(d, range, prev, new Date()) + (extra ? `\n${extra}` : ''), [d, range, prev, extra]);
  const r = latestReflection(messages, prefix, summary);
  const ask = async () => {
    setBusy(true); setErr(null);
    try { await generateReflection(store, profile, miloClient, { prefix, summary, title, instruction }); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Milo nu a putut răspunde acum.'); }
    finally { setBusy(false); }
  };
  if (hidden && !r) return null;
  return (
    <View style={kitStyles.box}>
      <T v="meta">Milo · reflecție</T>
      {r ? <T v="body" style={{ marginTop: space.xs }}>{r.message.text}</T> : <T v="label" style={{ marginTop: space.xs }}>Milo poate citi cifrele de mai jos și îți scrie câteva rânduri despre perioada aceasta.</T>}
      {r && !r.fresh ? <T v="label" style={{ fontSize: 12, marginTop: space.xs }}>Datele s-au schimbat de la această reflecție.</T> : null}
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.xs }}>{err}</T> : null}
      {!r || !r.fresh ? <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label={busy ? 'Milo scrie…' : r ? 'Actualizează reflecția' : cta} variant="ghost" disabled={busy} onPress={ask} /></View> : null}
    </View>
  );
}
