/**
 * Program de lucru și zile libere (Smart Schedule): zilele obișnuite de lucru, tipul unei zile
 * sau al unui interval și sărbătorile legale care urmează.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import holidays from '@/data/holidays-ro.json';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import { useDayCalendar } from '@/data/useTasks';
import { DAY_TYPE_LABEL, dayTypeText, legalHolidays, removeDayOverride, saveWorkSchedule, setDayType, workdaysOf } from '@/domain/dayType';
import { toLocalDate } from '@/domain/time';
import type { DayOverride, LocalDate } from '@/domain/types';
import { CalendarPicker } from '@/ui/CalendarPicker';
import { Button, EditorialHeader, Screen, T } from '@/ui/components';
import { longDate, weekdayName } from '@/ui/format';
import { Chip, Chips, Input } from '@/ui/kit';
import { TimeField } from '@/ui/pickers';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, hairline, space } from '@/ui/theme';

const WD = ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'];
const WD_LONG = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];
type Pick = 'auto' | DayOverride['type'];
const PICKS: { value: Pick; label: string }[] = [{ value: 'vacation', label: 'Concediu' }, { value: 'off', label: 'Zi liberă' }, { value: 'work', label: 'Lucrez' }, { value: 'auto', label: 'Automat' }];

export default function ScheduleScreen() {
  const store = useStore();
  const profile = useProfile();
  const cal = useDayCalendar();
  const { notify } = useTaskSheet();
  const params = useLocalSearchParams<{ date?: string }>();
  const today = toLocalDate(new Date(), profile.timezone);
  const overrides = useCollection('dayOverrides').filter((o) => !o.deletedAt && o.to >= today).sort((a, b) => a.from.localeCompare(b.from));
  const first = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;

  const [days, setDays] = useState<number[]>(() => workdaysOf(profile));
  const [start, setStart] = useState<string | null>(profile.workSchedule[0]?.start ?? '09:00');
  const [end, setEnd] = useState<string | null>(profile.workSchedule[0]?.end ?? '17:00');
  const [from, setFrom] = useState<LocalDate>(first);
  const [to, setTo] = useState<LocalDate | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<ActionLogEntry | null>, msg: string) => {
    setError(null);
    try {
      const e = await fn();
      notify(msg, e?.id);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };
  // Prima atingere = ziua; a doua, pe o zi de după = capătul intervalului; încă una = o ia de la capăt.
  const choose = (d: LocalDate) => {
    if (!to && d > from) setTo(d);
    else { setFrom(d); setTo(null); }
  };
  const last = to ?? from;
  const upcoming = [...legalHolidays(Number(today.slice(0, 4))), ...legalHolidays(Number(today.slice(0, 4)) + 1)].filter(([d]) => d >= today).slice(0, 6);
  const configured = profile.workSchedule.length > 0;
  const dirty = !configured || [...days].sort().join() !== [...workdaysOf(profile)].sort().join() || start !== profile.workSchedule[0]?.start || end !== profile.workSchedule[0]?.end;

  return (
    <Screen bottomInset={48}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} accessibilityRole="button" accessibilityLabel="Înapoi" style={styles.back}>
        <ChevronLeft size={26} color={colors.ink} strokeWidth={1.4} />
      </Pressable>
      <EditorialHeader compact small title="Zile și program." />

      <T v="meta" style={styles.meta}>Tipul unei zile</T>
      <CalendarPicker value={from} rangeTo={to} onChange={choose} />
      <T v="body" style={{ marginTop: space.sm }}>{weekdayName(from)}, {longDate(from)}{to ? ` – ${longDate(to)}` : ''}</T>
      <T v="label" style={{ fontSize: 13, marginBottom: space.sm }}>{to ? 'Tot intervalul.' : `${dayTypeText(cal(from))}. Mai atinge o zi pentru un interval.`}</T>
      <Chips>
        {PICKS.map((x) => <Chip key={x.value} label={x.label} selected={pick === x.value} onPress={() => setPick(x.value)} />)}
      </Chips>
      {pick === 'off' ? <View style={{ marginTop: space.sm }}><Input value={label} onChangeText={setLabel} placeholder="Nume (opțional), ex.: Ziua mea" maxLength={40} accessibilityLabel="Numele zilei libere" /></View> : null}
      {pick ? (
        <>
          <T v="label" style={{ fontSize: 13, marginVertical: space.sm }}>
            {pick === 'work' ? 'Activitățile pentru zile lucrătoare apar, chiar dacă e sărbătoare.' : pick === 'auto' ? 'Revine la calendarul obișnuit.' : 'Activitățile pentru zile lucrătoare nu apar. Cele zilnice și cele adăugate separat rămân.'}
          </T>
          <Button label="Salvează" onPress={async () => { if (await run(() => setDayType(store, from, last, pick === 'auto' ? null : pick, pick === 'off' ? label : undefined), 'Tipul zilei a fost salvat.')) { setPick(null); setLabel(''); setTo(null); } }} />
        </>
      ) : null}
      {error ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }} accessibilityLiveRegion="polite">{error}</T> : null}

      {overrides.length ? (
        <>
          <T v="meta" style={styles.meta}>Alese de tine</T>
          {overrides.map((o) => (
            <View key={o.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <T v="body">{o.label || (o.type === 'work' ? 'Lucrez' : DAY_TYPE_LABEL[o.type])}</T>
                <T v="label" style={{ fontSize: 13 }}>{longDate(o.from)}{o.to !== o.from ? ` – ${longDate(o.to)}` : ''}</T>
              </View>
              <Pressable onPress={() => run(() => removeDayOverride(store, o.id), 'Revine la automat.')} accessibilityRole="button" accessibilityLabel={`Renunță la ${o.label || o.type}, ${longDate(o.from)}`} style={styles.icon}>
                <X size={18} color={colors.muted} strokeWidth={1.5} />
              </Pressable>
            </View>
          ))}
        </>
      ) : null}

      <T v="meta" style={styles.meta}>Programul obișnuit de lucru</T>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const on = days.includes(d);
          return (
            <Pressable key={d} onPress={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={WD_LONG[d]} style={[styles.day, on && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
              <T v="label" style={{ color: on ? colors.onPrimary : colors.ink }}>{WD[d]}</T>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.md }}>
        <View style={{ flex: 1 }}><TimeField value={start} onChange={setStart} label="Începe la" /></View>
        <View style={{ flex: 1 }}><TimeField value={end} onChange={setEnd} label="Se termină la" /></View>
      </View>
      <T v="label" style={{ fontSize: 13, marginVertical: space.sm }}>
        {configured ? 'Orele acestea nu sunt propuse ca timp liber în zilele lucrătoare.' : 'Nesetat încă: Ora consideră lucrătoare zilele de luni până vineri, fără ore ocupate.'} Nu creează activități în program.
      </T>
      {dirty ? <Button label="Salvează programul" variant="ghost" disabled={!start || !end} onPress={() => run(() => saveWorkSchedule(store, days, start!, end!), 'Programul de lucru a fost salvat.')} /> : null}

      <T v="meta" style={styles.meta}>Sărbători legale care urmează</T>
      {upcoming.map(([d, name]) => (
        <View key={d} style={styles.row}>
          <T v="body" style={{ flex: 1 }}>{name}</T>
          <T v="label" style={{ fontSize: 13 }}>{weekdayName(d).slice(0, 3).toLowerCase()}, {longDate(d)}</T>
        </View>
      ))}
      <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Codul muncii, art. 139, după calendarul ortodox. Verificat pe {longDate(holidays.verifiedOn)}.</T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, marginLeft: -10, justifyContent: 'center' },
  meta: { marginTop: space.xl, marginBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  day: { width: 40, height: 40, borderRadius: 20, borderWidth: hairline, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
});
