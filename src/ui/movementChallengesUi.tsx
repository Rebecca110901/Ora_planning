/** Movement · Challenges — „Small promises.” Progresul vine singur din ce ai făcut; zilele libere și pauzele nu te penalizează. */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { CHALLENGE_TEMPLATES, challengeProgress, deleteChallenge, endChallenge, METRIC_LABEL, reopenChallenge, saveChallenge, setPaused, toggleCheckIn, type ChallengeDraft, type ChallengeProgress, type DayMark } from '@/domain/movementChallenges';
import type { ChallengeMetric, LocalDate, MovementChallenge } from '@/domain/types';
import { Button, StatusNote, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar } from './kit';
import { LinkBtn, mStyles, NumInput, shortDate, type Movement } from './movementKit';
import { colors, fonts, lining, space } from './theme';
import { DAY_SHORT, SAGE } from './wellnessUi';

const MARK: Record<DayMark, { label: string; style: object }> = {
  done: { label: 'făcut', style: { backgroundColor: SAGE, borderColor: SAGE } }, some: { label: 'parțial', style: { backgroundColor: '#D5DDCF', borderColor: '#B9C6B1' } },
  rest: { label: 'zi liberă', style: { borderColor: 'transparent', backgroundColor: '#F1EBDF' } }, paused: { label: 'pauză', style: { borderColor: '#C9C2B4', borderStyle: 'dashed' } },
  none: { label: 'fără înregistrare', style: { borderColor: '#D3CBBD' } }, future: { label: 'urmează', style: { borderColor: colors.divider } },
};
const STATE: Record<ChallengeProgress['state'], string> = { upcoming: 'începe în curând', active: '', paused: 'pe pauză', complete: 'împlinită', finished: 'perioada s-a încheiat', ended: 'încheiată' };

export function ChallengesTab({ m }: { m: Movement }) {
  const [edit, setEdit] = useState<ChallengeDraft | MovementChallenge | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const all = m.challenges.map((c) => ({ c, p: challengeProgress(c, m.d.workouts, m.mset, m.today) })).sort((a, b) => b.c.startDate.localeCompare(a.c.startDate));
  const live = all.filter((x) => ['active', 'paused', 'upcoming'].includes(x.p.state)), past = all.filter((x) => !live.includes(x));
  const cur = all.find((x) => x.c.id === open);
  const templates = CHALLENGE_TEMPLATES.filter((t) => !live.some((x) => x.c.templateId === t.id));
  return (
    <View>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 24, lineHeight: 30, color: colors.ink }}>Small promises.</T>
      {!live.length ? <T v="body" style={{ color: colors.muted, marginTop: space.xs }}>Nicio provocare activă. Pornește una doar dacă îți face plăcere.</T> : null}
      {live.map(({ c, p }) => <Row key={c.id} c={c} p={p} onPress={() => setOpen(c.id)} calendar />)}
      <View style={{ alignSelf: 'flex-start', marginTop: space.xl }}><Button label="Creează o provocare" variant={live.length ? 'ghost' : 'primary'} onPress={() => setEdit({ title: '', metric: 'strength_sessions', target: 8, dailyMinutes: null, cadence: null, perWeek: null, startDate: m.today, durationDays: 28, restWeekdays: [] })} /></View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      {templates.length ? <><T style={mStyles.h}>Idei de început</T>{templates.map((t) => (
        <Pressable key={t.id} onPress={() => setEdit({ ...t.draft, templateId: t.id, startDate: m.today })} accessibilityRole="button" style={kitStyles.row}>
          <View style={{ flex: 1 }}><T v="itemTitle">{t.title}</T><T v="label">{t.note}</T></View><T v="label">Configurează</T>
        </Pressable>
      ))}</> : null}
      {past.length ? <><T style={mStyles.h}>Încheiate</T>{past.map(({ c, p }) => <Row key={c.id} c={c} p={p} onPress={() => setOpen(c.id)} />)}</> : null}
      {cur ? <Detail m={m} c={cur.c} p={cur.p} onClose={() => setOpen(null)} onEdit={() => { setOpen(null); setEdit(cur.c); }} /> : null}
      {edit ? <ChallengeForm key={'id' in edit ? edit.id : 'new'} initial={edit} today={m.today} onClose={() => setEdit(null)} onDone={setMsg} /> : null}
    </View>
  );
}

function Row({ c, p, onPress, calendar }: { c: MovementChallenge; p: ChallengeProgress; onPress: () => void; calendar?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ paddingVertical: space.lg, ...mStyles.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}><T style={{ flex: 1, fontFamily: fonts.serif, fontSize: 22, lineHeight: 27, color: colors.ink, ...lining }}>{c.title}</T><T v="body" style={lining}>{p.value} din {p.target}</T></View>
      <T v="label" style={{ fontSize: 13, ...lining }}>{[p.unit, STATE[p.state], `până pe ${shortDate(p.end)}`, p.today].filter(Boolean).join(' · ')}</T>
      <View style={{ marginTop: space.sm }}><ProgressBar value={p.fraction} color={SAGE} height={3} label={c.title} /></View>
      {calendar ? <Circles p={p} /> : null}
    </Pressable>
  );
}

function Circles({ p }: { p: ChallengeProgress }) {
  const n = p.days.filter((d) => d.mark === 'done').length;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: space.md }} accessible accessibilityLabel={`${n} zile marcate din ${p.days.length}`}>
      {p.days.slice(0, 92).map((d) => <View key={d.date} style={[s.dot, MARK[d.mark].style]} />)}
    </View>
  );
}

function Detail({ m, c, p, onClose, onEdit }: { m: Movement; c: MovementChallenge; p: ChallengeProgress; onClose: () => void; onEdit: () => void }) {
  const store = useStore();
  const [del, setDel] = useState(false);
  const checks = c.metric === 'check_ins';
  const today = c.checkIns.includes(m.today);
  return (
    <BottomSheet title={c.title} onClose={onClose} footer={checks && p.state === 'active' ? <Button label={today ? 'Scoate bifa de azi' : 'Bifează azi'} variant={today ? 'ghost' : 'primary'} onPress={() => toggleCheckIn(store, c, m.today)} /> : undefined}>
      <T v="body" style={lining}>{p.value} din {p.target} {p.unit}{STATE[p.state] ? `, ${STATE[p.state]}` : ''}</T>
      <T v="label" style={lining}>{longDate(c.startDate)} – {longDate(p.end)}</T>
      <T v="label" style={{ marginTop: space.sm, lineHeight: 20 }}>{explain(c)}</T>
      <View style={{ marginTop: space.lg }}>
        {Array.from({ length: Math.ceil(p.days.length / 7) }, (_, w) => (
          <View key={w} style={{ flexDirection: 'row' }}>
            {Array.from({ length: 7 }, (_, i) => p.days[w * 7 + i]).map((d, i) => d ? (
              <Pressable key={d.date} disabled={!checks || d.date > m.today || c.status === 'ended'} onPress={() => toggleCheckIn(store, c, d.date)} accessibilityLabel={`${shortDate(d.date)}: ${MARK[d.mark].label}${d.minutes ? `, ${d.minutes} minute` : ''}`} accessibilityRole={checks ? 'checkbox' : 'text'} style={{ flex: 1, alignItems: 'center', paddingVertical: 4 }}>
                <View style={[s.cal, MARK[d.mark].style]}><T v="label" style={{ fontSize: 12, lineHeight: 15, color: d.mark === 'done' ? colors.onPrimary : d.mark === 'future' ? colors.muted : colors.ink, ...lining }}>{Number(d.date.slice(8))}</T></View>
              </Pressable>
            ) : <View key={i} style={{ flex: 1 }} />)}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl, marginTop: space.md }}>
        {c.status === 'active' ? <LinkBtn strong label="Modifică" onPress={onEdit} /> : null}
        {p.state === 'active' || p.state === 'paused' ? <LinkBtn strong label={p.state === 'paused' ? 'Reia' : 'Pune pe pauză'} onPress={() => setPaused(store, c, p.state !== 'paused', m.today)} /> : null}
        {c.status === 'active' ? <LinkBtn label="Încheie" onPress={async () => { await endChallenge(store, c, m.today); onClose(); }} /> : <LinkBtn strong label="Redeschide" onPress={() => reopenChallenge(store, c)} />}
        <LinkBtn danger label={del ? 'Sigur? Șterge' : 'Șterge'} onPress={async () => { if (!del) return setDel(true); await deleteChallenge(store, c); onClose(); }} />
      </View>
    </BottomSheet>
  );
}

function explain(c: MovementChallenge) {
  if (c.metric === 'walking_minutes' || c.metric === 'cardio_minutes') return `O zi contează de la ${c.dailyMinutes} minute. Se adună minutele bifate în antrenamente și activitățile notate, fiecare o singură dată. Minutele ratate nu se recuperează.`;
  if (c.metric === 'strength_sessions') return 'Se numără antrenamentele de forță salvate ca fiind complete.';
  if (c.metric === 'machines_learned') return 'Se numără aparatele trecute la „Îl folosesc cu încredere” în această perioadă.';
  return c.cadence === 'weekly' ? `O săptămână contează de la ${c.perWeek} bifări. Atinge o zi ca să o bifezi.` : 'Atinge o zi ca să o bifezi.';
}

const METRICS = Object.keys(METRIC_LABEL) as ChallengeMetric[];
function ChallengeForm({ initial, today, onClose, onDone }: { initial: ChallengeDraft | MovementChallenge; today: LocalDate; onClose: () => void; onDone: (x: string) => void }) {
  const store = useStore();
  const id = 'id' in initial ? initial.id : undefined;
  const [f, setF] = useState<ChallengeDraft>({ title: initial.title, metric: initial.metric, target: initial.target, dailyMinutes: initial.dailyMinutes, cadence: initial.cadence, perWeek: initial.perWeek, startDate: initial.startDate, durationDays: initial.durationDays, restWeekdays: initial.restWeekdays, templateId: initial.templateId ?? null });
  const [err, setErr] = useState<string | null>(null);
  const up = (ch: Partial<ChallengeDraft>) => { setErr(null); setF((x) => ({ ...x, ...ch })); };
  const mins = f.metric === 'walking_minutes' || f.metric === 'cardio_minutes';
  const unit = mins ? 'zile' : f.metric === 'strength_sessions' ? 'antrenamente' : f.metric === 'machines_learned' ? 'aparate' : f.cadence === 'weekly' ? 'săptămâni' : 'zile';
  return (
    <BottomSheet title={id ? 'Modifică provocarea' : 'O promisiune mică'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label={id ? 'Salvează' : 'Pornește provocarea'} onPress={async () => { try { await saveChallenge(store, f, id); onDone(id ? 'Provocarea e actualizată.' : `${f.title.trim()} a pornit.`); onClose(); } catch (e) { setErr((e as Error).message); } }} /></View>}>
      <Field label="Denumire"><Input value={f.title} onChangeText={(v) => up({ title: v })} placeholder="ex. Mai multe plimbări" /></Field>
      <Field label="Ce se numără"><Chips>{METRICS.map((x) => <Chip key={x} small label={METRIC_LABEL[x]} selected={f.metric === x} onPress={() => up({ metric: x, dailyMinutes: x === 'walking_minutes' || x === 'cardio_minutes' ? (f.dailyMinutes ?? 20) : null, cadence: x === 'check_ins' ? 'daily' : null })} />)}</Chips></Field>
      {f.metric === 'check_ins' ? <Field label="Ritm"><Chips><Chip small label="Zilnic" selected={f.cadence !== 'weekly'} onPress={() => up({ cadence: 'daily', perWeek: null })} /><Chip small label="Pe săptămână" selected={f.cadence === 'weekly'} onPress={() => up({ cadence: 'weekly', perWeek: f.perWeek ?? 2 })} /></Chips></Field> : null}
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        {mins ? <Field label="Pe zi"><NumInput value={f.dailyMinutes} onChange={(v) => up({ dailyMinutes: v })} label="Minute pe zi" unit="minute" /></Field> : null}
        {f.cadence === 'weekly' ? <Field label="Pe săptămână"><NumInput value={f.perWeek} onChange={(v) => up({ perWeek: v })} label="Bifări pe săptămână" unit="bifări" /></Field> : null}
        <Field label="Ținta"><NumInput value={f.target} onChange={(v) => up({ target: v ?? 0 })} label="Ținta" unit={unit} /></Field>
        <Field label="Durata"><NumInput value={f.durationDays} onChange={(v) => up({ durationDays: v ?? 0 })} label="Durata în zile" unit="zile" /></Field>
      </View>
      <Field label="Începe"><DateField label="Începe" value={f.startDate} onChange={(v) => up({ startDate: v ?? today })} defaultDate={today} emptyLabel="Azi" /></Field>
      <Field label="Zile libere"><Chips>{[1, 2, 3, 4, 5, 6, 0].map((d) => <Chip key={d} small label={DAY_SHORT[d]} selected={f.restWeekdays.includes(d)} onPress={() => up({ restWeekdays: f.restWeekdays.includes(d) ? f.restWeekdays.filter((x) => x !== d) : [...f.restWeekdays, d] })} />)}</Chips></Field>
      {mins ? <T v="label" style={{ marginTop: space.md, lineHeight: 20 }}>Tu alegi câte zile sunt de ajuns; nu trebuie să fie toate.</T> : null}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.2 },
  cal: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.2, alignItems: 'center', justifyContent: 'center' },
});
