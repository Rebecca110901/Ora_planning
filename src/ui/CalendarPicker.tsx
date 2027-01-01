/**
 * Calendarul lunar pentru alegerea unei date (formularul de activitate, „Mută”, tipul zilelor).
 * Zilele libere sunt mai estompate, iar sărbătorile legale au un punct.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useProfile } from '@/data/StoreProvider';
import { useDayCalendar } from '@/data/useTasks';
import { dayTypeText } from '@/domain/dayType';
import { addDays, daysInMonth, toLocalDate, weekday } from '@/domain/time';
import type { LocalDate } from '@/domain/types';
import { T } from './components';
import { longDate, monthName, parts, weekdayName } from './format';
import { colors, fonts, lining, radius, space } from './theme';

const SHORT = ['Du', 'Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ'];

export function CalendarPicker({ value, onChange, min, rangeTo }: {
  value: LocalDate | null; onChange: (d: LocalDate) => void; min?: LocalDate; /** capătul unui interval evidențiat */ rangeTo?: LocalDate | null;
}) {
  const profile = useProfile();
  const cal = useDayCalendar();
  const today = toLocalDate(new Date(), profile.timezone);
  const init = parts(value ?? min ?? today);
  const [ym, setYm] = useState({ y: init.y, m: init.m });
  const first = `${ym.y}-${String(ym.m).padStart(2, '0')}-01`;
  const lead = (weekday(first) - profile.weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth(ym.y, ym.m) }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  const step = (dir: number) => setYm(({ y, m }) => ({ y: m + dir > 12 ? y + 1 : m + dir < 1 ? y - 1 : y, m: ((m + dir + 11) % 12) + 1 }));
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={styles.nav}><ChevronLeft size={20} color={colors.ink} strokeWidth={1.5} /></Pressable>
        <T style={styles.month} accessibilityLiveRegion="polite">{monthName(ym.m)} {ym.y}</T>
        <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="Luna următoare" style={styles.nav}><ChevronRight size={20} color={colors.ink} strokeWidth={1.5} /></Pressable>
      </View>
      <View style={styles.row}>
        {Array.from({ length: 7 }, (_, i) => <T key={i} v="label" style={styles.wd}>{SHORT[(i + profile.weekStartsOn) % 7]}</T>)}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={styles.row}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={styles.cell} />;
            const info = cal(d);
            const on = d === value || (!!value && !!rangeTo && d === rangeTo);
            const inside = !!value && !!rangeTo && d > value && d < rangeTo;
            const off = !!min && d < min;
            return (
              <Pressable
                key={d}
                disabled={off}
                onPress={() => onChange(d)}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: off }}
                accessibilityLabel={`${weekdayName(d)}, ${longDate(d)}, ${dayTypeText(info)}${d === today ? ', azi' : ''}`}
                style={[styles.cell, inside && { backgroundColor: colors.surfaceMilo }, off && { opacity: 0.35 }]}
              >
                <View style={[styles.num, on && { backgroundColor: colors.primary }, d === today && !on && styles.today]}>
                  <T style={[styles.numText, !info.working && { color: colors.muted }, on && { color: colors.onPrimary }]}>{parts(d).d}</T>
                </View>
                {info.holiday ? <View style={styles.dot} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: space.sm, paddingBottom: space.xs },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nav: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  month: { ...lining, fontFamily: fonts.serifItalic, fontSize: 18, lineHeight: 22, color: colors.ink },
  row: { flexDirection: 'row' },
  wd: { flex: 1, textAlign: 'center', fontSize: 11 },
  cell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  num: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  numText: { ...lining, fontFamily: fonts.sans, fontSize: 15, lineHeight: 19, color: colors.ink },
  today: { borderWidth: 1, borderColor: colors.primary },
  dot: { position: 'absolute', bottom: 2, width: 4, height: 4, borderRadius: radius.pill, backgroundColor: colors.clay },
});
