/** Skin Ritual · Progress: luna în calendar și câte rutine Morning / Evening ai dus până la capăt. Totul vine din bifele zilnice. */
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useProfile } from '@/data/StoreProvider';
import { rangeStats, skinStart, SLOT_LABEL, type SkinData } from '@/domain/skin';
import { daysInMonth, toLocalDate, weekday } from '@/domain/time';
import type { LocalDate } from '@/domain/types';
import { T } from './components';
import { monthName } from './format';
import { kitStyles, ProgressBar } from './kit';
import { SLOT_LOOK } from './skinUi';
import { colors, fonts, lining, radius, space } from './theme';

const INITIAL = ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'];

export function ProgressTab({ d }: { d: SkinData }) {
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const since = skinStart(d, profile.timezone);
  const [ym, setYm] = useState(today.slice(0, 7));
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const n = daysInMonth(y, m);
  const month = rangeStats(d, first, `${ym}-${String(n).padStart(2, '0')}`, today, since);
  const lead = (weekday(first) - profile.weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const byDate = new Map(month.days.map((x) => [x.date, x]));
  const shift = (dir: number) => setYm(new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 7));
  const last = ym >= today.slice(0, 7);
  const total = month.morning + month.evening;

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={[kitStyles.iconBtn, { marginLeft: -12 }]}><ChevronLeft size={20} color={colors.muted} strokeWidth={1.5} /></Pressable>
        <T v="heading" style={{ fontSize: 24 }}>{monthName(m)} {y}</T>
        <Pressable disabled={last} onPress={() => shift(1)} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, { marginRight: -12 }, last && { opacity: 0.25 }]}><ChevronRight size={20} color={colors.muted} strokeWidth={1.5} /></Pressable>
      </View>

      <View style={{ marginTop: space.md, marginBottom: space.xl }}>
        <ProgressBar value={month.rate ?? 0} color={colors.sage} height={4} label="Progresul lunii" />
        <T v="label" style={[lining, { marginTop: space.sm }]}>{total ? `${total} din ${month.slots} rutine finalizate${last ? ' până azi' : ''}` : last ? 'Prima rutină bifată apare aici. În ritmul tău.' : 'Nicio rutină înregistrată în luna asta.'}</T>
      </View>

      <View style={{ flexDirection: 'row' }}>
        {Array.from({ length: 7 }, (_, i) => <T key={i} v="label" style={s.head}>{INITIAL[(i + profile.weekStartsOn) % 7]}</T>)}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((c, i) => {
            const x = c ? byDate.get(c) : null;
            return (
              <View key={i} style={s.cell} accessible={!!c} accessibilityLabel={c ? `${Number(c.slice(8))}: ${x?.morning && x.evening ? 'ambele rutine' : x?.morning ? 'Morning' : x?.evening ? 'Evening' : 'fără înregistrare'}` : undefined}>
                {c ? (
                  <>
                    <View style={[s.num, c === today && { borderColor: colors.ink }]}><T v="label" style={[lining, { fontSize: 13, color: c > today ? colors.faint : colors.ink }]}>{Number(c.slice(8))}</T></View>
                    <View style={{ flexDirection: 'row', gap: 3 }}>
                      {(['morning', 'evening'] as const).map((sl) => <View key={sl} style={[s.dot, x?.[sl] ? { backgroundColor: SLOT_LOOK[sl].mark } : c <= today && x ? { backgroundColor: '#EBE5D9' } : null]} />)}
                    </View>
                  </>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}

      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.xl }}>
        {(['morning', 'evening'] as const).map((sl) => {
          const look = SLOT_LOOK[sl];
          const of = sl === 'morning' ? month.morningSlots : month.eveningSlots;
          return (
            <View key={sl} style={[s.card, { backgroundColor: look.idle }]} accessible accessibilityLabel={`${SLOT_LABEL[sl]}: ${month[sl]} din ${of} finalizate`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><look.icon size={16} color={look.ink} strokeWidth={1.5} /><T v="label" style={{ color: colors.ink }}>{SLOT_LABEL[sl]}</T></View>
              <T style={{ ...lining, fontFamily: fonts.serif, fontSize: 30, lineHeight: 36, color: colors.ink, marginTop: 4 }}>{month[sl]}</T>
              <T v="label" style={[lining, { fontSize: 12 }]}>din {of} finalizate</T>
            </View>
          );
        })}
      </View>
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Pașii opționali nu contează.</T>
    </View>
  );
}

const s = StyleSheet.create({
  head: { flex: 1, textAlign: 'center', fontSize: 11, color: colors.faint, marginBottom: 2 },
  cell: { flex: 1, alignItems: 'center', height: 48 },
  num: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  card: { flex: 1, borderRadius: radius.md, padding: space.md },
});
