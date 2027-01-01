/**
 * Foaia „Mută” (deschisă prin apăsare lungă) și bara cronometrului activ.
 */
import { Pause, Play, Square, Timer } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import { useDayCalendar, useTasksInRange } from '@/data/useTasks';
import { workBusy } from '@/domain/dayType';
import { activeSession, elapsedMs, formatClock, pauseFocus, resumeFocus, stopFocus } from '@/domain/focus';
import { firstFreeSlot, moveTask, moveToDate } from '@/domain/tasks';
import { addDays, formatDuration, toLocalDate, toLocalTime } from '@/domain/time';
import type { Task } from '@/domain/types';
import { Button, T } from './components';
import { CalendarPicker } from './CalendarPicker';
import { longDate } from './format';
import { TimeField } from './pickers';
import { colors, fonts, hairline, lining, maxContentWidth, radius, space } from './theme';

type Notify = (message: string, undo?: string) => void;

export function MoveSheet({ task, onClose, notify, onMoved }: { task: Task; onClose: () => void; notify: Notify; onMoved?: (e: ActionLogEntry) => void }) {
  const store = useStore();
  const profile = useProfile();
  const insets = useSafeAreaInsets();
  const tz = profile.timezone;
  const date = task.start ? toLocalDate(task.start, tz) : (task.allDayDate ?? toLocalDate(new Date(), tz));
  const dayTasks = useTasksInRange(date, date);
  const [time, setTime] = useState<string | null>(task.start ? toLocalTime(task.start, tz) : null);
  const minutes = task.start && task.end ? Math.round((Date.parse(task.end) - Date.parse(task.start)) / 60000) : (task.estimatedMinutes ?? 60);

  const go = async (fn: () => Promise<ActionLogEntry>, msg: string) => {
    try {
      const e = await fn();
      notify(msg, e.id);
      onClose();
      onMoved?.(e);
    } catch (err) {
      notify((err as Error).message);
    }
  };
  const shift = (delta: number) => {
    if (!task.start) return;
    const s = new Date(Date.parse(task.start) + delta * 60000);
    go(() => moveTask(store, task, toLocalDate(s, tz), toLocalTime(s, tz), tz), `Mutat la ${toLocalTime(s, tz)}.`);
  };
  const cal = useDayCalendar();
  const [pickDate, setPickDate] = useState(false);
  const free = firstFreeSlot([...dayTasks, ...workBusy(profile, date, cal)], date, tz, minutes, profile, new Date(), task.id);

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Închide" />
      <View style={styles.wrap} pointerEvents="box-none">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <View style={styles.grabber} />
          <T v="heading">Mută</T>
          <T v="label" style={{ marginBottom: space.md }} numberOfLines={1}>{task.title} · {formatDuration(minutes)}</T>
          {task.fixed ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>Activitate fixă — o muți doar pentru că alegi tu asta.</T> : null}
          {task.start ? (
            <View style={styles.row}>
              {[-30, -15, 15, 30, 60].map((d) => (
                <Pressable key={d} onPress={() => shift(d)} accessibilityRole="button" accessibilityLabel={`${d > 0 ? 'Mai târziu' : 'Mai devreme'} cu ${Math.abs(d)} minute`} style={styles.chip}>
                  <T v="label" style={{ color: colors.ink }}>{d > 0 ? '+' : '−'}{formatDuration(Math.abs(d))}</T>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.row}>
            {free ? (
              <Pressable onPress={() => go(() => moveTask(store, task, date, free, tz), `Mutat la ${free}.`)} accessibilityRole="button" style={styles.chip}>
                <T v="label" style={{ color: colors.ink }}>Primul interval liber · {free}</T>
              </Pressable>
            ) : null}
            <Pressable onPress={() => go(() => moveToDate(store, task, addDays(date, 1), tz), `Mutat pe ${longDate(addDays(date, 1))}.`)} accessibilityRole="button" style={styles.chip}>
              <T v="label" style={{ color: colors.ink }}>{date === toLocalDate(new Date(), tz) ? 'Mâine' : 'Ziua următoare'}{task.start ? ', aceeași oră' : ''}</T>
            </Pressable>
            <Pressable onPress={() => setPickDate(!pickDate)} accessibilityRole="button" accessibilityState={{ expanded: pickDate }} style={[styles.chip, pickDate && { borderColor: colors.primary }]}>
              <T v="label" style={{ color: colors.ink }}>Altă dată</T>
            </Pressable>
          </View>
          {pickDate ? <CalendarPicker value={date} onChange={(d) => (d === date ? setPickDate(false) : go(() => moveToDate(store, task, d, tz), `Mutat pe ${longDate(d)}.`))} /> : null}
          <T v="meta" style={{ marginTop: space.lg, marginBottom: space.sm }}>Altă oră</T>
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <View style={{ flex: 1 }}><TimeField value={time} onChange={setTime} label="Ora nouă" /></View>
            <Button label="Mută" disabled={!time} onPress={() => time && go(() => moveTask(store, task, date, time, tz), `Mutat la ${time}.`)} />
          </View>
          <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Termenul-limită nu se schimbă când muți activitatea.</T>
        </View>
      </View>
    </Modal>
  );
}

/** Bara cronometrului activ, vizibilă pe toate ecranele. */
export function FocusBar({ notify }: { notify: Notify }) {
  const store = useStore();
  const sessions = useCollection('focusSessions');
  const s = activeSession(sessions);
  const task = s ? store.get('tasks', s.taskId) : undefined;
  const [now, setNow] = useState(() => new Date());
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!s || s.pausedAt) return;
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [s]);
  if (!s) return null;
  const ms = elapsedMs(s, now);
  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      const e = (await fn()) as ActionLogEntry | undefined;
      if (msg) notify(msg, e?.id);
    } catch (err) {
      notify((err as Error).message);
    }
  };

  return (
    <View style={styles.barWrap} pointerEvents="box-none">
      <View style={styles.bar} accessibilityLabel={`Cronometru ${task?.title ?? ''}, ${formatClock(ms)}${s.pausedAt ? ', pe pauză' : ''}`}>
        <Timer size={18} color={colors.onPrimary} strokeWidth={1.6} />
        <View style={{ flex: 1 }}>
          <T numberOfLines={1} style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.onPrimary }}>{task?.title ?? 'Activitate'}</T>
          <T style={{ ...lining, fontFamily: fonts.serifItalic, fontSize: 20, lineHeight: 22, color: colors.onPrimary }}>{formatClock(ms)}{s.pausedAt ? ' · pauză' : ''}</T>
        </View>
        {asking ? (
          <>
            <Pressable onPress={() => { setAsking(false); run(() => stopFocus(store, s, true), 'Finalizat. Timpul a fost salvat.'); }} style={styles.barBtnText} accessibilityRole="button">
              <T style={styles.barLabel}>Am terminat</T>
            </Pressable>
            <Pressable onPress={() => { setAsking(false); run(() => stopFocus(store, s, false), 'Oprit. Timpul a fost salvat.'); }} style={styles.barBtnText} accessibilityRole="button">
              <T style={styles.barLabel}>Continui altă dată</T>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              onPress={() => run(() => (s.pausedAt ? resumeFocus(store, s) : pauseFocus(store, s)) as Promise<unknown>)}
              accessibilityRole="button"
              accessibilityLabel={s.pausedAt ? 'Reia' : 'Pauză'}
              style={styles.barBtn}
            >
              {s.pausedAt ? <Play size={18} color={colors.onPrimary} strokeWidth={1.8} /> : <Pause size={18} color={colors.onPrimary} strokeWidth={1.8} />}
            </Pressable>
            <Pressable onPress={() => setAsking(true)} accessibilityRole="button" accessibilityLabel="Oprește" style={styles.barBtn}>
              <Square size={16} color={colors.onPrimary} strokeWidth={1.8} />
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(57,61,53,0.28)' },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surfaceRaised, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.xl, paddingTop: space.sm, width: '100%', maxWidth: maxContentWidth + 48, alignSelf: 'center' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.divider, marginBottom: space.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  chip: { minHeight: 42, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider, justifyContent: 'center' },
  barWrap: { position: 'absolute', left: 0, right: 0, bottom: 92, alignItems: 'center', paddingHorizontal: space.lg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.primary, borderRadius: radius.md, paddingLeft: space.md, paddingRight: 4, paddingVertical: 6, width: '100%', maxWidth: maxContentWidth, marginRight: 72 },
  barBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  barBtnText: { minHeight: 44, paddingHorizontal: space.sm, justifyContent: 'center' },
  barLabel: { fontFamily: fonts.sansSemi, fontSize: 13, color: colors.onPrimary },
});
