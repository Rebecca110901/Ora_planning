/**
 * My cycle. — date private, separate de restul aplicației (Milo, căutare, notificări, Insights
 * nu le văd fără permisiunea ta). Estimările nu sunt diagnostic și nici metodă contraceptivă.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import {
  clearDayLog, cycleStats, deleteAllCycleData, deletePeriod, diffDays, editPeriod, endPeriod, exportReport, FLOW_LABEL, logFor, periods,
  predictNext, saveDayLog, saveSettings, settings as cycleSettings, startPeriod, SYMPTOMS, symptomStats, today as cycleToday,
} from '@/domain/cycle';
import { cycleRows, dayMark, MIN_CHECKINS, untilText, type DayMark } from '@/domain/cycleView';
import { addDays, daysInMonth, pad, toLocalDate, weekday } from '@/domain/time';
import type { CycleRecord, SymptomLog } from '@/domain/types';
import { downloadText } from '@/ui/attachments';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { longDate, monthName } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, Tabs } from '@/ui/kit';
import { TimeField } from '@/ui/pickers';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, hairline, lining, radius, space } from '@/ui/theme';

const C = { period: '#B88F8B', periodSoft: '#EAD7D3', sand: '#E9DFCB', sage: '#C9D3BF', lavender: '#D9D0E2', fertile: '#D5DDE6' };

function useRun() {
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      if (msg) notify(msg);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
}

export default function CycleScreen() {
  const [tab, setTab] = useState<'today' | 'history' | 'settings'>('today');
  return (
    <Screen bottomInset={64}>
      <BackButton />
      <EditorialHeader title="My cycle." compact />
      <Tabs value={tab} onChange={(v) => setTab(v as 'today')} options={[{ value: 'today', label: 'Azi' }, { value: 'history', label: 'Istoric' }, { value: 'settings', label: 'Confidențialitate' }]} />
      {tab === 'today' ? <TodayTab /> : null}
      {tab === 'history' ? <HistoryTab /> : null}
      {tab === 'settings' ? <SettingsTab /> : null}
    </Screen>
  );
}

/* ---------- Azi ---------- */

function TodayTab() {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const date = toLocalDate(new Date(), profile.timezone);
  const records = useCollection('cycleRecords');
  const logs = useCollection('symptomLogs');
  useCollection('cycleSettings');
  const s = cycleSettings(store);
  const st = cycleStats(records);
  const pred = predictNext(records);
  const t = cycleToday(records, date, s);
  const [ym, setYm] = useState({ y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)) });
  const [day, setDay] = useState<string | null>(null);
  const [record, setRecord] = useState(false);

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <CycleRing day={t.cycleDay} length={st.avgCycle} periodDays={st.avgPeriod ?? 5} phase={t.phase} />
        <View style={{ flex: 1 }}>
          <T v="meta" style={{ fontSize: 10 }}>Următoarea · estimare</T>
          {pred ? (
            <>
              <T style={styles.range}>{dateRange(pred.earliest, pred.latest)}</T>
              <T v="label" style={{ marginTop: 4, color: colors.ink }}>{untilText(pred, date)}</T>
              <T v="label" style={{ fontSize: 12, marginTop: 2 }}>încredere {pred.confidence}</T>
            </>
          ) : <T v="label" style={{ marginTop: 4 }}>{records.length ? 'Încă un ciclu înregistrat și pot face o primă estimare (cu incertitudine mare).' : 'Estimările apar după cel puțin două începuturi înregistrate. Nu presupun un ciclu standard.'}</T>}
        </View>
      </View>
      {st.avgCycle || st.avgPeriod ? <T v="label" style={{ fontSize: 13, marginTop: space.md }}>{[st.avgCycle ? `Ciclu: ${st.avgCycle} zile (mediană)` : '', st.avgPeriod ? `menstruație: ${st.avgPeriod} zile` : ''].filter(Boolean).join(' · ')}</T> : null}
      {pred ? <T v="label" style={{ fontSize: 12, marginTop: 2 }}>{pred.note}</T> : null}

      <View style={styles.monthHead}>
        <Pressable onPress={() => setYm(({ y, m }) => (m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 }))} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
        <T v="heading" style={{ flex: 1, textAlign: 'center', fontSize: 22 }}>{monthName(ym.m)} {ym.y}</T>
        <Pressable onPress={() => setYm(({ y, m }) => (m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 }))} accessibilityRole="button" accessibilityLabel="Luna următoare" style={kitStyles.iconBtn}><ChevronRight size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
      </View>
      <Month y={ym.y} m={ym.m} records={records} logs={logs} today={date} fertility={s.fertilityPredictions} weekStartsOn={profile.weekStartsOn} onDay={setDay} />
      <Legend marks={new Set(monthDays(ym.y, ym.m).map((d) => dayMark(records, logs, d, s, date)))} logged={monthDays(ym.y, ym.m).some((d) => logFor(logs, d))} />
      {t.openPeriod ? (
        <View style={{ marginTop: space.lg }}>
          <T v="body">Menstruație în curs din {longDate(t.openPeriod.periodStart)} (ziua {diffDays(t.openPeriod.periodStart, date) + 1}).</T>
          <View style={kitStyles.actions}>
            <Button label="S-a terminat azi" onPress={() => run(() => endPeriod(store, t.openPeriod!, date), 'Notat.')} />
            <Button label="S-a terminat ieri" variant="ghost" onPress={() => run(() => endPeriod(store, t.openPeriod!, addDays(date, -1)), 'Notat.')} />
          </View>
        </View>
      ) : null}
      <View style={{ alignItems: 'flex-start', gap: space.sm, marginTop: t.openPeriod ? space.sm : space.lg }}>
        {!t.openPeriod ? <Button label="+ Înregistrează menstruația" onPress={() => setRecord(true)} /> : null}
        <Button label={logFor(logs, date) ? 'Check-in-ul de azi ✓' : 'Check-in azi (opțional)'} variant="ghost" onPress={() => setDay(date)} />
      </View>
      <T v="label" style={{ fontSize: 12, marginTop: space.lg }}>Fazele și cercul sunt o simplificare vizuală, nu o delimitare biologică exactă. Estimările nu sunt diagnostic și nici metodă contraceptivă. Dacă ai simptome care te îngrijorează, vorbește cu un medic.</T>
      {day ? <DaySheet date={day} today={date} onClose={() => setDay(null)} /> : null}
      {record ? <StartSheet today={date} onClose={() => setRecord(false)} /> : null}
    </View>
  );
}

function StartSheet({ today, onClose }: { today: string; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const [startDate, setStartDate] = useState(today);
  return (
    <BottomSheet title="Înregistrează menstruația" onClose={onClose} footer={<Button label="Înregistrează începutul" onPress={async () => { if (await run(() => startPeriod(store, startDate), 'Înregistrat. Estimările s-au recalculat.')) onClose(); }} />}>
      <Field label="A început menstruația"><DateField value={startDate} onChange={(v) => setStartDate(v ?? today)} label="Data începutului" defaultDate={today} emptyLabel="Azi" /></Field>
    </BottomSheet>
  );
}

/** „20 – 24 ianuarie” sau „29 ianuarie – 3 februarie”. */
function dateRange(a: string, b: string) {
  const [x, y] = [a, b].map((d) => longDate(d).replace(/ \d{4}$/, '').replace(' ', '\u00a0'));
  return a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} – ${y}` : `${x}\u00a0– ${y}`;
}

function CycleRing({ day, length, periodDays, phase }: { day: number | null; length: number | null; periodDays: number; phase: string }) {
  const size = useWindowDimensions().width < 350 ? 132 : 150, sw = 12, r = (size - sw) / 2, c = size / 2;
  const arc = (from: number, to: number, color: string, key: string) => {
    const a0 = -Math.PI / 2 + from * 2 * Math.PI, a1 = -Math.PI / 2 + to * 2 * Math.PI;
    const large = to - from > 0.5 ? 1 : 0;
    return <Path key={key} d={`M ${c + r * Math.cos(a0)} ${c + r * Math.sin(a0)} A ${r} ${r} 0 ${large} 1 ${c + r * Math.cos(a1)} ${c + r * Math.sin(a1)}`} stroke={color} strokeWidth={sw} fill="none" />;
  };
  const L = length ?? 0;
  const pos = day && L ? Math.min(1, (day - 0.5) / L) : null;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityLabel={day ? `Ziua ${day} a ciclului, faza ${phase}` : 'Fără date încă'}>
      <Svg width={size} height={size} style={{ position: 'absolute', overflow: 'visible' }}>
        <Circle cx={c} cy={c} r={r} stroke="#EFEAE0" strokeWidth={sw} fill="none" />
        {L ? [arc(0, periodDays / L, C.period, 'p'), arc(periodDays / L, Math.max(periodDays / L, (L - 14) / L), C.sage, 'f'), arc(Math.max(periodDays / L, (L - 14) / L), 1, C.lavender, 'l')] : null}
        {pos != null ? <Circle cx={c + r * Math.cos(-Math.PI / 2 + pos * 2 * Math.PI)} cy={c + r * Math.sin(-Math.PI / 2 + pos * 2 * Math.PI)} r={9} fill={colors.surfaceRaised} stroke={colors.ink} strokeWidth={2} /> : null}
      </Svg>
      <T v="meta">{day ? 'Ziua' : ''}</T>
      <T v="title" style={{ fontSize: 40, lineHeight: 44 }}>{day ?? '—'}</T>
      <T v="label" style={{ fontSize: 12, textAlign: 'center', maxWidth: 100 }}>{phase === 'necunoscută' ? (day ? 'fază necunoscută' : 'fără date') : phase}</T>
      {phase === 'foliculară' || phase === 'luteală' ? <T v="label" style={{ fontSize: 11, lineHeight: 13 }}>estimare</T> : null}
    </View>
  );
}

const MARK_STYLE: Record<DayMark, object | null> = {
  period: { backgroundColor: C.period },
  assumed: { borderWidth: 1, borderColor: C.period },
  start_estimated: { borderWidth: 1.5, borderColor: C.period, borderStyle: 'dashed' },
  spotting: { backgroundColor: C.periodSoft },
  fertile_estimated: { borderWidth: 1.5, borderColor: '#8FA3B5', borderStyle: 'dashed' },
  none: null,
};
const MARK_LABEL: Record<DayMark, string> = { period: 'menstruație înregistrată', assumed: 'menstruație presupusă, sfârșitul nu e notat', start_estimated: 'în intervalul estimat de începere', spotting: 'spotting', fertile_estimated: 'fereastră fertilă estimată', none: '' };
const monthDays = (y: number, m: number) => Array.from({ length: daysInMonth(y, m) }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`);

function Month({ y, m, records, logs, today, fertility, weekStartsOn, onDay }: { y: number; m: number; records: CycleRecord[]; logs: SymptomLog[]; today: string; fertility: boolean; weekStartsOn: 0 | 1; onDay: (d: string) => void }) {
  const first = `${y}-${pad(m)}-01`;
  const lead = (weekday(first) - weekStartsOn + 7) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...monthDays(y, m)];
  while (cells.length % 7) cells.push(null);
  const names = weekStartsOn === 1 ? ['L', 'M', 'M', 'J', 'V', 'S', 'D'] : ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
  return (
    <View>
      <View style={{ flexDirection: 'row' }}>{names.map((x, i) => <T key={i} v="meta" style={{ flex: 1, textAlign: 'center', marginBottom: 4 }}>{x}</T>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={styles.cell} />;
            const k = dayMark(records, logs, d, { fertilityPredictions: fertility }, today);
            const logged = !!logFor(logs, d);
            return (
              <Pressable key={i} onPress={() => onDay(d)} disabled={d > addDays(today, 0) && k === 'none'} style={styles.cell} accessibilityRole="button" accessibilityLabel={`${Number(d.slice(8))}: ${d === today ? 'azi ' : ''}${MARK_LABEL[k]}${logged ? ', cu check-in' : ''}`}>
                <View style={[styles.dot, MARK_STYLE[k], d === today && { borderWidth: 1.5, borderColor: colors.ink, borderStyle: 'solid' }]}>
                  <T v="label" style={{ color: k === 'period' ? '#fff' : d > today ? colors.faint : colors.ink, fontSize: 13 }}>{Number(d.slice(8))}</T>
                </View>
                {logged ? <View style={styles.logged} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Arată doar marcajele care apar în luna deschisă; cele de bază rămân mereu. */
function Legend({ marks, logged }: { marks: Set<DayMark>; logged: boolean }) {
  const items: [string, object][] = [
    ['înregistrată', MARK_STYLE.period!], ['ar putea începe (estimare)', MARK_STYLE.start_estimated!], ['azi', { borderWidth: 1.5, borderColor: colors.ink }],
    ...(marks.has('assumed') ? [['presupusă, fără sfârșit notat', MARK_STYLE.assumed!] as [string, object]] : []),
    ...(marks.has('spotting') ? [['spotting', MARK_STYLE.spotting!] as [string, object]] : []),
    ...(marks.has('fertile_estimated') ? [['fereastră fertilă (estimare)', MARK_STYLE.fertile_estimated!] as [string, object]] : []),
  ];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 4, marginTop: space.sm }}>
      {items.map(([l, x]) => <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={[{ width: 11, height: 11, borderRadius: 6 }, x]} /><T v="label" style={{ fontSize: 12 }}>{l}</T></View>)}
      {logged ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={[styles.logged, { position: 'relative', bottom: 0 }]} /><T v="label" style={{ fontSize: 12 }}>check-in</T></View> : null}
    </View>
  );
}

const MOODS = ['calmă', 'bine', 'energică', 'iritabilă', 'tristă', 'anxioasă', 'obosită'];

function DaySheet({ date, today, onClose }: { date: string; today: string; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const logs = useCollection('symptomLogs');
  const records = useCollection('cycleRecords');
  const cur = logFor(logs, date);
  const [flow, setFlow] = useState<SymptomLog['flow']>(cur?.flow ?? null);
  const [energy, setEnergy] = useState<SymptomLog['energy']>(cur?.energy ?? null);
  const [mood, setMood] = useState(cur?.mood ?? '');
  const [symptoms, setSymptoms] = useState<SymptomLog['symptoms']>(cur?.symptoms ?? []);
  const [note, setNote] = useState(cur?.note ?? '');
  const startHere = periods(records).find((p) => p.periodStart === date);
  const future = date > today;
  const toggle = (name: string) => {
    const ex = symptoms.find((s) => s.name === name);
    if (!ex) setSymptoms([...symptoms, { name, intensity: 1 }]);
    else if ((ex.intensity ?? 1) < 3) setSymptoms(symptoms.map((s) => (s.name === name ? { ...s, intensity: ((s.intensity ?? 1) + 1) as 1 | 2 | 3 } : s)));
    else setSymptoms(symptoms.filter((s) => s.name !== name));
  };
  return (
    <BottomSheet title={longDate(date)} onClose={onClose} footer={future ? undefined : <Button label="Salvează" onPress={async () => { if (await run(() => saveDayLog(store, date, { flow, energy, mood: mood.trim() || null, symptoms, note: note.trim() || undefined }), 'Salvat.')) onClose(); }} />}>
      {future ? <T v="label">Zi viitoare — doar estimări. Check-in-ul se face în ziua respectivă.</T> : (
        <>
          <Field label="Flux"><Chips>{(Object.keys(FLOW_LABEL) as NonNullable<SymptomLog['flow']>[]).map((f) => <Chip key={f} small label={FLOW_LABEL[f]} selected={flow === f} onPress={() => setFlow(flow === f ? null : f)} />)}</Chips></Field>
          <Field label="Energie"><Chips>{([1, 2, 3, 4, 5] as const).map((n) => <Chip key={n} small label={String(n)} selected={energy === n} onPress={() => setEnergy(energy === n ? null : n)} />)}</Chips></Field>
          <Field label="Stare"><Chips>{MOODS.map((x) => <Chip key={x} small label={x} selected={mood === x} onPress={() => setMood(mood === x ? '' : x)} />)}</Chips></Field>
          <Field label="Simptome" hint="Atinge de mai multe ori pentru intensitate (1–3); a patra oară îl scoate.">
            <Chips>{SYMPTOMS.map((x) => { const s = symptoms.find((y) => y.name === x); return <Chip key={x} small label={s ? `${x} ${'•'.repeat(s.intensity ?? 1)}` : x} selected={!!s} onPress={() => toggle(x)} />; })}</Chips>
          </Field>
          <Field label="Notițe"><Input value={note} onChangeText={setNote} multiline maxLength={500} placeholder="opțional" accessibilityLabel="Notițe" /></Field>
          <View style={kitStyles.actions}>
            {!startHere ? <Button label="Menstruația a început în ziua asta" variant="ghost" onPress={async () => { if (await run(() => startPeriod(store, date), 'Înregistrat.')) onClose(); }} /> : null}
            {cur ? <Button label="Șterge check-in-ul" variant="ghost" onPress={async () => { if (await run(() => clearDayLog(store, date), 'Șters.')) onClose(); }} /> : null}
          </View>
          <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Ce nu bifezi nu e considerat absent — doar neînregistrat.</T>
        </>
      )}
    </BottomSheet>
  );
}

/* ---------- Istoric ---------- */

function HistoryTab() {
  const store = useStore();
  const today = toLocalDate(new Date(), useProfile().timezone);
  const run = useRun();
  const records = useCollection('cycleRecords');
  const logs = useCollection('symptomLogs');
  const rows = cycleRows(records);
  const current = rows.find((x) => x.length == null);
  const done = rows.filter((x) => x.length != null);
  const sy = symptomStats(logs);
  const enough = sy.loggedDays >= MIN_CHECKINS;
  const [edit, setEdit] = useState<CycleRecord | null>(null);
  return (
    <View>
      {!rows.length ? <T v="label">Nimic încă.</T> : null}
      {current ? (
        <>
          <T v="meta">Ciclul curent</T>
          <Pressable onPress={() => setEdit(current.p)} style={kitStyles.row} accessibilityRole="button" accessibilityHint="Corectează">
            <View style={{ flex: 1 }}>
              <T style={styles.current}>{current.p.periodStart > today ? 'Începe' : `Ziua ${diffDays(current.p.periodStart, today) + 1}`}<T v="label"> · din {longDate(current.p.periodStart)}</T></T>
              <T v="label" style={{ fontSize: 12 }}>{current.periodDays ? `menstruație ${current.periodDays} ${current.periodDays === 1 ? 'zi' : 'zile'} · ` : diffDays(current.p.periodStart, today) <= 12 ? 'menstruație în curs · ' : 'sfârșit neînregistrat · '}în desfășurare</T>
            </View>
            <ChevronRight size={18} color={colors.faint} strokeWidth={1.5} />
          </Pressable>
        </>
      ) : null}
      {done.length ? <T v="meta" style={{ marginTop: space.xl }}>Cicluri finalizate · {done.length}</T> : null}
      {done.map(({ p, length, periodDays, bar }) => (
        <Pressable key={p.id} onPress={() => setEdit(p)} style={kitStyles.row} accessibilityRole="button" accessibilityHint="Corectează">
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
              <T v="body" style={{ flex: 1 }}>{longDate(p.periodStart)}</T>
              <T v="label" style={{ color: colors.ink }}>{length} zile</T>
            </View>
            {bar ? (
              <View style={{ width: `${Math.round(bar.cycle * 100)}%`, height: 5, borderRadius: 3, backgroundColor: C.sage, overflow: 'hidden', marginVertical: 6 }} aria-hidden>
                <View style={{ width: `${Math.round((bar.period / bar.cycle) * 100)}%`, height: 5, backgroundColor: C.period }} />
              </View>
            ) : null}
            <T v="label" style={{ fontSize: 12 }}>{periodDays ? `menstruație ${periodDays} ${periodDays === 1 ? 'zi' : 'zile'}, până pe ${longDate(p.periodEnd!)}` : 'sfârșit neînregistrat'}{bar ? '' : ' · nu intră în calcule'}</T>
          </View>
          <ChevronRight size={18} color={colors.faint} strokeWidth={1.5} />
        </Pressable>
      ))}
      {done.some((x) => x.bar) ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Bara arată durata ciclului; partea roz e menstruația înregistrată.</T> : null}
      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Simptome · din {sy.loggedDays} {sy.loggedDays === 1 ? 'zi' : 'zile'} cu check-in</T>
      {sy.symptoms.length ? sy.symptoms.map((s) => (
        <View key={s.name} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6 }}>
          <T v="body" style={enough ? { width: 130 } : { flex: 1 }}>{s.name}</T>
          {enough ? <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: '#EFEAE0' }}><View style={{ width: `${Math.round(s.share * 100)}%`, height: 5, borderRadius: 3, backgroundColor: C.period }} /></View> : null}
          <T v="label" style={{ width: 70, textAlign: 'right' }}>{s.days} {s.days === 1 ? 'zi' : 'zile'}</T>
        </View>
      )) : <T v="label">Niciun simptom înregistrat.</T>}
      {enough && sy.avgEnergy != null ? <T v="label" style={{ marginTop: space.sm }}>Energie medie în zilele cu check-in: {sy.avgEnergy}/5.</T> : null}
      {enough ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Barele se raportează doar la zilele cu check-in. Tiparele pe puține date sunt doar observații.</T>
        : sy.loggedDays ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Proporțiile apar după cel puțin {MIN_CHECKINS} zile cu check-in.</T> : null}
      {edit ? <EditPeriodSheet p={edit} onClose={() => setEdit(null)} onDelete={async () => { if (await run(() => deletePeriod(store, edit), 'Șters.')) setEdit(null); }} /> : null}
    </View>
  );
}

function EditPeriodSheet({ p, onClose, onDelete }: { p: CycleRecord; onClose: () => void; onDelete: () => void }) {
  const store = useStore();
  const run = useRun();
  const [start, setStart] = useState(p.periodStart);
  const [end, setEnd] = useState<string | null>(p.periodEnd ?? null);
  return (
    <BottomSheet title="Corectează" onClose={onClose} footer={<Button label="Salvează" onPress={async () => { if (await run(() => editPeriod(store, p, start, end), 'Corectat. Estimările s-au recalculat.')) onClose(); }} />}>
      <Field label="Început"><DateField value={start} onChange={(v) => v && setStart(v)} label="Început" defaultDate={start} /></Field>
      <Field label="Sfârșit"><DateField value={end} onChange={setEnd} label="Sfârșit" emptyLabel="În curs" defaultDate={addDays(start, 4)} /></Field>
      <View style={kitStyles.actions}><Button label="Șterge" variant="danger" onPress={onDelete} /></View>
    </BottomSheet>
  );
}

/* ---------- Confidențialitate ---------- */

function SettingsTab() {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  useCollection('cycleSettings');
  const s = cycleSettings(store);
  const perm = useCollection('permissions')[0];
  const [confirm, setConfirm] = useState(0);
  const today = toLocalDate(new Date(), profile.timezone);
  const toggle = (label: string, hint: string, value: boolean, on: (v: boolean) => void) => (
    <View style={styles.toggle}>
      <View style={{ flex: 1 }}><T v="body">{label}</T><T v="label" style={{ fontSize: 13 }}>{hint}</T></View>
      <Switch value={value} onValueChange={on} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel={label} />
    </View>
  );
  return (
    <View>
      <StatusNote>Datele stau doar pe acest telefon. Nu apar în căutare, Insights, notificările generale sau în memoria lui Milo. Când va exista sincronizarea între dispozitive, vor fi criptate end-to-end.</StatusNote>
      {toggle('Milo poate folosi datele ciclului', 'Doar dacă vrei să-ți propună un program mai ușor când îi spui că ai simptome. Poți retrage oricând.', perm?.aiAccess.cycle === true, (v) => { run(() => store.commit({ actor: 'user', kind: 'permissions.cycle', description: v ? 'Acces Milo la ciclu: permis' : 'Acces Milo la ciclu: retras', ops: [{ type: 'patch', collection: 'permissions', id: perm!.id, changes: { aiAccess: { ...perm!.aiAccess, cycle: v } } }] }), v ? 'Permis.' : 'Retras — Milo nu mai vede aceste date.'); })}
      {toggle('Fereastra fertilă estimată', 'Implicit oprită. Doar o estimare, nu metodă contraceptivă.', s.fertilityPredictions, (v) => { run(() => saveSettings(store, { fertilityPredictions: v })); })}
      {toggle('Notificare înainte de menstruația estimată', 'Cu 2 zile înainte de începutul intervalului estimat.', s.notifyBeforePeriod, (v) => { run(() => saveSettings(store, { notifyBeforePeriod: v })); })}
      {toggle('Text discret pe ecranul blocat', 'Notificările spun doar „Un memento din Ora”.', s.discreetNotifications, (v) => { run(() => saveSettings(store, { discreetNotifications: v })); })}
      <Field label="Reminder pentru check-in (opțional)">
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
          <View style={{ flex: 1 }}><TimeField value={s.checkInTime ?? null} onChange={(checkInTime) => run(() => saveSettings(store, { checkInTime }))} label="Ora check-in-ului" /></View>
          {s.checkInTime ? <Button label="Oprește" variant="ghost" onPress={() => run(() => saveSettings(store, { checkInTime: null }), 'Oprit.')} /> : null}
        </View>
      </Field>
      <View style={kitStyles.actions}>
        <Button label="Exportă raport (pentru medic)" variant="ghost" onPress={() => { if (!downloadText(`raport-ciclu-${today}.md`, exportReport(store.all('cycleRecords'), store.all('symptomLogs'), today))) run(async () => { throw new Error('Exportul vine cu aplicația nativă.'); }); }} />
      </View>
      <View style={[styles.danger]}>
        <T v="body">Șterge toate datele ciclului</T>
        <T v="label" style={{ fontSize: 13 }}>Înregistrări, check-in-uri, setări și copiile din istoricul aplicației. Nu se poate anula.</T>
        <View style={kitStyles.actions}>
          {confirm === 0 ? <Button label="Șterge tot" variant="danger" onPress={() => setConfirm(1)} /> : null}
          {confirm === 1 ? <><Button label="Da, șterge definitiv" variant="danger" onPress={async () => { if (await run(() => deleteAllCycleData(store), 'Toate datele ciclului au fost șterse.')) setConfirm(0); }} /><Button label="Renunț" variant="ghost" onPress={() => setConfirm(0)} /></> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  range: { fontFamily: fonts.serifItalic, ...lining, fontSize: 25, lineHeight: 29, color: colors.ink, marginTop: 4 },
  current: { fontFamily: fonts.serifItalic, ...lining, fontSize: 22, lineHeight: 28, color: colors.ink },
  monthHead: { flexDirection: 'row', alignItems: 'center', marginTop: space.md, marginBottom: 4 },
  cell: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  logged: { position: 'absolute', bottom: 2, width: 5, height: 5, borderRadius: 3, backgroundColor: colors.lavender },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  danger: { borderWidth: hairline, borderColor: '#E7CFC9', borderRadius: radius.md, padding: space.md, marginTop: space.xl },
});
