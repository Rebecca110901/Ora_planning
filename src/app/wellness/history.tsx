/**
 * Workout History & Progress — calendarul activităților, istoricul, numărul pe săptămâni/luni,
 * evoluția fiecărui exercițiu și recordurile personale. Graficele apar doar aici, la cerere.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import { countsBy, deleteWorkout, exerciseHistory, exerciseKeys, personalRecords, TYPE_LABEL } from '@/domain/movement';
import { addDays, daysInMonth, toLocalDate, weekday } from '@/domain/time';
import type { LocalDate, Workout } from '@/domain/types';
import { Button, EditorialHeader, Screen, T } from '@/ui/components';
import { longDate, monthName, startOfWeek } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, kitStyles } from '@/ui/kit';
import { MiniBars } from '@/ui/readingUi';
import { colors, fonts, hairline, lining, space } from '@/ui/theme';
import { SAGE, useMovementData } from '@/ui/wellnessUi';

export default function History() {
  const store = useStore();
  const profile = useProfile();
  const d = useMovementData();
  const today = toLocalDate(new Date(), profile.timezone);
  const [ym, setYm] = useState(today.slice(0, 7));
  const [by, setBy] = useState<'week' | 'month'>('week');
  const [ex, setEx] = useState<string | null>(null);
  const [open, setOpen] = useState<Workout | null>(null);
  const [limit, setLimit] = useState(15);
  const done = d.workouts.filter((w) => w.status === 'done').sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? '').localeCompare(a.endedAt ?? ''));
  const [y, m] = ym.split('-').map(Number);
  const n = daysInMonth(y, m);
  const lead = (weekday(`${ym}-01`) - profile.weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const daysWith = new Set(done.map((w) => w.date));
  const counts = countsBy(d, by, profile.weekStartsOn);
  const buckets = by === 'week'
    ? Array.from({ length: 8 }, (_, i) => addDays(startOfWeek(today, profile.weekStartsOn), -7 * (7 - i)))
    : Array.from({ length: 6 }, (_, i) => { const dt = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - (5 - i), 1)); return dt.toISOString().slice(0, 7); });
  const prs = personalRecords(d);
  const exs = exerciseKeys(d);
  const shift = (dir: number) => { const dt = new Date(Date.UTC(y, m - 1 + dir, 1)); setYm(dt.toISOString().slice(0, 7)); };
  const monthMin = done.filter((w) => w.date.startsWith(ym)).reduce((s2, w) => s2 + (w.minutes ?? 0), 0);

  return (
    <Screen>
      <BackButton fallback="/wellness" />
      <EditorialHeader title="Workout History." compact small />
      {!done.length ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 20, color: colors.muted, marginTop: space.lg }}>Primul antrenament sau prima activitate va apărea aici.</T> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.md }}>
        <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><T v="heading">‹</T></Pressable>
        <T v="body" style={{ flex: 1, textAlign: 'center' }}>{monthName(m)} {y}</T>
        <Pressable onPress={() => shift(1)} disabled={ym >= today.slice(0, 7)} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, ym >= today.slice(0, 7) && { opacity: 0.3 }]}><T v="heading">›</T></Pressable>
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((c, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: 3 }}>
              {c ? <View style={[s.cal, daysWith.has(c) && { backgroundColor: SAGE }, c === today && { borderWidth: 1.2, borderColor: colors.ink }]}><T v="label" style={{ fontSize: 12, ...lining, color: daysWith.has(c) ? colors.onPrimary : c > today ? colors.faint : colors.ink }}>{Number(c.slice(8))}</T></View> : null}
            </View>
          ))}
        </View>
      ))}
      <T v="label" style={{ marginTop: space.sm, ...lining }}>{done.filter((x) => x.date.startsWith(ym)).length} activități în {monthName(m)}{monthMin ? ` · ${monthMin} min` : ''}</T>

      <T style={s.h}>Activitate</T>
      <Chips>
        <Chip small label="Pe săptămâni" selected={by === 'week'} onPress={() => setBy('week')} />
        <Chip small label="Pe luni" selected={by === 'month'} onPress={() => setBy('month')} />
      </Chips>
      <View style={{ marginTop: space.md }}>
        <MiniBars color={SAGE} data={buckets.map((k) => ({ label: by === 'week' ? String(Number(k.slice(8))) : monthName(Number(k.slice(5, 7))).slice(0, 3), value: counts.get(k)?.count ?? 0 }))} />
      </View>

      {exs.length ? (
        <>
          <T style={s.h}>Exerciții și recorduri</T>
          {exs.map((k) => {
            const pr = prs.get(k.key);
            return (
              <Pressable key={k.key} onPress={() => setEx(k.key)} accessibilityRole="button" style={s.row}>
                <T v="body" style={{ flex: 1 }}>{k.name}</T>
                <T v="label" style={{ ...lining }}>{pr ? `PR ${pr.weight ? `${String(pr.weight).replace('.', ',')} kg` : ''}${pr.weight && pr.reps ? ' × ' : ''}${pr.reps ?? ''}` : ''} ›</T>
              </Pressable>
            );
          })}
        </>
      ) : null}

      {done.length ? <T style={s.h}>Istoric</T> : null}
      {done.slice(0, limit).map((w) => (
        <Pressable key={w.id} onPress={() => setOpen(w)} accessibilityRole="button" style={s.row}>
          <T v="label" style={{ width: 64, fontSize: 12, ...lining }}>{longDate(w.date).replace(/ \d{4}$/, '')}</T>
          <T style={{ flex: 1, fontFamily: fonts.serif, fontSize: 17, color: colors.ink }}>{w.name}</T>
          <T v="label" style={{ ...lining }}>{w.minutes ? `${w.minutes} min` : TYPE_LABEL[w.type]}</T>
        </Pressable>
      ))}
      {done.length > limit ? <Pressable onPress={() => setLimit((x) => x + 20)} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>Mai multe ›</T></Pressable> : null}

      {ex ? (
        <BottomSheet title={exs.find((k) => k.key === ex)?.name ?? 'Exercițiu'} onClose={() => setEx(null)}>
          {(() => {
            const h = exerciseHistory(d, ex);
            const pr = prs.get(ex);
            const hasW = h.some((x) => x.maxWeight);
            return (
              <View>
                {pr ? <T v="body" style={{ ...lining }}>Record: {pr.weight ? `${String(pr.weight).replace('.', ',')} kg` : ''}{pr.weight && pr.reps ? ' × ' : ''}{pr.reps ?? ''} · {longDate(pr.date)}</T> : null}
                <T v="meta" style={{ marginTop: space.lg, marginBottom: space.sm }}>{hasW ? 'Greutatea maximă pe sesiune (kg)' : 'Repetări maxime pe sesiune'}</T>
                <MiniBars color={SAGE} data={h.slice(-10).map((x) => ({ label: `${Number(x.date.slice(8))}.${Number(x.date.slice(5, 7))}`, value: (hasW ? x.maxWeight : x.maxReps) ?? 0 }))} />
                {h.slice(-10).reverse().map((x) => (
                  <View key={x.date} style={[kitStyles.row, { paddingVertical: space.sm }]}>
                    <T v="label" style={{ flex: 1 }}>{longDate(x.date)}</T>
                    <T v="label" style={{ ...lining }}>{x.sets} serii{x.maxWeight ? ` · max ${String(x.maxWeight).replace('.', ',')} kg` : ''}{x.maxReps ? ` · max ${x.maxReps} rep.` : ''}</T>
                  </View>
                ))}
              </View>
            );
          })()}
        </BottomSheet>
      ) : null}
      {open ? (
        <BottomSheet title={open.name} onClose={() => setOpen(null)} footer={<Button label="Șterge din istoric" variant="danger" onPress={async () => { await deleteWorkout(store, open); setOpen(null); }} />}>
          <T v="label" style={{ ...lining }}>{longDate(open.date)} · {TYPE_LABEL[open.type]}{open.minutes ? ` · ${open.minutes} min` : ''}</T>
          {open.exercises.filter((e) => e.sets.some((x) => x.done)).map((e) => (
            <View key={e.id} style={[kitStyles.row, { paddingVertical: space.sm, alignItems: 'flex-start' }]}>
              <T v="body" style={{ flex: 1 }}>{e.name}</T>
              <T v="label" style={{ flex: 1, textAlign: 'right', ...lining }}>{e.sets.filter((x) => x.done).map((x) => `${x.weight ? `${String(x.weight).replace('.', ',')}×` : ''}${x.reps ?? '–'}`).join(', ')}</T>
            </View>
          ))}
          {open.notes ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.ink, marginTop: space.md }}>{open.notes}</T> : null}
        </BottomSheet>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  h: { fontFamily: fonts.serifItalic, fontSize: 22, color: colors.ink, marginTop: space.xxl, marginBottom: space.sm },
  cal: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
