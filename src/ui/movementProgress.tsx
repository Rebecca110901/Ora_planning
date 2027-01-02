/**
 * Movement · Progress — doar ce ai făcut: rezumat, consecvență, calendar, evoluție pe exercițiu și aparat,
 * Gym Confidence, repere personale. Fără grafice când nu există date.
 */
import { router } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useStore } from '@/data/StoreProvider';
import { exerciseKey } from '@/domain/movement';
import { challengeProgress } from '@/domain/movementChallenges';
import { CONFIDENCE_LABEL, confidenceOf, hasWeight, isMachine, LOAD_LABEL, setConfidence } from '@/domain/movementLibrary';
import { effectiveMinutes } from '@/domain/movementMinutes';
import { deleteBodyEntry, exerciseSeries, matchesFilter, MEASURES, periodStats, saveBodyEntry, type HistoryFilter, type Series } from '@/domain/movementStats';
import { addDays, daysInMonth, weekday } from '@/domain/time';
import type { Attachment, BodyEntry, Confidence, LocalDate, Workout } from '@/domain/types';
import { pickImage } from './attachments';
import { Button, T } from './components';
import { longDate, monthName, startOfWeek } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from './kit';
import { Art, FAMILY, familyOf, LinkBtn, mStyles, NumInput, num, setText, shortDate, useAct, usedText, type Movement } from './movementKit';
import { LogSheet, openSession, SessionRow } from './movementSession';
import { colors, fonts, lining, radius, space } from './theme';
import { DAY_SHORT, SAGE } from './wellnessUi';

type Period = 'week' | 'month' | 'all';
const PERIODS: [Period, string][] = [['week', 'Săptămâna aceasta'], ['month', 'Luna aceasta'], ['all', 'Tot istoricul']];

export function ProgressTab({ m }: { m: Movement }) {
  const { d, today } = m;
  const [period, setPeriod] = useState<Period>('week');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [ym, setYm] = useState(today.slice(0, 7));
  const [limit, setLimit] = useState(5);
  const [day, setDay] = useState<LocalDate | null>(null);
  const [log, setLog] = useState(false);
  const all = d.workouts.filter((w) => w.status === 'done').sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const done = all.filter((w) => matchesFilter(w, filter));
  const wk = startOfWeek(today, m.weekStartsOn);
  const [from, to]: [LocalDate, LocalDate] = period === 'week' ? [wk, addDays(wk, 6)] : period === 'month' ? [`${today.slice(0, 7)}-01`, monthEnd(today.slice(0, 7))] : [all.at(-1)?.date ?? today, today];
  const st = periodStats(d, from, to, today, m.mset?.bodyWeightKg);
  const inDay = day ? done.filter((w) => w.date === day) : [];
  const mixed = st.strength > 0 && st.strength < st.workouts + st.activities;
  return (
    <View>
      {!all.length ? (
        <View>
          <T style={{ fontFamily: fonts.serifItalic, fontSize: 24, lineHeight: 31, color: colors.ink }}>Primul tău antrenament va apărea aici.</T>
          <T v="label" style={{ marginTop: space.xs }}>Și plimbările contează. Poți nota una chiar acum.</T>
          <LinkBtn strong label="Notează o activitate" onPress={() => setLog(true)} />
        </View>
      ) : (
        <>
          <Chips>{PERIODS.map(([k, l]) => <Chip key={k} small label={l} selected={period === k} onPress={() => setPeriod(k)} />)}</Chips>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md, rowGap: space.sm }}>
            <Big v={String(st.workouts)} l={st.workouts === 1 ? 'antrenament' : 'antrenamente'} />
            <Big v={st.minutes.toLocaleString('ro-RO')} l="minute active" />
            <Big v={String(st.activeDays)} l={st.activeDays === 1 ? 'zi activă' : 'zile active'} />
            <Big v={String(st.sets)} l="serii" />
            {st.activities ? <Big v={String(st.activities)} l={st.activities === 1 ? 'altă activitate' : 'alte activități'} /> : null}
            {st.energy ? <Big v={`${st.energy.estimated ? '≈ ' : ''}${st.energy.kcal.toLocaleString('ro-RO')}`} l="kcal active" /> : null}
          </View>
          {mixed ? <T v="label" style={{ marginTop: space.sm, fontSize: 13, ...lining }}>Forță: {st.strengthMinutes} min. Celelalte: {st.minutes - st.strengthMinutes} min.</T> : null}
          {st.energy?.missing ? <T v="label" style={{ fontSize: 12.5, ...lining }}>{st.energy.missing === 1 ? 'O sesiune nu are' : `${st.energy.missing} sesiuni nu au`} calorii cunoscute și nu intră în total.</T> : null}
          {st.required.planned && period !== 'all' ? <T v="label" style={{ fontSize: 13, ...lining }}>Din plan: {st.required.done} din {st.required.planned} {st.required.planned === 1 ? 'sesiune' : 'sesiuni'}{st.optionalDone ? `, plus ${st.optionalDone} ${st.optionalDone === 1 ? 'opțională' : 'opționale'}` : ''}.</T> : null}

          <Rhythm period={period} from={from} to={to} today={today} done={all} weekStartsOn={m.weekStartsOn} />

          <T style={mStyles.h}>Workout history</T>
          <View style={{ marginTop: space.sm }}><Chips>{([['all', 'Toate'], ['strength', 'Forță'], ['cardio', 'Mers și cardio'], ['other', 'Altele']] as const).map(([k, l]) => <Chip key={k} small label={l} selected={filter === k} onPress={() => { setFilter(k); setLimit(5); }} />)}</Chips></View>
          <Month ym={ym} setYm={setYm} today={today} weekStartsOn={m.weekStartsOn} done={done} onDay={setDay} />

          <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}><T style={[mStyles.h, { flex: 1 }]}>Recent sessions</T><LinkBtn label="Notează" onPress={() => setLog(true)} /></View>
          {done.slice(0, limit).map((w) => <SessionRow key={w.id} m={m} w={w} />)}
          {!done.length ? <T v="label" style={{ marginTop: space.md }}>Nimic în această categorie încă.</T> : null}
          {done.length > limit ? <LinkBtn strong label="Mai multe" onPress={() => setLimit((x) => x + 20)} /> : null}

          <ExerciseProgress m={m} />
        </>
      )}

      <GymConfidence m={m} />
      <Body today={today} />

      {day && inDay.length ? (
        <BottomSheet title={longDate(day)} onClose={() => setDay(null)}>
          {inDay.map((w) => <SessionRow key={w.id} m={m} w={w} noDate onPress={() => { setDay(null); openSession(w.id); }} />)}
        </BottomSheet>
      ) : null}
      {log ? <LogSheet m={m} date={today} onClose={() => setLog(false)} /> : null}
    </View>
  );
}

const monthEnd = (ym: string) => `${ym}-${String(daysInMonth(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)))).padStart(2, '0')}`;
const shiftYm = (ym: string, k: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + k, 1)).toISOString().slice(0, 7);

function Big({ v, l }: { v: string; l: string }) {
  return <View style={{ width: '33.33%', paddingRight: space.sm }} accessible accessibilityLabel={`${v} ${l}`}><T style={{ fontFamily: fonts.serif, fontSize: 31, lineHeight: 36, color: colors.ink, ...lining }} numberOfLines={1}>{v}</T><T v="label" style={{ fontSize: 13, lineHeight: 17 }}>{l}</T></View>;
}

/* ---------- Finding your rhythm ---------- */

/** Consecvență, nu performanță: minutele fiecărei zile din săptămână, apoi zilele active pe săptămâni sau pe luni. */
function Rhythm({ period, from, to, today, done, weekStartsOn }: { period: Period; from: LocalDate; to: LocalDate; today: LocalDate; done: Workout[]; weekStartsOn: 0 | 1 }) {
  const xs = done.filter((w) => w.date >= from && w.date <= to);
  const active = (a: LocalDate, b: LocalDate) => new Set(xs.filter((w) => w.date >= a && w.date <= b).map((w) => w.date)).size;
  let data: { label: string; value: number }[] = [], caption = '';
  if (period === 'week') {
    const eff = effectiveMinutes(xs);
    data = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((x) => ({ label: DAY_SHORT[weekday(x)], value: xs.filter((w) => w.date === x).reduce((n, w) => n + (eff.get(w.id) ?? 0), 0) }));
    caption = 'Minute active pe zi';
  } else if (period === 'month') {
    for (let a = startOfWeek(from, weekStartsOn); a <= to; a = addDays(a, 7)) { const s0 = a < from ? from : a, e0 = addDays(a, 6) > to ? to : addDays(a, 6); data.push({ label: `${Number(s0.slice(8))}–${Number(e0.slice(8))}`, value: active(s0, e0) }); }
    caption = 'Zile active pe săptămână';
  } else {
    const first = [from.slice(0, 7), shiftYm(today.slice(0, 7), -11)].sort()[1];
    for (let y = first; y <= today.slice(0, 7); y = shiftYm(y, 1)) data.push({ label: monthName(Number(y.slice(5, 7))).slice(0, 3), value: active(`${y}-01`, monthEnd(y)) });
    caption = `Zile active pe lună${first > from.slice(0, 7) ? ', ultimele 12 luni' : ''}`;
  }
  return (
    <View>
      <T style={mStyles.h}>Finding your rhythm</T>
      {data.some((x) => x.value) ? (
        <><T v="label" style={{ fontSize: 13, marginBottom: space.sm }}>{caption}</T><Bars data={data} /></>
      ) : <T v="label">{xs.length ? 'Sesiunile din perioada asta nu au durata notată.' : 'Încă nimic în perioada asta. Ritmul se vede după prima mișcare.'}</T>}
    </View>
  );
}
function Bars({ data, format = String }: { data: { label: string; value: number }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((x) => x.value)), H = 56;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, maxWidth: data.length < 4 ? 64 * data.length : undefined }} accessible accessibilityLabel={data.map((x) => `${x.label}: ${format(x.value)}`).join(', ')}>
      {data.map((x, i) => (
        <View key={i} style={{ flex: 1, alignItems: 'center' }}>
          <T v="label" style={{ fontSize: 11.5, lineHeight: 15, color: colors.ink, ...lining }} numberOfLines={1}>{x.value ? format(x.value) : ' '}</T>
          <View style={{ width: '56%', maxWidth: 22, height: x.value ? Math.max(4, (x.value / max) * H) : 2, backgroundColor: x.value ? SAGE : colors.divider, borderTopLeftRadius: 4, borderTopRightRadius: 4, marginTop: 2 }} />
          <T v="label" style={{ fontSize: 11, lineHeight: 15, marginTop: 4, ...lining }} numberOfLines={1}>{x.label}</T>
        </View>
      ))}
    </View>
  );
}

/* ---------- Calendarul ---------- */

const FAMS = Object.keys(FAMILY) as (keyof typeof FAMILY)[];
function Month({ ym, setYm, today, weekStartsOn, done, onDay }: { ym: string; setYm: (x: string) => void; today: LocalDate; weekStartsOn: 0 | 1; done: Workout[]; onDay: (x: LocalDate) => void }) {
  const [y, mo] = ym.split('-').map(Number);
  const lead = (weekday(`${ym}-01`) - weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth(y, mo) }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const on = new Map<LocalDate, Set<string>>();
  for (const w of done) on.set(w.date, (on.get(w.date) ?? new Set()).add(familyOf(w.type)));
  const last = ym >= today.slice(0, 7);
  return (
    <View style={{ marginTop: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={() => setYm(shiftYm(ym, -1))} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><T v="heading">‹</T></Pressable>
        <T v="body" style={{ flex: 1, textAlign: 'center', ...lining }}>{monthName(mo)} {y}</T>
        <Pressable onPress={() => setYm(shiftYm(ym, 1))} disabled={last} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, { alignItems: 'flex-end' }, last && { opacity: 0.3 }]}><T v="heading">›</T></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>{Array.from({ length: 7 }, (_, i) => (i + weekStartsOn) % 7).map((i) => <T key={i} v="label" style={{ flex: 1, textAlign: 'center', fontSize: 11.5 }}>{DAY_SHORT[i]}</T>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => <View key={w} style={{ flexDirection: 'row' }}>{cells.slice(w * 7, w * 7 + 7).map((c, i) => { const fs = c ? FAMS.filter((f) => on.get(c)?.has(f)) : []; return <View key={i} style={{ flex: 1, alignItems: 'center' }}>{c ? (
        <Pressable onPress={() => onDay(c)} disabled={!fs.length} accessibilityRole={fs.length ? 'button' : undefined} accessibilityLabel={`${shortDate(c)}${fs.length ? `: ${fs.map((f) => FAMILY[f].label.toLowerCase()).join(', ')}` : ''}`} style={s.cal}>
          <View style={[s.num, fs.length > 0 && { backgroundColor: '#EFEDE3' }, c === today && { borderWidth: 1.2, borderColor: colors.ink }]}><T v="label" style={{ fontSize: 13, lineHeight: 17, color: c > today ? colors.faint : colors.ink, ...lining }}>{Number(c.slice(8))}</T></View>
          <View style={{ flexDirection: 'row', gap: 3, height: 7, marginTop: 2 }}>{fs.map((f) => <View key={f} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: FAMILY[f].color }} />)}</View>
        </Pressable>
      ) : null}</View>; })}</View>)}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.xs }}>{FAMS.map((f) => <View key={f} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: FAMILY[f].color }} /><T v="label" style={{ fontSize: 12 }}>{FAMILY[f].label}</T></View>)}</View>
    </View>
  );
}

/* ---------- Stronger than yesterday ---------- */

const dm = (x: LocalDate) => `${Number(x.slice(8))}.${x.slice(5, 7)}`;
type Metric = 'weight' | 'reps' | 'seconds' | 'minutes';
const METRIC: Record<Metric, { name: string; unit: string }> = { weight: { name: 'Greutate', unit: 'kg' }, reps: { name: 'Repetări', unit: 'rep.' }, seconds: { name: 'Menținere', unit: 's' }, minutes: { name: 'Minute', unit: 'min' } };
const metricsOf = (x: Series) => (['weight', 'reps', 'seconds', 'minutes'] as Metric[]).filter((k) => x.points.some((p) => p[k] != null));
/** O serie = același exercițiu, pe același aparat, cu greutatea citită la fel. Doar așa valorile se pot compara. */
function ExerciseProgress({ m }: { m: Movement }) {
  const series = exerciseSeries(m.d).filter((x) => metricsOf(x).length);
  const groups = [...new Map(series.map((x) => [exerciseKey(x.name), x.name])).entries()].map(([k, name]) => ({ k, name, series: series.filter((x) => exerciseKey(x.name) === k) }));
  const [name, setName] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric | null>(null);
  const [sheet, setSheet] = useState<null | 'pick' | 'history'>(null);
  if (!groups.length) return null;
  const g = groups.find((x) => x.k === name) ?? [...groups].sort((a, b) => Number(Math.max(...b.series.map((x) => x.points.length)) > 1) - Number(Math.max(...a.series.map((x) => x.points.length)) > 1))[0];
  const x = g.series.find((y) => y.key === key) ?? [...g.series].sort((a, b) => b.points.length - a.points.length)[0];
  const ms = metricsOf(x), mt = metric && ms.includes(metric) ? metric : ms[0];
  const pts = x.points.filter((p) => p[mt] != null);
  const a = pts[0], b = pts.at(-1)!;
  const u = mt === 'weight' ? (x.loadMode === 'dumbbell_each_kg' ? 'kg pe ganteră' : 'kg') : METRIC[mt].unit;
  // repetările se compară direct doar la aceeași greutate
  const same = mt !== 'reps' || a.weight === b.weight;
  const diff = Math.round((b[mt]! - a[mt]!) * 100) / 100;
  const at = (p: typeof a) => (mt === 'reps' && p.weight != null ? `, la ${num(p.weight)} kg` : mt === 'weight' && p.reps != null ? ` × ${p.reps}` : '');
  const label = (y: Series) => [m.machineName(y.machineProfileId), m.locName(y.locationId)].filter(Boolean).join(', ') || (y.exerciseId ? 'Fără locație' : 'Istoric anterior');
  const def = x.exerciseId ? m.byId.get(x.exerciseId) : undefined;
  return (
    <View>
      <T style={[mStyles.h, { marginBottom: 0 }]}>Stronger than yesterday</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
        <Art ill={def?.illustration} name={g.name} frame={0} width={64} />
        <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, fontSize: 21, lineHeight: 25, color: colors.ink }}>{g.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{x.points.length} {x.points.length === 1 ? 'sesiune' : 'sesiuni'}{g.series.length === 1 && x.locationId ? ` · ${label(x)}` : ''}</T></View>
        {groups.length > 1 ? <LinkBtn strong label="Schimbă" onPress={() => setSheet('pick')} /> : null}
      </View>
      {g.series.length > 1 ? <View style={{ marginTop: space.sm }}><Chips>{g.series.map((y) => <Chip key={y.key} small label={`${label(y)}${g.series.some((z) => z !== y && label(z) === label(y)) && y.loadMode ? `, ${LOAD_LABEL[y.loadMode]}` : ''}`} selected={y.key === x.key} onPress={() => setKey(y.key)} />)}</Chips><T v="label" style={{ fontSize: 12.5, marginTop: 5, lineHeight: 17 }}>Fiecare aparat are evoluția lui; kilogramele afișate diferă de la unul la altul.</T></View> : null}
      {ms.length > 1 ? <View style={{ marginTop: space.sm }}><Chips>{ms.map((k) => <Chip key={k} small label={METRIC[k].name} selected={mt === k} onPress={() => setMetric(k)} />)}</Chips></View> : null}
      {pts.length > 1 ? (
        <>
          <View style={{ flexDirection: 'row', marginTop: space.md }}>
            <Cmp l={`Prima, ${dm(a.date)}`} v={`${num(a[mt]!)}`} u={`${u}${at(a)}`} />
            <Cmp l={`Ultima, ${dm(b.date)}`} v={`${num(b[mt]!)}`} u={`${u}${at(b)}`} />
            <Cmp l="Diferența" v={same ? `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${num(Math.abs(diff))}` : '–'} u={same ? u : 'greutăți diferite'} />
          </View>
          <View style={{ marginTop: space.md }}><Bars format={num} data={pts.slice(-10).map((p) => ({ label: `${Number(p.date.slice(8))}.${Number(p.date.slice(5, 7))}`, value: p[mt] ?? 0 }))} /></View>
          {mt === 'weight' && diff < 0 ? <T v="label" style={{ fontSize: 13, marginTop: space.sm, lineHeight: 18 }}>O greutate mai mică nu e un pas înapoi. Contează și tehnica, repetările și odihna.</T> : null}
        </>
      ) : <T v="label" style={{ marginTop: space.sm, ...lining }}>{`${num(b[mt]!)} ${u}${at(b)}, pe ${shortDate(b.date)}. Comparația apare de la a doua sesiune.`}</T>}
      <LinkBtn strong label="Istoricul sesiunilor" onPress={() => setSheet('history')} />

      {sheet === 'pick' ? (
        <BottomSheet title="Alege exercițiul" onClose={() => setSheet(null)}>
          {groups.map((y) => { const last = y.series[0].points.at(-1)!; return (
            <Pressable key={y.k} onPress={() => { setName(y.k); setKey(null); setMetric(null); setSheet(null); }} accessibilityRole="radio" accessibilityState={{ checked: y.k === g.k }} style={[kitStyles.row, { paddingVertical: space.sm }]}>
              <Art ill={y.series[0].exerciseId ? m.byId.get(y.series[0].exerciseId)?.illustration : null} name={y.name} frame={0} width={52} />
              <View style={{ flex: 1 }}><T v="body">{y.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{usedText({ sets: last.log, loadMode: y.series[0].loadMode })}</T></View>
            </Pressable>
          ); })}
        </BottomSheet>
      ) : null}
      {sheet === 'history' ? (
        <BottomSheet title={g.name} onClose={() => setSheet(null)}>
          {x.loadMode && hasWeight(x.loadMode) ? <T v="label" style={{ fontSize: 13 }}>{[label(x), LOAD_LABEL[x.loadMode]].join(' · ')}</T> : null}
          {[...x.points].reverse().map((p) => (
            <Pressable key={p.workoutId} onPress={() => { setSheet(null); openSession(p.workoutId); }} accessibilityRole="button" accessibilityHint="Deschide sesiunea" style={{ paddingVertical: space.md, ...mStyles.line }}>
              <T v="label" style={{ fontSize: 13, ...lining }}>{longDate(p.date)}</T>
              <T v="body" style={lining}>{p.log.map((y) => setText(y, x.loadMode)).join(', ')}</T>
              {p.note ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 17, lineHeight: 22, color: colors.ink }}>{p.note}</T> : null}
            </Pressable>
          ))}
        </BottomSheet>
      ) : null}
    </View>
  );
}
function Cmp({ l, v, u }: { l: string; v: string; u: string }) {
  return <View style={{ flex: 1, paddingRight: space.sm }} accessible><T v="label" style={{ fontSize: 12, lineHeight: 16, ...lining }}>{l}</T><T style={{ fontFamily: fonts.serif, fontSize: 28, lineHeight: 33, color: colors.ink, ...lining }}>{v}</T><T v="label" style={{ fontSize: 12, lineHeight: 15, ...lining }}>{u}</T></View>;
}

/* ---------- Gym Confidence ---------- */

const RANK: Record<Confidence, number> = { confident: 0, familiar: 1, learn: 2 };
function GymConfidence({ m }: { m: Movement }) {
  const store = useStore();
  const act = useAct();
  const [open, setOpen] = useState(false);
  const xs = m.list.filter((e) => isMachine(e) || confidenceOf(m.mset, e) === 'confident');
  const sure = xs.filter((e) => confidenceOf(m.mset, e) === 'confident');
  const ch = m.challenges.filter((c) => c.metric === 'machines_learned').map((c) => ({ c, p: challengeProgress(c, m.d.workouts, m.mset, m.today) })).find((x) => x.p.state === 'active');
  const promise = ch ? `${ch.c.title}: ${ch.p.value}/${ch.p.target}` : null;
  return (
    <View>
      <T style={mStyles.h}>Gym Confidence</T>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={{ paddingVertical: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}><T v="body" style={{ flex: 1, ...lining }}>{sure.length ? `${sure.length} din ${xs.length} aparate, cu încredere` : 'Marchează aparatele pe măsură ce le înveți'}</T><T v="label">Vezi lista</T></View>
        <View style={{ flexDirection: 'row', gap: 4, marginTop: space.sm }} aria-hidden>{[...xs].sort((p, q) => RANK[confidenceOf(m.mset, p)] - RANK[confidenceOf(m.mset, q)]).map((e) => { const l = confidenceOf(m.mset, e); return <View key={e.id} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: l === 'confident' ? SAGE : l === 'familiar' ? '#CFD8C8' : colors.divider }} />; })}</View>
        {promise ? <T v="label" style={{ fontSize: 13, marginTop: 6, ...lining }}>{promise}</T> : null}
      </Pressable>
      {open ? (
        <BottomSheet title="Gym Confidence" onClose={() => setOpen(false)}>
          <T v="label" style={{ lineHeight: 20 }}>Bifează un aparat când îl folosești cu încredere. Poți scoate bifa oricând.{promise ? ` ${promise}.` : ''}</T>
          {(['confident', 'familiar', 'learn'] as Confidence[]).map((l) => { const ys = xs.filter((e) => confidenceOf(m.mset, e) === l); return ys.length ? (
            <View key={l}><T v="meta" style={{ marginTop: space.lg, ...lining }}>{CONFIDENCE_LABEL[l]} · {ys.length}</T>
              {ys.map((e) => (
                <View key={e.id} style={[kitStyles.row, { paddingVertical: 6 }]}>
                  <Pressable onPress={() => { setOpen(false); router.push({ pathname: '/movement/exercise/[id]', params: { id: e.id } }); }} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md }}><Art ill={e.illustration} name={e.name} frame={0} width={52} /><T v="body" style={{ flex: 1 }}>{e.name}</T></Pressable>
                  <Pressable onPress={() => void act(() => setConfidence(store, e.id, l === 'confident' ? 'familiar' : 'confident'))} accessibilityRole="checkbox" accessibilityState={{ checked: l === 'confident' }} accessibilityLabel={`${e.name}, îl folosesc cu încredere`} style={s.tick}><View style={[s.tickIn, l === 'confident' && { backgroundColor: SAGE, borderColor: SAGE }]}>{l === 'confident' ? <Check size={16} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View></Pressable>
                </View>
              ))}
            </View>
          ) : null; })}
        </BottomSheet>
      ) : null}
    </View>
  );
}

/* ---------- Repere personale ---------- */

function Body({ today }: { today: LocalDate }) {
  const store = useStore();
  const xs = useCollection('bodyEntries').slice().sort((a, b) => b.date.localeCompare(a.date));
  const [list, setList] = useState(false);
  const [edit, setEdit] = useState<BodyEntry | 'new' | null>(null);
  return (
    <>
      <T style={mStyles.h}>Repere personale</T>
      <Pressable onPress={() => (xs.length ? setList(true) : setEdit('new'))} accessibilityRole="button" style={[kitStyles.row, { minHeight: 52 }]}><View style={{ flex: 1 }}><T v="body">{xs.length ? `${xs.length} ${xs.length === 1 ? 'înregistrare' : 'înregistrări'}` : 'Fotografii și măsurători, dacă vrei'}</T><T v="label" style={{ fontSize: 13 }}>Rămân doar pe acest telefon.</T></View><T v="label">{xs.length ? 'Vezi' : 'Adaugă'}</T></Pressable>
      {list ? (
        <BottomSheet title="Repere personale" onClose={() => setList(false)} footer={<Button label="Adaugă" onPress={() => setEdit('new')} />}>
          {xs.map((e) => (
            <View key={e.id} style={{ paddingVertical: space.md, ...mStyles.line }}>
              <T v="body" style={{ fontFamily: fonts.sansMedium }}>{longDate(e.date)}</T>
              {e.photos.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm }}>{e.photos.map((p) => <Image key={p.id} source={{ uri: p.dataUrl }} accessibilityLabel={`Fotografie din ${longDate(e.date)}`} style={{ width: 96, height: 128, borderRadius: radius.sm }} />)}</View> : null}
              {Object.entries(e.measurements).length ? <T v="label" style={{ marginTop: 4, ...lining }}>{Object.entries(e.measurements).map(([k, v]) => `${MEASURES.find((x) => x.id === k)?.label ?? k} ${num(v)} cm`).join(' · ')}</T> : null}
              {e.notes ? <T v="label" style={{ marginTop: 4 }}>{e.notes}</T> : null}
              <View style={{ flexDirection: 'row', gap: space.xl }}><LinkBtn label="Editează" onPress={() => setEdit(e)} /><LinkBtn danger label="Șterge definitiv" onPress={() => deleteBodyEntry(store, e)} /></View>
            </View>
          ))}
          {!xs.length ? <T v="label">Nicio înregistrare.</T> : null}
        </BottomSheet>
      ) : null}
      {edit ? <BodyForm today={today} e={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function BodyForm({ today, e, onClose }: { today: LocalDate; e: BodyEntry | null; onClose: () => void }) {
  const store = useStore();
  const [date, setDate] = useState<LocalDate>(e?.date ?? today);
  const [photos, setPhotos] = useState<Attachment[]>(e?.photos ?? []);
  const [ms, setMs] = useState<Record<string, number | null>>(e?.measurements ?? {});
  const [notes, setNotes] = useState(e?.notes ?? '');
  const [err, setErr] = useState<string | null>(null);
  return (
    <BottomSheet title="Reper personal" onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={async () => { try { await saveBodyEntry(store, { date, photos, measurements: ms, notes }, e?.id); onClose(); } catch (x) { setErr((x as Error).message); } }} /></View>}>
      <T v="label" style={{ lineHeight: 20 }}>Totul e opțional. Rămâne doar pe acest telefon: nu ajunge la Milo și nici în backup, deci se pierde dacă ștergi aplicația.</T>
      <Field label="Data"><DateField label="Data" value={date} onChange={(v) => setDate(v ?? today)} defaultDate={today} emptyLabel="Azi" /></Field>
      <Field label="Fotografii">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{photos.map((p) => <Pressable key={p.id} onPress={() => setPhotos((x) => x.filter((y) => y.id !== p.id))} accessibilityRole="button" accessibilityLabel="Scoate fotografia"><Image source={{ uri: p.dataUrl }} style={{ width: 84, height: 112, borderRadius: radius.sm }} /><T v="label" style={{ fontSize: 12, textAlign: 'center' }}>Scoate</T></Pressable>)}</View>
        {photos.length < 4 ? <LinkBtn strong label="Adaugă o fotografie" onPress={async () => { try { const p = await pickImage(1200); if (p) setPhotos((x) => [...x, { id: newId(), kind: 'image', name: p.name, mime: p.mime, size: p.size, dataUrl: p.dataUrl, createdAt: new Date().toISOString() }]); } catch (x) { setErr((x as Error).message); } }} /> : null}
      </Field>
      <Field label="Măsurători"><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{MEASURES.map((x) => <View key={x.id} style={{ alignItems: 'center' }}><T v="label" style={{ fontSize: 13, marginBottom: 4 }}>{x.label}</T><NumInput decimal value={ms[x.id]} onChange={(v) => setMs((y) => ({ ...y, [x.id]: v }))} label={x.label} unit="cm" /></View>)}</View></Field>
      <Field label="Note"><Input value={notes} onChangeText={setNotes} multiline /></Field>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  cal: { alignItems: 'center', justifyContent: 'center', width: 44, minHeight: 44, paddingTop: 2 },
  num: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  tick: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  tickIn: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.2, borderColor: '#C9C2B4', alignItems: 'center', justifyContent: 'center' },
});
