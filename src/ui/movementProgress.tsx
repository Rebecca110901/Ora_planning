/**
 * Movement · Progress — doar ce ai făcut: rezumat, consecvență, calendar, evoluție pe exercițiu și aparat,
 * Gym Confidence, repere personale. Fără grafice când nu există date.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useStore } from '@/data/StoreProvider';
import { countsBy, deleteWorkout, exerciseKey, TYPE_LABEL } from '@/domain/movement';
import { CONFIDENCE_LABEL, confidenceOf, LOAD_LABEL } from '@/domain/movementLibrary';
import { deleteBodyEntry, exerciseSeries, matchesFilter, MEASURES, periodStats, saveBodyEntry, type HistoryFilter, type Series } from '@/domain/movementStats';
import { addDays, daysInMonth, weekday } from '@/domain/time';
import type { Attachment, BodyEntry, Confidence, LocalDate, Workout } from '@/domain/types';
import { pickImage } from './attachments';
import { Button, T } from './components';
import { longDate, monthName, startOfWeek } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from './kit';
import { Art, LinkBtn, mStyles, NumInput, num, setText, shortDate, type Movement } from './movementKit';
import { MiniBars } from './readingUi';
import { colors, fonts, lining, radius, space } from './theme';
import { SAGE } from './wellnessUi';

export function ProgressTab({ m }: { m: Movement }) {
  const { d, today } = m;
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [ym, setYm] = useState(today.slice(0, 7));
  const [limit, setLimit] = useState(8);
  const [open, setOpen] = useState<Workout | null>(null);
  const [ex, setEx] = useState<string | null>(null);
  const [conf, setConf] = useState(false);
  const all = d.workouts.filter((w) => w.status === 'done').sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const done = all.filter((w) => matchesFilter(w, filter));
  const [from, to] = period === 'week' ? [startOfWeek(today, m.weekStartsOn), addDays(startOfWeek(today, m.weekStartsOn), 6)] : [`${today.slice(0, 7)}-01`, `${today.slice(0, 7)}-${daysInMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7)))}`];
  const st = periodStats(d, from, to, today);
  const series = exerciseSeries(d).filter((x) => x.points.some((p) => p.weight != null || p.reps != null || p.seconds != null || p.minutes != null));
  const names = [...new Map(series.map((x) => [exerciseKey(x.name), x.name])).entries()];
  const counts = countsBy(d, period, m.weekStartsOn);
  const buckets = period === 'week' ? Array.from({ length: 8 }, (_, i) => addDays(startOfWeek(today, m.weekStartsOn), -7 * (7 - i))) : Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 6 + i, 1)).toISOString().slice(0, 7));
  const confident = m.list.filter((e) => confidenceOf(m.mset, e) === 'confident').length;
  return (
    <View>
      {!all.length ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 24, lineHeight: 31, color: colors.ink, marginBottom: space.md }}>Primul tău antrenament va apărea aici.</T> : (
        <>
          <Chips><Chip small label="Săptămâna asta" selected={period === 'week'} onPress={() => setPeriod('week')} /><Chip small label="Luna asta" selected={period === 'month'} onPress={() => setPeriod('month')} /></Chips>
          <View style={{ flexDirection: 'row', marginTop: space.lg }}>
            <Big v={String(st.workouts + st.activities)} l={st.activities && st.workouts ? 'sesiuni și activități' : st.activities ? (st.activities === 1 ? 'activitate' : 'activități') : st.workouts === 1 ? 'antrenament' : 'antrenamente'} />
            <Big v={String(st.minutes)} l="minute active" />
            <Big v={String(st.sets)} l="serii" />
          </View>
          {st.required.planned ? <T v="body" style={{ marginTop: space.md, ...lining }}>{st.required.done} din {st.required.planned} sesiuni principale{st.optionalDone ? `, plus ${st.optionalDone} ${st.optionalDone === 1 ? 'opțională' : 'opționale'}` : ''}</T> : null}
          {buckets.filter((k) => counts.get(k)).length > 1 ? <View style={{ marginTop: space.lg }}><T v="label" style={{ fontSize: 13, marginBottom: space.sm }}>{period === 'week' ? 'Sesiuni pe săptămână' : 'Sesiuni pe lună'}</T><MiniBars color={SAGE} data={buckets.map((k) => ({ label: period === 'week' ? `${Number(k.slice(8))}.${Number(k.slice(5, 7))}` : monthName(Number(k.slice(5, 7))).slice(0, 3), value: counts.get(k)?.count ?? 0 }))} /></View> : null}

          <T style={mStyles.h}>Istoric</T>
          <View style={{ marginTop: space.sm }}><Chips>{([['all', 'Toate'], ['strength', 'Forță'], ['cardio', 'Mers și cardio'], ['other', 'Altele']] as const).map(([k, l]) => <Chip key={k} small label={l} selected={filter === k} onPress={() => { setFilter(k); setLimit(8); }} />)}</Chips></View>
          <Month ym={ym} setYm={setYm} today={today} weekStartsOn={m.weekStartsOn} done={done} onDay={(x) => setOpen(done.find((w) => w.date === x) ?? null)} />
          {done.slice(0, limit).map((w) => (
            <Pressable key={w.id} onPress={() => setOpen(w)} accessibilityRole="button" style={[kitStyles.row, { minHeight: 52, paddingVertical: space.sm }]}>
              <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, fontSize: 19, lineHeight: 23, color: colors.ink }}>{w.name}</T><T v="label" style={{ fontSize: 13, ...lining }}>{[shortDate(w.date), m.locName(w.locationId), w.partial ? 'parțială' : ''].filter(Boolean).join(' · ')}</T></View>
              <T v="label" style={lining}>{w.minutes ? `${w.minutes} min` : w.fromTask ? 'bifată' : TYPE_LABEL[w.type]}</T>
            </Pressable>
          ))}
          {!done.length ? <T v="label" style={{ marginTop: space.md }}>Nimic în această categorie încă.</T> : null}
          {done.length > limit ? <LinkBtn strong label="Mai multe" onPress={() => setLimit((x) => x + 20)} /> : null}

          {names.length ? <><T style={mStyles.h}>Evoluție pe exercițiu</T>{names.map(([k, n]) => { const last = series.find((x) => exerciseKey(x.name) === k)!; const p = last.points.at(-1)!; return (
            <Pressable key={k} onPress={() => setEx(k)} accessibilityRole="button" style={[kitStyles.row, { minHeight: 52, paddingVertical: space.sm }]}>
              <T v="body" style={{ flex: 1 }}>{n}</T><T v="label" style={lining}>{p.weight != null ? `${num(p.weight)} kg` : p.seconds != null ? `${p.seconds} s` : p.minutes != null ? `${p.minutes} min` : `${p.reps} rep.`}</T>
            </Pressable>
          ); })}</> : null}
        </>
      )}

      <T style={mStyles.h}>Gym Confidence</T>
      <Pressable onPress={() => setConf(true)} accessibilityRole="button" style={[kitStyles.row, { minHeight: 52 }]}>
        <T v="body" style={{ flex: 1, ...lining }}>{confident ? `${confident} ${confident === 1 ? 'exercițiu folosit' : 'exerciții folosite'} cu încredere` : 'Marchează aparatele pe măsură ce le înveți'}</T><T v="label">Vezi lista</T>
      </Pressable>

      <Body today={today} />

      {open ? <WorkoutDetail m={m} w={open} onClose={() => setOpen(null)} /> : null}
      {ex ? <Evolution m={m} series={series.filter((x) => exerciseKey(x.name) === ex)} onClose={() => setEx(null)} /> : null}
      {conf ? (
        <BottomSheet title="Gym Confidence" onClose={() => setConf(false)}>
          {(['confident', 'familiar', 'learn'] as Confidence[]).map((l) => { const xs = m.list.filter((e) => confidenceOf(m.mset, e) === l); return xs.length ? (
            <View key={l}><T v="meta" style={{ marginTop: space.lg }}>{CONFIDENCE_LABEL[l]} · {xs.length}</T>
              {xs.map((e) => <Pressable key={e.id} onPress={() => { setConf(false); router.push({ pathname: '/movement/exercise/[id]', params: { id: e.id } }); }} accessibilityRole="button" style={[kitStyles.row, { paddingVertical: space.sm }]}><Art ill={e.illustration} name={e.name} frame={0} width={56} /><T v="body" style={{ flex: 1 }}>{e.name}</T></Pressable>)}
            </View>
          ) : null; })}
        </BottomSheet>
      ) : null}
    </View>
  );
}

function Big({ v, l }: { v: string; l: string }) {
  return <View style={{ flex: 1, paddingRight: space.sm }}><T style={{ fontFamily: fonts.serif, fontSize: 34, lineHeight: 40, color: colors.ink, ...lining }}>{v}</T><T v="label" style={{ fontSize: 13 }}>{l}</T></View>;
}

function Month({ ym, setYm, today, weekStartsOn, done, onDay }: { ym: string; setYm: (x: string) => void; today: LocalDate; weekStartsOn: 0 | 1; done: Workout[]; onDay: (x: LocalDate) => void }) {
  const [y, mo] = ym.split('-').map(Number);
  const lead = (weekday(`${ym}-01`) - weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth(y, mo) }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const on = new Set(done.map((w) => w.date));
  const shift = (k: number) => setYm(new Date(Date.UTC(y, mo - 1 + k, 1)).toISOString().slice(0, 7));
  return (
    <View style={{ marginTop: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><T v="heading">‹</T></Pressable>
        <T v="body" style={{ flex: 1, textAlign: 'center' }}>{monthName(mo)} {y}</T>
        <Pressable onPress={() => shift(1)} disabled={ym >= today.slice(0, 7)} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, { alignItems: 'flex-end' }, ym >= today.slice(0, 7) && { opacity: 0.3 }]}><T v="heading">›</T></Pressable>
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => <View key={w} style={{ flexDirection: 'row' }}>{cells.slice(w * 7, w * 7 + 7).map((c, i) => <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: 2 }}>{c ? (
        <Pressable onPress={() => onDay(c)} disabled={!on.has(c)} accessibilityLabel={`${shortDate(c)}${on.has(c) ? ', antrenament' : ''}`} style={[s.cal, on.has(c) && { backgroundColor: SAGE }, c === today && { borderWidth: 1.2, borderColor: colors.ink }]}><T v="label" style={{ fontSize: 13, color: on.has(c) ? colors.onPrimary : c > today ? colors.faint : colors.ink, ...lining }}>{Number(c.slice(8))}</T></Pressable>
      ) : null}</View>)}</View>)}
    </View>
  );
}

const HARD = ['foarte ușor', 'ușor', 'potrivit', 'greu', 'foarte greu'];
function WorkoutDetail({ m, w, onClose }: { m: Movement; w: Workout; onClose: () => void }) {
  const store = useStore();
  const [del, setDel] = useState(false);
  return (
    <BottomSheet title={w.name} onClose={onClose} footer={<Button label={del ? 'Sigur? Șterge definitiv din istoric' : 'Șterge din istoric'} variant="danger" onPress={async () => { if (!del) return setDel(true); await deleteWorkout(store, w); onClose(); }} />}>
      <T v="label" style={lining}>{[longDate(w.date), m.locName(w.locationId), w.minutes ? `${w.minutes} min` : '', w.partial ? 'parțială' : '', w.difficulty ? HARD[w.difficulty - 1] : ''].filter(Boolean).join(' · ')}</T>
      {w.fromTask && !w.exercises.length ? <T v="label" style={{ marginTop: space.sm }}>Bifată din agendă, fără detalii despre serii.</T> : null}
      {w.exercises.filter((e) => e.sets.some((x) => x.done)).map((e) => (
        <View key={e.id} style={[kitStyles.row, { paddingVertical: space.sm, alignItems: 'flex-start' }]}>
          <View style={{ flex: 1 }}><T v="body">{e.name}</T>{e.loadMode && e.sets.some((x) => x.weight != null) ? <T v="label" style={{ fontSize: 12.5 }}>{[m.machineName(e.machineProfileId), LOAD_LABEL[e.loadMode]].filter(Boolean).join(', ')}</T> : null}</View>
          <T v="label" style={{ flex: 1, textAlign: 'right', color: colors.ink, ...lining }}>{e.sets.filter((x) => x.done).map((x) => setText(x, e.loadMode)).join(', ')}</T>
        </View>
      ))}
      {w.notes ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 19, lineHeight: 26, color: colors.ink, marginTop: space.md }}>{w.notes}</T> : null}
    </BottomSheet>
  );
}

function Evolution({ m, series, onClose }: { m: Movement; series: Series[]; onClose: () => void }) {
  const [key, setKey] = useState(series[0]?.key);
  const x = series.find((y) => y.key === key) ?? series[0];
  if (!x) return null;
  const label = (y: Series) => [m.machineName(y.machineProfileId), m.locName(y.locationId)].filter(Boolean).join(', ') || (y.exerciseId ? 'Fără locație' : 'Istoric anterior');
  const pts = x.points.slice(-10);
  const metric = pts.some((p) => p.weight != null) ? 'weight' : pts.some((p) => p.seconds != null) ? 'seconds' : pts.some((p) => p.minutes != null) ? 'minutes' : 'reps';
  const title = { weight: `Cea mai mare greutate, în ${x.loadMode ? LOAD_LABEL[x.loadMode] : 'kg'}`, seconds: 'Cea mai lungă menținere, în secunde', minutes: 'Minute', reps: 'Cele mai multe repetări' }[metric];
  return (
    <BottomSheet title={x.name} onClose={onClose}>
      <Chips>{series.map((y) => <Chip key={y.key} small label={label(y)} selected={y.key === x.key} onPress={() => setKey(y.key)} />)}</Chips>
      {series.length > 1 ? <T v="label" style={{ fontSize: 13, marginTop: space.sm, lineHeight: 18 }}>Fiecare aparat are graficul lui. Kilogramele afișate nu sunt echivalente între aparate.</T> : null}
      <T v="label" style={{ color: colors.ink, marginTop: space.lg, marginBottom: space.sm }}>{title}</T>
      {pts.length > 1 ? <MiniBars color={SAGE} format={num} data={pts.map((p) => ({ label: `${Number(p.date.slice(8))}.${Number(p.date.slice(5, 7))}`, value: p[metric] ?? 0 }))} /> : <T v="label">Graficul apare de la a doua sesiune.</T>}
      <View style={{ marginTop: space.md }}>{[...pts].reverse().map((p) => <View key={p.workoutId} style={[kitStyles.row, { paddingVertical: space.sm }]}><T v="label" style={{ flex: 1 }}>{longDate(p.date)}</T><T v="label" style={{ color: colors.ink, ...lining }}>{[p.weight != null ? `${num(p.weight)} kg` : '', p.reps != null ? `${p.reps} rep.` : '', p.seconds != null ? `${p.seconds} s` : '', p.minutes != null ? `${p.minutes} min` : '', `${p.sets} ${p.sets === 1 ? 'serie' : 'serii'}`].filter(Boolean).join(' · ')}</T></View>)}</View>
    </BottomSheet>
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

const s = StyleSheet.create({ cal: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' } });
