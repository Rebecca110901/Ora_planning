/**
 * Movement · Challenges — „Small promises.” Progresul vine singur din ce ai făcut; zilele libere și pauzele nu te penalizează.
 * Cerculețele arată obiectivul (15 zile = 15 cerculețe); calendarul perioadei e separat, în detalii.
 */
import { ChevronDown, ChevronUp, Dumbbell } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { addEntry, byDay, CHALLENGE_TEMPLATES, challengeProgress, deleteChallenge, endChallenge, goalText, logsValues, METRIC_LABEL, METRICS, previewRules, removeEntry, reopenChallenge, restartChallenge, rules, saveChallenge, setPaused, ticksDays, toggleCheckIn, TYPE_RO, unitOf, validateChallenge, type ChallengeDraft, type ChallengeProgress, type DayMark } from '@/domain/movementChallenges';
import { addedDays } from '@/domain/movementProgram';
import { addDays } from '@/domain/time';
import type { ChallengeMetric, MovementChallenge, MovementType } from '@/domain/types';
import { CalendarPicker } from './CalendarPicker';
import { Button, T } from './components';
import { longDate, rangeLabel } from './format';
import { HabitPicture } from './habitArt';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles, ProgressBar } from './kit';
import { LinkBtn, MenuRow, mStyles, NumInput, shortDate, useAct, type Movement } from './movementKit';
import { colors, fonts, hairline, lining, radius, space } from './theme';
import { DAY_SHORT, SAGE } from './wellnessUi';

const MARK: Record<DayMark, { label: string; style: object }> = {
  done: { label: 'îndeplinită', style: { backgroundColor: SAGE, borderColor: SAGE } }, some: { label: 'începută', style: { backgroundColor: '#D5DDCF', borderColor: '#B9C6B1' } },
  rest: { label: 'zi liberă', style: { borderColor: 'transparent', backgroundColor: '#F1EBDF' } }, paused: { label: 'pauză', style: { borderColor: '#C9C2B4', borderStyle: 'dashed' } },
  none: { label: 'fără înregistrare', style: { borderColor: '#D3CBBD' } }, future: { label: 'urmează', style: { borderColor: colors.divider } },
};
const STATE: Record<ChallengeProgress['state'], string> = { upcoming: 'începe în curând', active: '', paused: 'pe pauză', complete: 'împlinită', finished: 'perioada s-a încheiat', ended: 'încheiată' };

/** Ilustrația după ce se numără, nu după nume. */
function artOf(c: Pick<ChallengeDraft, 'metric' | 'types' | 'templateId'>): string {
  const t = c.types ?? [];
  if (c.metric === 'walking_minutes' || (t.length && t.every((x) => x === 'walking'))) return 'walking';
  if (t.length && t.every((x) => ['stretching', 'mobility', 'yoga', 'pilates'].includes(x))) return 'stretching';
  return c.metric === 'streak' || c.templateId === '30-minutes-for-me' || c.metric === 'custom' || c.metric === 'check_ins' ? 'mindfulness' : 'exercise';
}
const Picture = ({ c, size }: { c: Pick<ChallengeDraft, 'metric' | 'types' | 'templateId'>; size: number }) => <HabitPicture art={artOf(c)} size={size} fallback={<View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><Dumbbell size={22} color={colors.muted} strokeWidth={1.4} /></View>} />;

export function ChallengesTab({ m }: { m: Movement }) {
  const [edit, setEdit] = useState<ChallengeDraft | MovementChallenge | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const all = m.challenges.map((c) => ({ c, p: challengeProgress(c, m.d.workouts, m.mset, m.today) })).sort((a, b) => b.c.startDate.localeCompare(a.c.startDate) || b.c.createdAt.localeCompare(a.c.createdAt));
  const live = all.filter((x) => ['active', 'paused', 'upcoming'].includes(x.p.state)), past = all.filter((x) => !live.includes(x));
  const cur = all.find((x) => x.c.id === open);
  const templates = CHALLENGE_TEMPLATES.filter((t) => !live.some((x) => x.c.templateId === t.id));
  return (
    <View>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 24, lineHeight: 30, color: colors.ink }}>Small promises.</T>
      {!live.length ? <T v="body" style={{ color: colors.muted, marginTop: space.xs }}>Nicio provocare activă. Pornește una doar dacă îți face plăcere.</T> : null}
      {live.map(({ c, p }) => <Card key={c.id} c={c} p={p} onPress={() => setOpen(c.id)} />)}
      <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Button label="Creează o provocare" variant={live.length ? 'ghost' : 'primary'} onPress={() => setEdit({ title: '', metric: 'active_days', target: 12, dailyMinutes: 20, cadence: null, perWeek: null, startDate: m.today, durationDays: 28, restWeekdays: [], types: null, manual: false })} /></View>
      {templates.length ? <><T style={mStyles.h}>Idei de început</T><View style={s.ideas}>{templates.map((t) => (
        <Pressable key={t.id} onPress={() => setEdit({ ...t.draft, templateId: t.id, startDate: m.today })} accessibilityRole="button" accessibilityHint="O poți configura înainte să pornească" style={s.idea}>
          <Picture c={{ ...t.draft, templateId: t.id }} size={50} />
          <T style={{ fontFamily: fonts.serif, fontSize: 18, lineHeight: 21, color: colors.ink, marginTop: 6, ...lining }}>{t.title}</T>
          <T v="label" style={{ fontSize: 12.5, lineHeight: 16, marginTop: 3, ...lining }}>{t.note}</T>
        </Pressable>
      ))}</View></> : null}
      {past.length ? <><T style={mStyles.h}>Promisiuni încheiate</T>{past.map(({ c, p }) => (
        <Pressable key={c.id} onPress={() => setOpen(c.id)} accessibilityRole="button" style={[kitStyles.row, { paddingVertical: space.sm, minHeight: 56 }]}>
          <Picture c={c} size={38} />
          <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, fontSize: 19, lineHeight: 23, color: colors.ink, ...lining }}>{c.title}</T><T v="label" style={{ fontSize: 13, ...lining }}>{[STATE[p.state], p.completedOn ? `pe ${shortDate(p.completedOn)}` : ''].filter(Boolean).join(' ')}</T></View>
          <T v="label" style={lining}>{p.value}/{p.target}</T>
        </Pressable>
      ))}</> : null}
      {cur ? <Detail m={m} c={cur.c} p={cur.p} onClose={() => setOpen(null)} onEdit={() => { setOpen(null); setEdit(cur.c); }} /> : null}
      {edit ? <ChallengeForm key={'id' in edit ? edit.id : 'new'} m={m} initial={edit} onClose={() => setEdit(null)} /> : null}
    </View>
  );
}

function Card({ c, p, onPress }: { c: MovementChallenge; p: ChallengeProgress; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={s.card}>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <T style={{ fontFamily: fonts.serif, fontSize: 23, lineHeight: 27, color: colors.ink, ...lining }}>{c.title}</T>
          <T v="label" style={{ color: colors.ink, lineHeight: 19, marginTop: 2, ...lining }}>{goalText(c)}</T>
          <T v="label" style={{ fontSize: 13, ...lining }}>{[rangeLabel(c.startDate, p.end), STATE[p.state]].filter(Boolean).join(' · ')}</T>
        </View>
        <Picture c={c} size={58} />
      </View>
      <Goal c={c} p={p} />
    </Pressable>
  );
}

const STEPS_MAX = 31;
/** Progresul obiectivului: număr, bară și câte un cerculeț pentru fiecare pas al țintei. */
function Goal({ c, p }: { c: MovementChallenge; p: ChallengeProgress }) {
  const exact = p.target <= STEPS_MAX;
  const n = exact ? p.target : 10, full = exact ? Math.min(n, p.value) : Math.floor(p.fraction * 10);
  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <T v="label" style={{ color: colors.ink, ...lining }}>{p.value}/{p.target} {p.unit}{byDay(c.metric) && c.metric !== 'streak' ? ' îndeplinite' : c.metric === 'streak' ? ' la rând' : ''}</T>
        {p.today && p.state === 'active' ? <T v="label" style={{ fontSize: 13, ...lining }}>{p.today}</T> : null}
      </View>
      <View style={{ marginTop: 6 }}><ProgressBar value={p.fraction} color={SAGE} height={3} label={c.title} /></View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: space.sm }} accessible accessibilityLabel={`${full} din ${n} pași`}>
        {Array.from({ length: n }, (_, i) => <View key={i} style={[s.dot, i < full ? MARK.done.style : MARK.none.style]} />)}
      </View>
      {exact ? null : <T v="label" style={{ fontSize: 12, marginTop: 3, ...lining }}>Un cerculeț = {Math.round(p.target / 10)} {unitOf(c, Math.round(p.target / 10))}</T>}
      <T v="label" style={{ fontSize: 13, marginTop: 5, ...lining }}>{p.need}{p.best && p.best > p.value ? ` Cea mai lungă serie: ${p.best}.` : ''}</T>
    </View>
  );
}

function Detail({ m, c, p, onClose, onEdit }: { m: Movement; c: MovementChallenge; p: ChallengeProgress; onClose: () => void; onEdit: () => void }) {
  const store = useStore();
  const act = useAct();
  const [del, setDel] = useState(false);
  const [cal, setCal] = useState(false);
  const [val, setVal] = useState<number | null>(1);
  const ticks = ticksDays(c), values = logsValues(c), ended = c.status === 'ended';
  const today = c.checkIns.includes(m.today);
  const openNow = !ended && m.today >= c.startDate && m.today <= p.end && p.state !== 'paused';
  const showCal = cal || ticks;
  const run = (fn: () => Promise<unknown>, msg: string) => { onClose(); void act(fn, msg); };
  const marks = (['done', 'some', 'paused', 'rest'] as DayMark[]).filter((k) => p.days.some((d) => d.mark === k));
  return (
    <BottomSheet title={c.title} onClose={onClose} footer={ticks && openNow ? <Button label={today ? 'Scoate bifa de azi' : 'Bifează azi'} variant={today ? 'ghost' : 'primary'} onPress={() => void act(() => toggleCheckIn(store, c, m.today))} /> : undefined}>
      <T v="body" style={lining}>{goalText(c)}</T>
      <T v="label" style={lining}>{[rangeLabel(c.startDate, p.end), STATE[p.state], p.completedOn ? `pe ${shortDate(p.completedOn)}` : ''].filter(Boolean).join(' · ')}</T>
      <Goal c={c} p={p} />

      {values && openNow ? (
        <View style={{ marginTop: space.lg }}>
          <T v="label" style={{ color: colors.ink }}>Notează pentru azi</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}><NumInput width={76} value={val} onChange={setVal} label="Cât adaugi" unit={unitOf(c, val ?? 2)} /><Button label="Adaugă" variant="ghost" onPress={() => void act(() => addEntry(store, c, m.today, val ?? 0))} /></View>
        </View>
      ) : null}
      {values && c.entries?.length ? <View style={{ marginTop: space.md }}>{[...c.entries].reverse().slice(0, 20).map((e) => <View key={e.id} style={[kitStyles.row, { minHeight: 44, paddingVertical: 0 }]}><T v="label" style={{ flex: 1, color: colors.ink, ...lining }}>{shortDate(e.date)} · {e.value} {unitOf(c, e.value)}</T><LinkBtn label="Șterge" onPress={() => void act(() => removeEntry(store, c, e.id))} /></View>)}</View> : null}

      <Pressable onPress={() => setCal((x) => !x)} disabled={ticks} accessibilityRole="button" accessibilityState={{ expanded: showCal }} style={s.calHead}>
        <View style={{ flex: 1 }}><T v="body">Calendarul perioadei</T><T v="label" style={{ fontSize: 12.5, ...lining }}>{ticks ? 'Atinge o zi ca să o bifezi sau să o debifezi.' : `Toate cele ${p.days.length} de zile, nu doar ținta`}</T></View>
        {ticks ? null : showCal ? <ChevronUp size={18} color={colors.muted} strokeWidth={1.5} /> : <ChevronDown size={18} color={colors.muted} strokeWidth={1.5} />}
      </Pressable>
      {showCal ? (
        <View style={{ marginTop: space.sm }}>
          {Array.from({ length: Math.ceil(p.days.length / 7) }, (_, w) => (
            <View key={w} style={{ flexDirection: 'row' }}>
              {Array.from({ length: 7 }, (_, i) => p.days[w * 7 + i]).map((d, i) => d ? (
                <Pressable key={d.date} disabled={!ticks || d.date > m.today || ended} onPress={() => void act(() => toggleCheckIn(store, c, d.date))} accessibilityLabel={`${shortDate(d.date)}: ${MARK[d.mark].label}${d.minutes ? `, ${d.minutes} minute` : ''}`} accessibilityRole={ticks ? 'checkbox' : 'text'} style={{ flex: 1, alignItems: 'center', paddingVertical: 4 }}>
                  <View style={[s.cal, MARK[d.mark].style]}><T v="label" style={{ fontSize: 12, lineHeight: 15, color: d.mark === 'done' ? colors.onPrimary : d.mark === 'future' ? colors.muted : colors.ink, ...lining }}>{Number(d.date.slice(8))}</T></View>
                </Pressable>
              ) : <View key={i} style={{ flex: 1 }} />)}
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.sm }}>{marks.map((k) => <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><View style={[s.dot, MARK[k].style]} /><T v="label" style={{ fontSize: 12 }}>{MARK[k].label}</T></View>)}</View>
        </View>
      ) : null}

      <T v="meta" style={{ marginTop: space.lg }}>Regulile</T>
      {rules(c).map((x) => <T key={x} v="label" style={{ marginTop: 4, lineHeight: 19 }}>{x}</T>)}

      <View style={{ marginTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider }}>
        {!ended ? <MenuRow label="Editează" onPress={onEdit} /> : null}
        {!ended && (p.state === 'active' || p.state === 'paused') ? <MenuRow label={p.state === 'paused' ? 'Reia' : 'Pune pe pauză'} hint={p.state === 'paused' ? undefined : 'Perioada se prelungește cu zilele de pauză'} onPress={() => run(() => setPaused(store, c, p.state !== 'paused', m.today), p.state === 'paused' ? `${c.title}: din nou activă.` : `${c.title}: pe pauză.`)} /> : null}
        <MenuRow label="Reîncepe de azi" hint="Aceleași reguli, de la zero. Cea de acum rămâne la încheiate." onPress={() => run(() => restartChallenge(store, c, m.today), `${c.title}: un nou început.`)} />
        {ended ? <MenuRow label="Redeschide" onPress={() => run(() => reopenChallenge(store, c), `${c.title}: redeschisă.`)} /> : ['active', 'paused', 'upcoming'].includes(p.state) ? <MenuRow label="Încheie acum" onPress={() => run(() => endChallenge(store, c, m.today), `${c.title}: încheiată.`)} /> : null}
        <MenuRow danger label="Șterge" onPress={() => setDel(true)} />
      </View>
      {del ? (
        <BottomSheet title="Ștergi provocarea?" onClose={() => setDel(false)} footer={<View style={{ gap: space.sm }}><Button label="Șterge" variant="danger" onPress={() => run(() => deleteChallenge(store, c), `${c.title}: ștearsă.`)} /><Button label="Păstrează" variant="ghost" onPress={() => setDel(false)} /></View>}>
          <T v="label" style={{ lineHeight: 20 }}>Activitățile și antrenamentele care au contribuit la ea rămân în istoric.{values && c.entries?.length ? ' Valorile notate doar aici se șterg odată cu ea.' : ticks && c.checkIns.length ? ' Bifele puse aici se șterg odată cu ea.' : ''}</T>
        </BottomSheet>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Crearea și editarea ---------- */

const TYPES: MovementType[] = ['strength', 'walking', 'running', 'cycling', 'cardio', 'stretching', 'mobility', 'pilates', 'yoga', 'other'];
const HINT: Partial<Record<ChallengeMetric, string>> = { active_days: 'Zile diferite în care ajungi la minutele alese.', workouts: 'Sesiuni duse până la capăt.', total_minutes: 'Toate minutele, adunate.', streak: 'Zile una după alta.', machines_learned: 'Din Gym Confidence.', custom: 'Orice vrei să numeri; notezi tu.' };

function ChallengeForm({ m, initial, onClose }: { m: Movement; initial: ChallengeDraft | MovementChallenge; onClose: () => void }) {
  const store = useStore();
  const act = useAct();
  const old = 'id' in initial ? initial : null;
  const [f, setF] = useState<ChallengeDraft>({ title: initial.title, metric: initial.metric, target: initial.target, dailyMinutes: initial.dailyMinutes, cadence: initial.cadence, perWeek: initial.perWeek, startDate: initial.startDate, durationDays: initial.durationDays, restWeekdays: initial.restWeekdays, templateId: initial.templateId ?? null, types: initial.types ?? null, manual: initial.manual ?? false, unitLabel: initial.unitLabel ?? null });
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState<null | 'start' | 'end'>(null);
  const up = (ch: Partial<ChallengeDraft>) => { setErr(null); setF((x) => ({ ...x, ...ch })); };
  const days = byDay(f.metric), legacy = !METRICS.includes(f.metric);
  const end = addDays(f.startDate, Math.max(1, f.durationDays) - 1);
  const canManual = ['active_days', 'workouts', 'total_minutes', 'streak'].includes(f.metric);
  const canTypes = canManual && !f.manual;
  const ready = f.target > 0 && (!days || f.manual || !!f.dailyMinutes);
  const before = old ? challengeProgress(old, m.d.workouts, m.mset, m.today) : null;
  const after = old && ready && f.durationDays > 0 ? previewRules(old, f, m.d.workouts, m.mset, m.today) : null;
  const toggleType = (t: MovementType) => { const cur = f.types ?? []; const next = cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]; up({ types: next.length ? next : null }); };
  const save = async () => {
    const e = validateChallenge(f);
    if (e) return setErr(e);
    if (await act(() => saveChallenge(store, f, old?.id), old ? 'Provocarea e actualizată.' : f.startDate > m.today ? `${f.title.trim()} începe pe ${shortDate(f.startDate)}.` : `${f.title.trim()} a pornit.`)) onClose();
  };
  return (
    <BottomSheet title={old ? 'Editează provocarea' : 'O promisiune mică'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }} accessibilityLiveRegion="polite">{err}</T> : null}<Button label={old ? 'Salvează' : f.startDate > m.today ? 'Programează provocarea' : 'Pornește provocarea'} onPress={save} /></View>}>
      <Field label="Denumire"><Input value={f.title} onChangeText={(v) => up({ title: v })} placeholder="ex. Mai multe plimbări" accessibilityLabel="Denumirea provocării" /></Field>
      <Field label="Ce se numără" hint={HINT[f.metric]}><Chips>{[...(legacy ? [f.metric] : []), ...METRICS].map((x) => <Chip key={x} small label={METRIC_LABEL[x]} selected={f.metric === x} onPress={() => up({ metric: x, dailyMinutes: byDay(x) ? (f.dailyMinutes ?? 20) : null, cadence: x === 'check_ins' ? 'daily' : null, perWeek: null, manual: x === 'custom' })} />)}</Chips></Field>
      {f.metric === 'check_ins' ? <Field label="Ritm"><Chips><Chip small label="Zilnic" selected={f.cadence !== 'weekly'} onPress={() => up({ cadence: 'daily', perWeek: null })} /><Chip small label="Pe săptămână" selected={f.cadence === 'weekly'} onPress={() => up({ cadence: 'weekly', perWeek: f.perWeek ?? 2 })} /></Chips></Field> : null}
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        <Field label="Obiectivul"><NumInput width={80} value={f.target || null} onChange={(v) => up({ target: v ?? 0 })} label="Obiectivul" unit={f.metric === 'custom' ? 'în total' : `${unitOf(f, f.target)}${f.metric === 'streak' ? ' la rând' : ''}`} /></Field>
        {days && !f.manual ? <Field label="Minim pe zi"><NumInput width={80} value={f.dailyMinutes} onChange={(v) => up({ dailyMinutes: v })} label="Minute pe zi" unit="minute" /></Field> : null}
        {f.cadence === 'weekly' ? <Field label="Pe săptămână"><NumInput value={f.perWeek} onChange={(v) => up({ perWeek: v })} label="Bife pe săptămână" unit="bife" /></Field> : null}
        {f.metric === 'custom' ? <View style={{ flex: 1, minWidth: 130 }}><Field label="Ce numeri"><Input value={f.unitLabel ?? ''} onChangeText={(v) => up({ unitLabel: v })} placeholder="ex. lungimi de bazin" accessibilityLabel="Unitatea" /></Field></View> : null}
      </View>
      <Field label="Perioada">
        <Chips>
          <Chip small label={`Începe ${f.startDate === m.today ? 'azi' : shortDate(f.startDate)}`} selected={pick === 'start'} onPress={() => setPick(pick === 'start' ? null : 'start')} />
          <Chip small label={`Se încheie ${shortDate(end)}`} selected={pick === 'end'} onPress={() => setPick(pick === 'end' ? null : 'end')} />
        </Chips>
        {pick === 'start' ? <CalendarPicker value={f.startDate} onChange={(x) => { up({ startDate: x, durationDays: Math.max(1, x > end ? f.durationDays : addedDays(x, end) + 1) }); setPick(null); }} /> : null}
        {pick === 'end' ? <CalendarPicker value={end} min={f.startDate} onChange={(x) => { up({ durationDays: addedDays(f.startDate, x) + 1 }); setPick(null); }} /> : null}
        <View style={{ marginTop: space.sm }}><Chips>{[14, 28, 30, 42].map((n) => <Chip key={n} small label={`${n} zile`} selected={f.durationDays === n} onPress={() => up({ durationDays: n })} />)}</Chips></View>
      </Field>
      {canManual ? <Field label="Cum se înregistrează"><Chips><Chip small label="Automat, din Movement" selected={!f.manual} onPress={() => up({ manual: false })} /><Chip small label="Manual" selected={!!f.manual} onPress={() => up({ manual: true })} /></Chips></Field> : null}
      {canTypes ? <Field label="Activitățile care contează"><Chips><Chip small label="Orice mișcare" selected={!f.types?.length} onPress={() => up({ types: null })} />{TYPES.map((t) => <Chip key={t} small label={TYPE_RO[t]} selected={!!f.types?.includes(t)} onPress={() => toggleType(t)} />)}</Chips></Field> : null}
      {days || f.metric === 'check_ins' ? <Field label="Zile libere (opțional)"><Chips>{[1, 2, 3, 4, 5, 6, 0].map((d) => <Chip key={d} small label={DAY_SHORT[d]} selected={f.restWeekdays.includes(d)} onPress={() => up({ restWeekdays: f.restWeekdays.includes(d) ? f.restWeekdays.filter((x) => x !== d) : [...f.restWeekdays, d] })} />)}</Chips></Field> : null}

      {ready ? (
        <View style={s.summary}>
          <T v="meta">Pe scurt</T>
          <T style={{ fontFamily: fonts.serif, fontSize: 20, lineHeight: 25, color: colors.ink, marginTop: 4, ...lining }}>{goalText(f)}</T>
          <T v="label" style={{ marginTop: 2, ...lining }}>{f.durationDays > 0 ? `${longDate(f.startDate)} – ${longDate(end)}` : 'Data de final e înaintea celei de început.'}</T>
          {rules(f).map((x) => <T key={x} v="label" style={{ fontSize: 13, marginTop: 5, lineHeight: 18 }}>{x}</T>)}
          {before && after ? <T v="label" style={{ color: colors.ink, marginTop: space.sm, lineHeight: 19, ...lining }}>{before.value === after.value && before.target === after.target && before.unit === after.unit ? `Progresul rămâne ${after.value}/${after.target} ${after.unit}.` : `Progresul se recalculează după regulile noi: din ${before.value}/${before.target} ${before.unit} devine ${after.value}/${after.target} ${after.unit}.`} Activitățile tale nu se schimbă.</T> : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}
const s = StyleSheet.create({
  dot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.2 },
  cal: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.2, alignItems: 'center', justifyContent: 'center' },
  card: { marginTop: space.md, padding: space.lg, borderRadius: radius.md, borderWidth: hairline, borderColor: colors.divider, backgroundColor: colors.surfaceRaised },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  idea: { flexBasis: '46%', flexGrow: 1, maxWidth: '50%', padding: space.md, borderRadius: radius.md, borderWidth: hairline, borderColor: colors.divider },
  calHead: { flexDirection: 'row', alignItems: 'center', marginTop: space.lg, minHeight: 52, borderTopWidth: hairline, borderTopColor: colors.divider },
  summary: { marginTop: space.xl, padding: space.lg, borderRadius: radius.md, backgroundColor: '#F1F1E8' },
});
