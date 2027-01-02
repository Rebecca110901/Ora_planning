/** Piesele ecranului Insights: banner, cifre, calendarul săptămânii, graficele, tabelul obiceiurilor, harta lunii, momentele și notele lui Milo. */
import { ArrowDownRight, ArrowUpRight, Award, BookOpen, Check, ChevronLeft, ChevronRight, Flag, Flame, Layers, Minus, PiggyBank, Sun, type LucideIcon } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { miloClient } from '@/data/miloClient';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { habitWeek, isActive, MOVE, READ, score, sumOf, type Chapter, type DayFacts, type HabitRow, type Moment, type MomentKind, type StoryData, type TimeKey } from '@/domain/insightsStory';
import { DAY_STATE_LABEL, type DayState } from '@/domain/habits';
import { generateReflection, latestReflection } from '@/domain/milo/reflection';
import { addDays, weekday } from '@/domain/time';
import type { Category, LocalDate } from '@/domain/types';
import { MiloAvatar } from './brand';
import { Button, T } from './components';
import { longDate, monthName, parts, weekdayName } from './format';
import { hours } from './insightsUi';
import { MonthArt } from './seasonArt';
import { categoryColor, colors, fonts, hairline, lining, maxContentWidth, pastel, radius, space } from './theme';

const SHORT = ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'];
export const shortDate = (d: LocalDate) => longDate(d).replace(/ \d{4}$/, '');

export function keyLook(k: TimeKey, cats: Category[]) {
  if (k === MOVE) return { name: 'Mișcare', color: colors.sea };
  if (k === READ) return { name: 'Lectură', color: colors.lavender };
  const c = cats.find((x) => x.id === k);
  return { name: c?.name ?? 'Fără categorie', color: c ? categoryColor(c.color) : colors.faint };
}

/* ---------- Structură ---------- */

export function PeriodNav({ title, sub, onShift, canNext }: { title: string; sub?: string; onShift: (dir: -1 | 1) => void; canNext: boolean }) {
  return (
    <View style={st.nav}>
      <Pressable onPress={() => onShift(-1)} accessibilityRole="button" accessibilityLabel="Perioada anterioară" style={st.arrow}><ChevronLeft size={21} color={colors.ink} strokeWidth={1.5} /></Pressable>
      <View style={{ flex: 1, alignItems: 'center' }} accessibilityLiveRegion="polite">
        <T style={st.navTitle}>{title}</T>
        {sub ? <T v="label" style={{ fontSize: 12, lineHeight: 15 }}>{sub}</T> : null}
      </View>
      <Pressable disabled={!canNext} onPress={() => onShift(1)} accessibilityRole="button" accessibilityLabel="Perioada următoare" accessibilityState={{ disabled: !canNext }} style={[st.arrow, !canNext && { opacity: 0.25 }]}><ChevronRight size={21} color={colors.ink} strokeWidth={1.5} /></Pressable>
    </View>
  );
}

export function Banner({ tint, art, kicker, text, big }: { tint: string; art: ReactNode; kicker: string; text: string; big?: boolean }) {
  return (
    <View style={[st.banner, { backgroundColor: tint }]}>
      <View style={{ flex: 1, paddingVertical: space.md, paddingLeft: space.lg, justifyContent: 'center' }}>
        <T v="meta">{kicker}</T>
        <T style={big ? st.bannerBig : st.bannerText}>{text}</T>
      </View>
      <View style={{ justifyContent: 'flex-end', zIndex: -1 }}>{art}</View>
    </View>
  );
}

export function Card({ title, note, children, flush }: { title?: string; note?: string; children: ReactNode; flush?: boolean }) {
  return (
    <View style={[st.card, flush && { paddingHorizontal: 0 }]}>
      {title ? <T accessibilityRole="header" style={[st.cardTitle, flush && { paddingHorizontal: space.lg }]}>{title}</T> : null}
      {note ? <T v="label" style={[st.note, flush && { paddingHorizontal: space.lg }]}>{note}</T> : null}
      {children}
    </View>
  );
}

export interface StatItem { label: string; value: string; sub?: string; trend?: number | null }
/** Cifrele principale, două pe rând, într-un singur card. */
export function StatGrid({ items }: { items: StatItem[] }) {
  return (
    <View style={[st.card, { paddingVertical: 0, paddingHorizontal: 0, flexDirection: 'row', flexWrap: 'wrap' }]}>
      {items.map((x, i) => (
        <View key={x.label} accessible accessibilityLabel={`${x.label}: ${x.value}${x.sub ? `, ${x.sub}` : ''}`} style={[st.stat, i % 2 === 1 && { borderLeftWidth: hairline }, i > 1 && { borderTopWidth: hairline }]}>
          <T style={st.statValue}>{x.value}</T>
          <T v="label" style={{ color: colors.ink, fontSize: 13, lineHeight: 17 }}>{x.label}</T>
          {x.sub ? (
            <View style={{ flexDirection: 'row', gap: 3, marginTop: 3 }}>
              {x.trend ? x.trend > 0 ? <ArrowUpRight size={13} color={colors.primary} strokeWidth={1.8} style={{ flexShrink: 0, marginTop: 1 }} /> : <ArrowDownRight size={13} color={colors.muted} strokeWidth={1.8} style={{ flexShrink: 0, marginTop: 1 }} /> : null}
              <T v="label" style={{ fontSize: 12, lineHeight: 15, flexShrink: 1 }}>{x.sub}</T>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <T v="label" style={{ fontSize: 14, lineHeight: 20 }}>{children}</T>;
}

/* ---------- Săptămâna ---------- */

const COL = 76;
/** Șapte coloane: timpul din calendar, pe categorii. Zilele care urmează sunt mai șterse. */
export function WeekStrip({ facts, cats, today }: { facts: DayFacts[]; cats: Category[]; today: LocalDate }) {
  const [sel, setSel] = useState<LocalDate | null>(null);
  const max = Math.max(60, ...facts.map((f) => sumOf(f.plan)));
  const order = new Map<TimeKey, number>();
  for (const f of facts) for (const [k, n] of f.plan) order.set(k, (order.get(k) ?? 0) + n);
  const keys = [...order].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const f = facts.find((x) => x.date === sel);
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 5 }}>
        {facts.map((x) => {
          const on = x.date === sel, isToday = x.date === today;
          const parts_ = keys.filter((k) => x.plan.get(k));
          return (
            <Pressable key={x.date} onPress={() => setSel(on ? null : x.date)} accessibilityRole="button" accessibilityState={{ selected: on }}
              accessibilityLabel={`${weekdayName(x.date)}, ${shortDate(x.date)}: ${x.future ? 'urmează, ' : ''}${parts_.map((k) => `${keyLook(k, cats).name} ${hours(Math.round(x.plan.get(k)!))}`).join(', ') || 'nimic în calendar'}`}
              style={[st.day, on && { borderColor: colors.primary }]}>
              <T style={[st.dayName, isToday && { color: colors.ink }]}>{SHORT[weekday(x.date)]}</T>
              <View style={[st.dayNum, isToday && { backgroundColor: colors.primary }]}><T style={[st.dayNumText, isToday && { color: colors.onPrimary }]}>{parts(x.date).d}</T></View>
              <View style={[{ height: COL, width: '100%', justifyContent: 'flex-end', gap: 2, paddingHorizontal: 5 }, x.future && { opacity: 0.45 }]}>
                {parts_.length ? parts_.map((k) => <View key={k} style={{ height: Math.max(4, (x.plan.get(k)! / max) * (COL - parts_.length * 2)), borderRadius: 4, backgroundColor: pastel(keyLook(k, cats).color, 0.62, colors.surfaceRaised) }} />)
                  : <View style={{ height: 2, borderRadius: 1, backgroundColor: colors.divider }} />}
              </View>
            </Pressable>
          );
        })}
      </View>
      {f ? (
        <T v="label" style={st.detail} accessibilityLiveRegion="polite">
          {weekdayName(f.date)}: {f.future ? 'urmează' : `${f.done} finalizate`}{keys.filter((k) => f.plan.get(k)).map((k) => ` · ${keyLook(k, cats).name} ${hours(Math.round(f.plan.get(k)!))}`).join('') || ' · nimic în calendar'}
        </T>
      ) : null}
      {keys.length ? <KeyLegend keys={keys.slice(0, 6)} cats={cats} /> : null}
    </View>
  );
}

function KeyLegend({ keys, cats }: { keys: TimeKey[]; cats: Category[] }) {
  return (
    <View style={st.legend}>
      {keys.map((k) => { const l = keyLook(k, cats); return <View key={k} style={st.legendItem}><View style={[st.dot, { backgroundColor: pastel(l.color, 0.75, colors.surfaceRaised) }]} /><T v="label" style={st.legendText}>{l.name}</T></View>; })}
    </View>
  );
}

/** Câte activități ai finalizat în fiecare zi; conturul = câte erau programate. */
export function DailyBars({ facts, today }: { facts: DayFacts[]; today: LocalDate }) {
  const H = 92;
  const max = Math.max(3, ...facts.map((f) => Math.max(f.done, f.planned)));
  const y = (n: number) => (n / max) * H;
  return (
    <View>
      <View style={{ flexDirection: 'row', height: H + 18, alignItems: 'flex-end', borderBottomWidth: hairline, borderBottomColor: colors.divider }}>
        {facts.map((f) => (
          <View key={f.date} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end' }} accessible accessibilityLabel={`${weekdayName(f.date)}: ${f.future ? `urmează, ${f.planned} programate` : `${f.done} finalizate din ${f.planned} programate`}`}>
            {!f.future && f.done ? <T style={st.barValue}>{f.done}</T> : null}
            <View style={{ width: 22, height: Math.max(y(Math.max(f.done, f.planned)), f.done || f.planned ? 4 : 0), justifyContent: 'flex-end', borderTopLeftRadius: 7, borderTopRightRadius: 7, overflow: 'hidden', borderWidth: f.planned > f.done || f.future ? hairline : 0, borderBottomWidth: 0, borderStyle: f.future ? 'dashed' : 'solid', borderColor: colors.divider }}>
              {!f.future && f.done ? <View style={{ height: y(f.done), backgroundColor: f.date === today ? colors.primary : pastel(colors.sage, 0.7, colors.surfaceRaised), borderTopLeftRadius: 6, borderTopRightRadius: 6 }} /> : null}
            </View>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 5 }}>{facts.map((f) => <T key={f.date} style={[st.dayName, { flex: 1 }, f.date === today && { color: colors.ink }]}>{SHORT[weekday(f.date)]}</T>)}</View>
    </View>
  );
}

function StateMark({ state, color, size: S = 20 }: { state: DayState; color: string; size?: number }) {
  const box = [st.mark, { width: S, height: S, borderRadius: S / 2 }];
  if (state === 'done') return <View style={[box, { backgroundColor: pastel(color, 0.72, colors.surfaceRaised) }]}><Check size={12} color={colors.surfaceRaised} strokeWidth={2.6} /></View>;
  if (state === 'partial') return <View style={[box, { borderWidth: 1, borderColor: pastel(color, 0.72, colors.surfaceRaised), overflow: 'hidden', justifyContent: 'flex-end' }]}><View style={{ width: S, height: S / 2, backgroundColor: pastel(color, 0.45, colors.surfaceRaised) }} /></View>;
  if (state === 'missed') return <View style={[box, { backgroundColor: '#EFE9DE' }]}><Minus size={11} color={colors.muted} strokeWidth={2} /></View>;
  if (state === 'pending') return <View style={[box, { borderWidth: 1.4, borderColor: colors.primary }]} />;
  if (state === 'unlogged') return <View style={[box, { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.faint }]} />;
  return <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: state === 'future' ? colors.divider : pastel(colors.faint, 0.5) }} />;
}

export function HabitTable({ d, rows, from, today }: { d: StoryData; rows: HabitRow[]; from: LocalDate; today: LocalDate }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const narrow = useWindowDimensions().width < 360;
  const nameW = narrow ? 78 : 96;
  return (
    <View>
      <View style={st.hRow}>
        <View style={{ width: nameW }} />
        {days.map((x) => <T key={x} style={[st.dayName, { flex: 1 }, x === today && { color: colors.ink, fontFamily: fonts.sansSemi }]}>{SHORT[weekday(x)]}</T>)}
        <View style={{ width: 38 }} />
      </View>
      {rows.map((r) => {
        const week = habitWeek(d, r.habit, from, today);
        const right = r.perWeek ? `${r.done}/${r.due}` : r.consistency == null ? '—' : `${Math.round(r.consistency * 100)}%`;
        return (
          <View key={r.habit.id} style={[st.hRow, { minHeight: 38, borderTopWidth: hairline, borderTopColor: colors.divider }]} accessible
            accessibilityLabel={`${r.habit.title}: ${week.map((x) => `${weekdayName(x.date)} ${DAY_STATE_LABEL[x.state].toLowerCase()}`).join(', ')}. ${r.perWeek ? `${r.done} din ${r.due} ori` : right}`}>
            <T v="label" numberOfLines={2} style={{ width: nameW, paddingRight: 6, color: colors.ink, fontSize: 13, lineHeight: 16 }}>{r.habit.title}</T>
            {week.map((x) => <View key={x.date} style={{ flex: 1, alignItems: 'center' }}><StateMark state={r.perWeek && x.state === 'not_scheduled' ? 'not_scheduled' : x.state} color={categoryColor(r.habit.color)} size={narrow ? 15 : 20} /></View>)}
            <T v="label" style={{ width: 38, textAlign: 'right', fontSize: 12, ...lining }}>{right}</T>
          </View>
        );
      })}
      <View style={st.legend}>
        {(['done', 'partial', 'missed', 'unlogged'] as DayState[]).map((s) => (
          <View key={s} style={st.legendItem}><View style={{ transform: [{ scale: 0.68 }], marginHorizontal: -3 }}><StateMark state={s} color={colors.sage} /></View><T v="label" style={st.legendText}>{s === 'done' ? 'făcut' : s === 'partial' ? 'parțial' : s === 'missed' ? 'nu' : 'nenotat'}</T></View>
        ))}
      </View>
    </View>
  );
}

/* ---------- Luna ---------- */

const HEAT = [0, 0.2, 0.42, 0.68, 1].map((a) => (a ? pastel(colors.sage, a, colors.surfaceRaised) : '#F1ECE2'));

export function MonthHeat({ facts, weekStartsOn, today }: { facts: DayFacts[]; weekStartsOn: 0 | 1; today: LocalDate }) {
  const [sel, setSel] = useState<LocalDate | null>(null);
  const max = Math.max(4, ...facts.filter((f) => !f.future).map(score));
  const lead = (weekday(facts[0].date) - weekStartsOn + 7) % 7;
  const cells: (DayFacts | null)[] = [...Array(lead).fill(null), ...facts];
  while (cells.length % 7) cells.push(null);
  const f = facts.find((x) => x.date === sel);
  return (
    <View>
      <View style={{ flexDirection: 'row', marginBottom: 4 }}>{Array.from({ length: 7 }, (_, i) => <T key={i} style={[st.dayName, { flex: 1 }]}>{SHORT[(i + weekStartsOn) % 7]}</T>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 4, marginBottom: 4 }}>
          {cells.slice(r * 7, r * 7 + 7).map((x, i) => {
            if (!x) return <View key={i} style={{ flex: 1 }} />;
            const n = score(x), lv = x.future || !isActive(x) ? 0 : Math.max(1, Math.ceil((n / max) * 4));
            return (
              <Pressable key={x.date} disabled={x.future} onPress={() => setSel(sel === x.date ? null : x.date)} accessibilityRole="button" accessibilityState={{ selected: sel === x.date, disabled: x.future }}
                accessibilityLabel={`${shortDate(x.date)}: ${x.future ? 'urmează' : isActive(x) ? `${x.done} activități, ${x.habitsDone} obiceiuri` : 'nicio înregistrare'}`}
                style={[st.heat, { backgroundColor: x.future ? 'transparent' : HEAT[lv] }, x.future && { borderStyle: 'dashed', borderColor: colors.divider }, x.date === today && { borderColor: colors.ink }, sel === x.date && { borderColor: colors.primary, borderWidth: 2 }]}>
                <T style={[st.heatText, { color: x.future ? colors.faint : lv === 4 ? '#FFFFFF' : colors.ink, fontFamily: lv === 4 ? fonts.sansSemi : fonts.sans }]}>{parts(x.date).d}</T>
              </Pressable>
            );
          })}
        </View>
      ))}
      {f ? (
        <T v="label" style={st.detail} accessibilityLiveRegion="polite">
          {shortDate(f.date)}: {isActive(f) ? [`${f.done} ${f.done === 1 ? 'activitate' : 'activități'}`, `${f.habitsDone} ${f.habitsDone === 1 ? 'obicei' : 'obiceiuri'}`, f.pages ? `${f.pages} pagini` : '', sumOf(f.recorded) ? `${hours(Math.round(sumOf(f.recorded)))} înregistrate` : ''].filter(Boolean).join(' · ') : 'nicio înregistrare'}
        </T>
      ) : null}
      <View style={[st.legend, { alignItems: 'center' }]}>
        <T v="label" style={st.legendText}>mai lin</T>
        {HEAT.map((c) => <View key={c} style={{ width: 13, height: 13, borderRadius: 4, backgroundColor: c }} />)}
        <T v="label" style={st.legendText}>mai plin</T>
        {facts.some((x) => x.future) ? <View style={[st.legendItem, { marginLeft: 6 }]}><View style={{ width: 13, height: 13, borderRadius: 4, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.faint }} /><T v="label" style={st.legendText}>urmează</T></View> : null}
      </View>
    </View>
  );
}

export function ConsistencyBars({ rows }: { rows: HabitRow[] }) {
  return (
    <View style={{ gap: space.md }}>
      {[...rows].sort((a, b) => (b.consistency ?? -1) - (a.consistency ?? -1)).map((r) => (
        <View key={r.habit.id} accessible accessibilityLabel={`${r.habit.title}: ${r.consistency == null ? 'încă fără rezultat' : `${Math.round(r.consistency * 100)}%`}, ${r.done} din ${r.due}`}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: 5 }}>
            <T v="body" numberOfLines={1} style={{ flex: 1, fontSize: 15, lineHeight: 19 }}>{r.habit.title}</T>
            <T v="label" style={{ fontSize: 12 }}>{r.due ? `${r.done} din ${r.due} ${r.perWeek ? 'ori' : r.due === 1 ? 'zi' : 'zile'}` : 'nimic de notat încă'}</T>
            <T style={{ width: 44, textAlign: 'right', fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink }}>{r.consistency == null ? '—' : `${Math.round(r.consistency * 100)}%`}</T>
          </View>
          <View style={[st.track, r.consistency == null && { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.divider }]}>
            {r.consistency != null ? <View style={{ width: `${Math.round(r.consistency * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: pastel(categoryColor(r.habit.color), 0.75, colors.surfaceRaised) }} /> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const ICON: Record<MomentKind, LucideIcon> = { goal: Flag, step: Check, project: Layers, book: BookOpen, record: Award, streak: Flame, saving: PiggyBank, day: Sun, pages: BookOpen };
const ICON_TINT: Record<MomentKind, string> = { goal: colors.primary, step: colors.sage, project: colors.softBlue, book: colors.lavender, record: colors.warmGold, streak: colors.clay, saving: colors.moss, day: colors.warmGold, pages: colors.lavender };

/** Lista momentelor; `line` = cronologie cu fir (an). */
export function MomentList({ items, onOpen, line }: { items: Moment[]; onOpen: (href: string) => void; line?: boolean }) {
  return (
    <View>
      {items.map((m, i) => {
        const Icon = ICON[m.kind];
        return (
          <Pressable key={m.id} disabled={!m.href} onPress={() => m.href && onOpen(m.href)} accessibilityRole={m.href ? 'link' : undefined} accessibilityLabel={`${shortDate(m.date)}: ${m.title}. ${m.note}`} style={{ flexDirection: 'row', gap: space.md }}>
            <View style={{ alignItems: 'center', width: 34 }}>
              <View style={[st.icon, { backgroundColor: pastel(ICON_TINT[m.kind], 0.24, colors.surfaceRaised) }]}><Icon size={16} color={colors.ink} strokeWidth={1.5} /></View>
              {line && i < items.length - 1 ? <View style={{ flex: 1, width: 1, backgroundColor: colors.divider }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: i < items.length - 1 ? space.lg : 0 }}>
              <T style={st.momentTitle}>{m.title}</T>
              <T v="label" style={{ fontSize: 13, lineHeight: 17 }}>{line ? '' : `${shortDate(m.date)} · `}{m.note}</T>
              {line ? <T v="label" style={{ fontSize: 12, lineHeight: 16, color: colors.muted }}>{shortDate(m.date)}</T> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ---------- Anul ---------- */

const MON = ['I', 'F', 'M', 'A', 'M', 'I', 'I', 'A', 'S', 'O', 'N', 'D'];
/** Consecvența obiceiurilor, lună de lună. Lunile fără date rămân goale, nu zero. */
export function ConsistencyLine({ chs }: { chs: Chapter[] }) {
  const win = useWindowDimensions().width;
  const W = Math.min(win, maxContentWidth) - space.xl * 2 - space.lg * 2 - 2, H = 132, L = 30, B = 20, T_ = 14;
  const x = (i: number) => L + 8 + ((W - L - 16) * i) / 11, y = (v: number) => T_ + (1 - v) * (H - T_ - B);
  const pts = chs.map((c, i) => ({ i, v: c.consistency })).filter((p): p is { i: number; v: number } => p.v != null);
  const runs: { i: number; v: number }[][] = [];
  for (const p of pts) { const last = runs[runs.length - 1]; if (last && last[last.length - 1].i === p.i - 1) last.push(p); else runs.push([p]); }
  return (
    <View accessible accessibilityLabel={`Consecvența pe luni: ${pts.map((p) => `${monthName(p.i + 1)} ${Math.round(p.v * 100)}%`).join(', ')}`}>
      <Svg width={W} height={H}>
        {[0, 0.5, 1].map((v) => <G key={v}><Line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke={colors.divider} strokeWidth={1} strokeDasharray={v ? '2 4' : undefined} /><SvgText x={L - 6} y={y(v) + 4} fontSize={10} fontFamily={fonts.sans} fill={colors.muted} textAnchor="end">{`${v * 100}%`}</SvgText></G>)}
        {runs.filter((r) => r.length > 1).map((r, k) => (
          <G key={k}>
            <Path d={`M${x(r[0].i)} ${y(0)} ${r.map((p) => `L${x(p.i)} ${y(p.v)}`).join(' ')} L${x(r[r.length - 1].i)} ${y(0)} Z`} fill={colors.sage} opacity={0.14} />
            <Path d={r.map((p, j) => `${j ? 'L' : 'M'}${x(p.i)} ${y(p.v)}`).join(' ')} stroke={colors.primary} strokeWidth={1.8} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          </G>
        ))}
        {pts.map((p) => <Circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={3.6} fill={colors.surfaceRaised} stroke={colors.primary} strokeWidth={1.8} />)}
        {MON.map((m, i) => <SvgText key={i} x={x(i)} y={H - 4} fontSize={10.5} fontFamily={fonts.sans} fill={chs[i].state === 'future' ? colors.divider : colors.muted} textAnchor="middle">{m}</SvgText>)}
      </Svg>
    </View>
  );
}

export function ChapterGrid({ chs, onOpen }: { chs: Chapter[]; onOpen: (c: Chapter) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
      {chs.map((c) => {
        const future = c.state === 'future', name = monthName(c.month);
        const main = future ? 'urmează' : c.empty ? 'fără date' : c.consistency != null ? `${Math.round(c.consistency * 100)}%` : `${c.activeDays} ${c.activeDays === 1 ? 'zi' : 'zile'}`;
        const sub = future || c.empty ? '' : `${c.consistency != null ? 'consecvență' : 'cu activitate'}`;
        return (
          <View key={c.month} style={{ width: '33.333%', padding: 4 }}>
            <Pressable disabled={future} onPress={() => onOpen(c)} accessibilityRole="button" accessibilityState={{ disabled: future }} accessibilityLabel={`${name}: ${main} ${sub}${future || c.empty ? '' : `, ${c.done} activități`}${future ? '' : '. Deschide luna'}`}
              style={({ pressed }) => [st.chapter, c.state === 'current' && { borderColor: colors.primary }, future && { borderStyle: 'dashed', backgroundColor: 'transparent' }, pressed && { opacity: 0.6 }]}>
              <View style={{ opacity: future ? 0.38 : c.empty ? 0.6 : 1 }}><MonthArt month={c.month} size={42} /></View>
              <T style={[st.chapterName, future && { color: colors.faint }]} numberOfLines={1}>{name}</T>
              <T style={[st.chapterMain, (future || c.empty) && { fontFamily: fonts.sans, fontSize: 12, color: colors.muted }]}>{main}</T>
              {sub ? <T v="label" style={{ fontSize: 11, lineHeight: 14 }} numberOfLines={1}>{sub}</T> : null}
              {!future && !c.empty ? <T v="label" style={{ fontSize: 11, lineHeight: 14 }} numberOfLines={1}>{c.done} activități</T> : null}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/* ---------- Milo ---------- */

/** Nota lui Milo: se scrie doar la cerere, se păstrează și se arată la fiecare deschidere fără alt consum. */
export function MiloNote({ title, prefix, summary, instruction, cta, empty, emptyText, letter }: {
  title: string; prefix: string; summary: string; instruction: string; cta: string; empty: boolean; emptyText: string; letter?: boolean;
}) {
  const store = useStore();
  const profile = useProfile();
  const messages = useCollection('messages');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const r = latestReflection(messages, prefix, summary);
  const ask = async () => {
    setBusy(true); setErr(null);
    try { await generateReflection(store, profile, miloClient, { prefix, summary, title: 'Reflecție Insights', instruction }); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Milo nu a putut răspunde acum.'); }
    finally { setBusy(false); }
  };
  return (
    <View style={[st.card, { backgroundColor: letter ? '#FBF5E9' : colors.surfaceMilo, borderColor: letter ? '#E9DDC6' : '#D9DFCF' }, letter && { paddingVertical: space.xl }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
        <MiloAvatar size={30} animated={false} mood={busy ? 'thinking' : 'relaxed'} />
        <T accessibilityRole="header" style={[st.cardTitle, { marginBottom: 0, flex: 1 }]}>{title}</T>
      </View>
      {r ? <T style={letter ? st.letter : st.miloText}>{r.message.text}</T> : <T v="label" style={{ lineHeight: 20 }}>{empty ? emptyText : letter ? 'Când vrei, Milo îți scrie o scrisoare pornind de la ce ai trăit și ai notat în anul acesta.' : 'Milo îți poate scrie câteva rânduri, pornind doar de la cifrele de aici.'}</T>}
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }} accessibilityLiveRegion="polite">{err}</T> : null}
      {r && !r.fresh && !empty ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Scrisă pe {shortDate(r.message.createdAt.slice(0, 10))}; între timp s-au adăugat date.</T> : null}
      {!empty && (!r || !r.fresh) ? <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label={busy ? 'Milo scrie…' : r ? 'Scrie una nouă' : cta} variant="ghost" disabled={busy} onPress={ask} /></View> : null}
    </View>
  );
}

const st = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  navTitle: { ...lining, fontFamily: fonts.serifItalic, fontSize: 22, lineHeight: 27, color: colors.ink, textAlign: 'center' },
  banner: { flexDirection: 'row', borderRadius: radius.md, overflow: 'hidden', marginBottom: space.md, minHeight: 112 },
  bannerText: { ...lining, fontFamily: fonts.serifItalic, fontSize: 21, lineHeight: 25, color: colors.ink, marginTop: 5 },
  bannerBig: { ...lining, fontFamily: fonts.serifItalic, fontSize: 56, lineHeight: 60, color: colors.ink },
  card: { backgroundColor: colors.surfaceRaised, borderRadius: radius.md, borderWidth: hairline, borderColor: colors.divider, padding: space.lg, marginBottom: space.md },
  cardTitle: { ...lining, fontFamily: fonts.serifItalic, fontSize: 23, lineHeight: 27, color: colors.ink, marginBottom: space.md },
  note: { fontSize: 13, lineHeight: 17, marginTop: -space.sm, marginBottom: space.md },
  stat: { width: '50%', paddingHorizontal: space.lg, paddingVertical: space.md, borderColor: colors.divider },
  statValue: { ...lining, fontFamily: fonts.serifItalic, fontSize: 30, lineHeight: 34, color: colors.ink },
  day: { flex: 1, alignItems: 'center', paddingTop: 6, paddingBottom: 5, borderRadius: radius.sm, borderWidth: hairline, borderColor: 'transparent', backgroundColor: colors.surface },
  dayName: { fontFamily: fonts.sansMedium, fontSize: 11, lineHeight: 14, color: colors.muted, textAlign: 'center' },
  dayNum: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginVertical: 3 },
  dayNumText: { ...lining, fontFamily: fonts.serifItalic, fontSize: 17, lineHeight: 20, color: colors.ink },
  detail: { marginTop: space.md, color: colors.ink, fontSize: 13, lineHeight: 18 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 4, marginTop: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { fontSize: 12, lineHeight: 16 },
  dot: { width: 9, height: 9, borderRadius: 3 },
  barValue: { ...lining, fontFamily: fonts.sansMedium, fontSize: 11, lineHeight: 14, color: colors.ink, marginBottom: 2 },
  hRow: { flexDirection: 'row', alignItems: 'center' },
  mark: { alignItems: 'center', justifyContent: 'center' },
  heat: { flex: 1, aspectRatio: 1, maxHeight: 54, borderRadius: 9, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  heatText: { fontSize: 12, lineHeight: 15 },
  track: { height: 8, borderRadius: 4, backgroundColor: '#F1ECE2', overflow: 'hidden' },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  momentTitle: { ...lining, fontFamily: fonts.serifItalic, fontSize: 19, lineHeight: 23, color: colors.ink },
  chapter: { alignItems: 'center', minHeight: 124, paddingVertical: space.sm, paddingHorizontal: 4, borderRadius: radius.md, borderWidth: hairline, borderColor: colors.divider, backgroundColor: colors.surfaceRaised },
  chapterName: { fontFamily: fonts.serifItalic, fontSize: 17, lineHeight: 21, color: colors.ink, marginTop: 2 },
  chapterMain: { ...lining, fontFamily: fonts.sansSemi, fontSize: 14, lineHeight: 18, color: colors.ink },
  miloText: { ...lining, fontFamily: fonts.serifItalic, fontSize: 19, lineHeight: 25, color: colors.ink },
  letter: { ...lining, fontFamily: fonts.serifItalic, fontSize: 20, lineHeight: 28, color: colors.ink },
});
