/**
 * Skin Diary (privat) și Progres pentru Skin Ritual.
 * Fotografiile rămân pe telefon (și în backup-ul tău privat); nu ajung la Milo și nu se distribuie.
 * Zilele ratate nu sunt prezentate negativ; produsele opționale nu contează ca „neefectuate”.
 */
import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useProfile, useStore } from '@/data/StoreProvider';
import { ACTIVE_LABEL, deleteDiaryEntry, diaryTrend, METRIC_LABEL, METRICS, nextPhotoOn, rangeStats, saveDiaryEntry, skinStart, type SkinData } from '@/domain/skin';
import { addDays, daysInMonth, toLocalDate, weekday } from '@/domain/time';
import type { Attachment, LocalDate, SkinDiaryEntry, SkinMetric } from '@/domain/types';
import { pickImage } from './attachments';
import { Button, StatusNote, T } from './components';
import { longDate, monthName, startOfWeek } from './format';
import { Chip, Chips, Field, Input, kitStyles, ProgressBar, Stat, Tabs } from './kit';
import { SKIN_ACCENT } from './skinUi';
import { colors, fonts, hairline, radius, space } from './theme';

/* ---------- Jurnal ---------- */

export function DiaryTab({ d }: { d: SkinData }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [date, setDate] = useState(today);
  const entry = d.diary.find((e) => e.date === date && !e.deletedAt);
  const [photos, setPhotos] = useState<Attachment[]>([]);
  const [scores, setScores] = useState<SkinDiaryEntry['scores']>({});
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [view, setView] = useState<'entry' | 'compare' | 'trend'>('entry');
  useEffect(() => {
    setPhotos(entry?.photos ?? []);
    setScores(entry?.scores ?? {});
    setNotes(entry?.notes ?? '');
    setMsg(null);
  }, [entry?.id, entry?.updatedAt, date]);

  const photoOn = nextPhotoOn(d, today);
  const addPhoto = async () => {
    try {
      const f = await pickImage(1200, true);
      if (f) setPhotos((xs) => [...xs, { id: newId(), kind: 'image', name: f.name, mime: f.mime, size: f.size, dataUrl: f.dataUrl, createdAt: new Date().toISOString() }]);
    } catch (e) { setMsg((e as Error).message); }
  };
  const save = async () => {
    try { await saveDiaryEntry(store, date, { photos, scores, notes: notes.trim() || null }); setMsg('Salvat.'); } catch (e) { setMsg(`Nu s-a putut: ${(e as Error).message}`); }
  };

  return (
    <View>
      <Tabs value={view} onChange={(v) => setView(v as typeof view)} options={[{ value: 'entry', label: 'Azi / o zi' }, { value: 'compare', label: 'Compară' }, { value: 'trend', label: 'Evoluție' }]} />
      {view === 'entry' ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable onPress={() => setDate(addDays(date, -1))} accessibilityRole="button" accessibilityLabel="Ziua anterioară" style={kitStyles.iconBtn}><T v="heading">‹</T></Pressable>
            <T v="body" style={{ fontFamily: fonts.sansMedium }}>{date === today ? 'Azi, ' : ''}{longDate(date)}</T>
            <Pressable disabled={date >= today} onPress={() => setDate(addDays(date, 1))} accessibilityRole="button" accessibilityLabel="Ziua următoare" style={[kitStyles.iconBtn, date >= today && { opacity: 0.3 }]}><T v="heading">›</T></Pressable>
          </View>
          <T v="label" style={{ marginTop: space.sm }}>Totul e opțional. Fotografiile rămân private — nu ajung la Milo și nu se distribuie.</T>
          {photoOn ? <T v="label" style={{ marginTop: 4 }}>{photoOn <= today ? 'E un moment bun pentru o fotografie de comparație.' : `Următoarea fotografie de comparație: ${longDate(photoOn)}.`}</T> : null}
          <Field label="Fotografii">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {photos.map((ph) => (
                <View key={ph.id}>
                  <Image source={{ uri: ph.dataUrl }} style={s.photo} accessibilityLabel="Fotografie a tenului" />
                  <Pressable onPress={() => setPhotos((xs) => xs.filter((x) => x.id !== ph.id))} accessibilityRole="button" accessibilityLabel="Elimină fotografia" style={s.photoX}><T style={{ color: colors.onPrimary, fontSize: 13 }}>✕</T></Pressable>
                </View>
              ))}
              <Pressable onPress={addPhoto} accessibilityRole="button" style={[s.photo, s.addPhoto]}><T v="label">+ Foto</T></Pressable>
            </View>
          </Field>
          {METRICS.map((m) => <ScoreRow key={m} metric={m} value={scores[m] ?? null} onChange={(v) => setScores((x) => ({ ...x, [m]: v ?? undefined }))} />)}
          <Field label="Observații"><Input value={notes} onChangeText={setNotes} multiline placeholder="Cum se simte pielea azi?" /></Field>
          <View style={kitStyles.actions}>
            <Button label="Salvează" onPress={save} />
            {entry ? <Button label="Șterge intrarea" variant="ghost" onPress={async () => { await deleteDiaryEntry(store, entry); setMsg('Intrarea a fost ștearsă.'); }} /> : null}
          </View>
          {msg ? <StatusNote>{msg}</StatusNote> : null}
        </>
      ) : view === 'compare' ? <Compare entries={d.diary.filter((e) => !e.deletedAt && e.photos.length)} />
        : <Trend entries={d.diary} today={today} weekStartsOn={profile.weekStartsOn} />}
    </View>
  );
}

function ScoreRow({ metric, value, onChange }: { metric: SkinMetric; value: number | null; onChange: (v: number | null) => void }) {
  const m = METRIC_LABEL[metric];
  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T v="body">{m.title}</T>
        <T v="label" style={{ fontSize: 12 }}>1 = {m.low} · 5 = {m.high}</T>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: 6 }} accessibilityRole="radiogroup" accessibilityLabel={m.title}>
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value === n;
          return (
            <Pressable key={n} onPress={() => onChange(on ? null : n)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${m.title}: ${n}`} style={[s.score, on && { backgroundColor: SKIN_ACCENT, borderColor: SKIN_ACCENT }]}>
              <T style={{ color: on ? colors.onPrimary : colors.ink, fontFamily: on ? fonts.sansSemi : fonts.sans }}>{n}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Compare({ entries }: { entries: SkinDiaryEntry[] }) {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const [a, setA] = useState<string | null>(sorted[0]?.id ?? null);
  const [b, setB] = useState<string | null>(sorted[sorted.length - 1]?.id ?? null);
  const [zoom, setZoom] = useState<string | null>(null);
  if (sorted.length < 2) return <T v="label">Ai nevoie de cel puțin două zile cu fotografii ca să compari.</T>;
  const ea = sorted.find((e) => e.id === a), eb = sorted.find((e) => e.id === b);
  return (
    <View>
      <T v="meta">Înainte</T>
      <Chips>{sorted.map((e) => <Chip key={e.id} small label={longDate(e.date)} selected={a === e.id} onPress={() => setA(e.id)} />)}</Chips>
      <T v="meta" style={{ marginTop: space.md }}>După</T>
      <Chips>{sorted.map((e) => <Chip key={e.id} small label={longDate(e.date)} selected={b === e.id} onPress={() => setB(e.id)} />)}</Chips>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
        {[ea, eb].map((e, i) => (
          <View key={i} style={{ flex: 1 }}>
            {e ? (
              <>
                <Pressable onPress={() => setZoom(e.photos[0].dataUrl)} accessibilityRole="imagebutton" accessibilityLabel={`Mărește fotografia din ${longDate(e.date)}`}>
                  <Image source={{ uri: e.photos[0].dataUrl }} style={s.compare} />
                </Pressable>
                <T v="label" style={{ textAlign: 'center', marginTop: 4 }}>{longDate(e.date)}</T>
                {METRICS.filter((m) => e.scores[m] != null).map((m) => <T key={m} v="label" style={{ fontSize: 12 }}>{METRIC_LABEL[m].title}: {e.scores[m]}</T>)}
              </>
            ) : null}
          </View>
        ))}
      </View>
      {zoom ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setZoom(null)}>
          <Pressable onPress={() => setZoom(null)} style={s.zoom} accessibilityRole="button" accessibilityLabel="Închide">
            <Image source={{ uri: zoom }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

function Trend({ entries, today, weekStartsOn }: { entries: SkinDiaryEntry[]; today: LocalDate; weekStartsOn: 0 | 1 }) {
  const [by, setBy] = useState<'week' | 'month'>('week');
  const from = by === 'week' ? addDays(startOfWeek(today, weekStartsOn), -7 * 11) : `${Number(today.slice(0, 4)) - 1}-${today.slice(5, 7)}-01`;
  const rows = diaryTrend(entries, from, today, by, weekStartsOn);
  return (
    <View>
      <Chips>
        <Chip small label="Pe săptămâni" selected={by === 'week'} onPress={() => setBy('week')} />
        <Chip small label="Pe luni" selected={by === 'month'} onPress={() => setBy('month')} />
      </Chips>
      {!rows.length ? <T v="label" style={{ marginTop: space.md }}>Încă nu ai observații în jurnal.</T> : null}
      {METRICS.map((m) => {
        const pts = rows.filter((r) => r.avg[m] != null);
        if (!pts.length) return null;
        return (
          <View key={m} style={{ marginTop: space.lg }}>
            <T v="body">{METRIC_LABEL[m].title}</T>
            <T v="label" style={{ fontSize: 12 }}>{METRIC_LABEL[m].higherIsBetter ? 'mai mare = mai bine' : 'mai mic = mai calm'}</T>
            {pts.map((r) => (
              <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 4 }}>
                <T v="label" style={{ width: 86, fontSize: 12 }}>{by === 'month' ? `${monthName(Number(r.key.slice(5, 7))).slice(0, 3)} ${r.key.slice(2, 4)}` : `săpt. ${Number(r.key.slice(8))} ${monthName(Number(r.key.slice(5, 7))).slice(0, 3)}`}</T>
                <View style={{ flex: 1 }}><ProgressBar value={(r.avg[m]! - 1) / 4} color={SKIN_ACCENT} height={5} /></View>
                <T v="label" style={{ width: 28, textAlign: 'right', fontSize: 12 }}>{r.avg[m]}</T>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

/* ---------- Progres ---------- */

export function ProgressTab({ d }: { d: SkinData }) {
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const ws = startOfWeek(today, profile.weekStartsOn);
  const since = skinStart(d, profile.timezone);
  const week = rangeStats(d, ws, addDays(ws, 6), today, since);
  const last30 = rangeStats(d, addDays(today, -29), today, today, since);
  const [ym, setYm] = useState(today.slice(0, 7));
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const n = daysInMonth(y, m);
  const month = rangeStats(d, first, `${ym}-${String(n).padStart(2, '0')}`, today, since);
  const lead = (weekday(first) - profile.weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const byDate = new Map(month.days.map((x) => [x.date, x]));
  const trend = diaryTrend(d.diary, addDays(today, -55), today, 'week', profile.weekStartsOn);
  const shiftMonth = (dir: number) => { const dt = new Date(Date.UTC(y, m - 1 + dir, 1)); setYm(dt.toISOString().slice(0, 7)); };
  const maxActive = Math.max(1, ...last30.actives.map((a) => a.count));

  return (
    <View>
      <T v="meta" style={{ marginBottom: space.sm }}>Săptămâna aceasta</T>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        <Stat value={week.rate == null || (week.morning + week.evening === 0) ? '—' : `${Math.round(week.rate * 100)}%`} label="Rutine finalizate" />
        <Stat value={week.morning} label="Morning" />
        <Stat value={week.evening} label="Evening" />
      </View>
      <T v="label" style={{ marginTop: space.sm }}>{week.morning + week.evening ? `${week.morning + week.evening} din ${week.slots} rutine de luni până azi. Pașii opționali nu contează.` : 'Când bifezi prima rutină, aici apare ritmul tău. Fără presiune.'}</T>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xxl }}>
        <Pressable onPress={() => shiftMonth(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><T v="heading">‹</T></Pressable>
        <T v="body" style={{ fontFamily: fonts.sansMedium }}>{monthName(m)} {y}</T>
        <Pressable disabled={ym >= today.slice(0, 7)} onPress={() => shiftMonth(1)} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, ym >= today.slice(0, 7) && { opacity: 0.3 }]}><T v="heading">›</T></Pressable>
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((c, i) => {
            const x = c ? byDate.get(c) : null;
            const both = x?.morning && x?.evening, one = x && (x.morning || x.evening) && !both;
            return (
              <View key={i} style={s.cell} accessible={!!c} accessibilityLabel={c ? `${Number(c.slice(8))}: ${both ? 'ambele rutine' : one ? 'o rutină' : 'fără înregistrare'}` : undefined}>
                {c ? (
                  <View style={[s.dayDot, both ? { backgroundColor: SKIN_ACCENT } : one ? { borderWidth: 1.5, borderColor: SKIN_ACCENT } : null, c === today && { borderWidth: 1.2, borderColor: colors.ink }]}>
                    <T v="label" style={{ fontSize: 12, color: both ? colors.onPrimary : c > today ? colors.faint : colors.ink }}>{Number(c.slice(8))}</T>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
      <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Plin = dimineața și seara · contur = una dintre ele.</T>

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Ingrediente active · ultimele 30 de zile</T>
      {last30.actives.length ? last30.actives.map((a) => (
        <View key={a.active} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: 6 }}>
          <T v="label" style={{ width: 120, color: colors.ink }}>{ACTIVE_LABEL[a.active]}</T>
          <View style={{ flex: 1 }}><ProgressBar value={a.count / maxActive} color={SKIN_ACCENT} height={5} /></View>
          <T v="label" style={{ width: 36, textAlign: 'right' }}>{a.count}×</T>
        </View>
      )) : <T v="label">Bifează pașii din rutină ca să vezi cât de des folosești fiecare activ.</T>}

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Pielea ta · ultimele 8 săptămâni</T>
      {trend.length ? METRICS.map((mt) => {
        const pts = trend.filter((r) => r.avg[mt] != null);
        if (pts.length < 1) return null;
        const firstV = pts[0].avg[mt]!, lastV = pts[pts.length - 1].avg[mt]!;
        const better = METRIC_LABEL[mt].higherIsBetter ? lastV > firstV : lastV < firstV;
        return (
          <View key={mt} style={[kitStyles.row, { paddingVertical: space.sm }]}>
            <T v="body" style={{ flex: 1 }}>{METRIC_LABEL[mt].title}</T>
            <T v="label">{pts.length > 1 ? `${firstV} → ${lastV}${lastV !== firstV ? (better ? ' · mai bine' : ' · de urmărit') : ''}` : `${lastV}`}</T>
          </View>
        );
      }) : <T v="label">Adaugă observații în Skin Diary ca să vezi evoluția.</T>}
    </View>
  );
}

const s = StyleSheet.create({
  photo: { width: 84, height: 84, borderRadius: radius.sm },
  addPhoto: { borderWidth: hairline, borderColor: colors.divider, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  photoX: { position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(57,61,53,0.6)', alignItems: 'center', justifyContent: 'center' },
  score: { width: 44, height: 40, borderRadius: radius.sm, borderWidth: hairline, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  compare: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.sm, backgroundColor: colors.surfaceMilo },
  zoom: { flex: 1, backgroundColor: 'rgba(20,20,18,0.92)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 3 },
  dayDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
