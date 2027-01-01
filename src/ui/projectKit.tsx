/** Piese comune pentru Projects: bifă, rând de sarcină, adăugare rapidă, secțiune extensibilă. */
import { CalendarDays, Check, ChevronDown, ChevronUp, Circle, Plus } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import { blockersFor, daysBetween, plannedDate, toggleSubtask } from '@/domain/projects';
import { addDays, formatDuration, toLocalDate } from '@/domain/time';
import type { LocalDate, Milestone, Task } from '@/domain/types';
import { T } from './components';
import { hhmm, longDate, monthName, parts } from './format';
import { Input, kitStyles } from './kit';
import { useTaskSheet } from './TaskSheet';
import { colors, fonts, hairline, lining, radius, space } from './theme';

/** Rulează o operație și arată mesajul cu „Anulează”. */
export function useRun() {
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<ActionLogEntry | unknown> | null, msg?: string) => {
    try {
      const r = await fn();
      if (msg) notify(msg, r && typeof r === 'object' && 'changes' in r ? (r as ActionLogEntry).id : undefined);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
}

/** „1 sarcină”, „3 sarcini”, „20 de sarcini” */
export function count(n: number, one: string, many: string) {
  if (n === 1) return `1 ${one}`;
  const r = n % 100;
  return `${n} ${n !== 0 && (r === 0 || r >= 20) ? 'de ' : ''}${many}`;
}

export function dayLabel(d: LocalDate, today: LocalDate) {
  if (d === today) return 'azi';
  if (d === addDays(today, 1)) return 'mâine';
  if (d === addDays(today, -1)) return 'ieri';
  const p = parts(d);
  return p.y === parts(today).y ? `${p.d} ${monthName(p.m)}` : longDate(d);
}

export function countdown(deadline: LocalDate, today: LocalDate) {
  const n = daysBetween(today, deadline);
  if (n === 0) return 'termenul e azi';
  if (n === 1) return 'mai e o zi';
  return n > 0 ? `mai sunt ${count(n, 'zi', 'zile')}` : `termenul a trecut acum ${n === -1 ? 'o zi' : count(-n, 'zi', 'zile')}`;
}

export const lei = (minor: number) => `${new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format(minor / 100)} lei`;

/** „1.250,50” sau „1250.5” → bani (minor); null = gol; NaN = greșit */
export function parseLei(v: string): number | null {
  const s = v.replace(/\s|lei|ron/gi, '');
  if (!s) return null;
  const plain = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  return /^\d+(\.\d+)?$/.test(plain) ? Math.round(Number(plain) * 100) : NaN;
}
export const leiInput = (minor: number | null | undefined) => (minor == null ? '' : String(minor / 100).replace('.', ','));

export function CheckButton({ done, label, onPress }: { done: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={label} style={s.check}>
      {done ? <View style={s.checked}><Check size={14} color={colors.onPrimary} strokeWidth={2.4} /></View> : <Circle size={22} color={colors.faint} strokeWidth={1.4} />}
    </Pressable>
  );
}

/** Zi, termen, durată: o singură linie, doar ce există. */
export function taskMeta(t: Task, tz: string, today: LocalDate, quiet = false) {
  const plan = plannedDate(t, tz);
  const due = t.deadline ? toLocalDate(t.deadline, tz) : null;
  const done = t.status === 'done';
  const late = !done && !quiet && t.kind === 'task' && ((due && due < today) || (plan && plan < today));
  const bits = [
    plan ? `${dayLabel(plan, today)}${t.start ? `, ${hhmm(t.start, tz)}` : ''}` : null,
    due && !done ? `termen ${dayLabel(due, today)}` : null,
    t.estimatedMinutes && !done ? formatDuration(t.estimatedMinutes) : null,
    !done && t.priority === 'high' ? 'prioritate mare' : null,
  ].filter((x): x is string => !!x);
  return { plan, bits, late: !!late };
}

export function TaskRow({ t, all, milestones, tz, today, quiet, onOpen, onPlan, trailing }: {
  t: Task; all: Task[]; milestones: Milestone[]; tz: string; today: LocalDate; quiet: boolean; onOpen: () => void; onPlan: () => void; trailing?: ReactNode;
}) {
  const store = useStore();
  const sheet = useTaskSheet();
  const run = useRun();
  const [open, setOpen] = useState(false);
  const done = t.status === 'done';
  const meta = taskMeta(t, tz, today, quiet);
  const subs = t.checklist ?? [];
  const waits = done ? [] : blockersFor(t, all, milestones);
  return (
    <View style={s.task}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {t.kind === 'event'
          ? <View style={s.check}><CalendarDays size={19} color={colors.faint} strokeWidth={1.4} /></View>
          : <CheckButton done={done} label={t.title} onPress={() => sheet.complete(t)} />}
        <Pressable style={s.taskBody} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${t.title}. ${meta.bits.join(', ')}`} accessibilityHint="Deschide sarcina">
          <T v="body" style={done ? { color: colors.muted, textDecorationLine: 'line-through' } : undefined}>{t.title}</T>
          {meta.bits.length ? <T v="label" style={[lining, { fontSize: 13 }, meta.late && { color: colors.warning }]}>{meta.bits.join(' · ')}</T> : null}
          {waits.length ? <T v="label" style={{ fontSize: 13 }}>după „{waits[0].title}”{waits.length > 1 ? ` și încă ${waits.length - 1}` : ''}</T> : null}
        </Pressable>
        {trailing ?? (!done && !meta.plan && t.kind === 'task' ? (
          <Pressable onPress={onPlan} accessibilityRole="button" accessibilityLabel={`Planifică ${t.title}`} style={[kitStyles.iconBtn, { marginRight: -12 }]}>
            <CalendarDays size={18} color={colors.muted} strokeWidth={1.4} />
          </Pressable>
        ) : null)}
      </View>
      {subs.length ? (
        <View style={{ marginLeft: 44 }}>
          <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={s.subToggle}>
            <T v="label" style={[lining, { fontSize: 13 }]}>{subs.filter((c) => c.done).length} din {count(subs.length, 'subtask', 'subtaskuri')}</T>
            {open ? <ChevronUp size={14} color={colors.muted} /> : <ChevronDown size={14} color={colors.muted} />}
          </Pressable>
          {open ? subs.map((c) => (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', marginLeft: -12 }}>
              <CheckButton done={c.done} label={c.text} onPress={() => run(() => toggleSubtask(store, store.get('tasks', t.id)!, c.id))} />
              <T v="label" style={{ flex: 1, color: c.done ? colors.muted : colors.ink, textDecorationLine: c.done ? 'line-through' : 'none' }}>{c.text}</T>
            </View>
          )) : null}
        </View>
      ) : null}
    </View>
  );
}

/** „+ Adaugă…” care devine câmp la atingere; după Enter rămâne deschis pentru următorul titlu. */
export function QuickAdd({ label, placeholder, onAdd, startOpen = false, maxLength = 200 }: { label: string; placeholder: string; onAdd: (title: string) => Promise<boolean>; startOpen?: boolean; maxLength?: number }) {
  const [open, setOpen] = useState(startOpen);
  const [v, setV] = useState('');
  const submit = async () => {
    const t = v.trim();
    if (!t) return;
    setV('');
    if (!(await onAdd(t))) setV(t);
  };
  if (!open) {
    return (
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={s.addRow}>
        <View style={s.check}><Plus size={18} color={colors.primary} strokeWidth={1.6} /></View>
        <T v="body" style={{ color: colors.primary, fontFamily: fonts.sansMedium, fontSize: 15 }}>{label}</T>
      </Pressable>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
      <View style={{ flex: 1 }}>
        <Input value={v} onChangeText={setV} placeholder={placeholder} maxLength={maxLength} autoFocus onSubmitEditing={submit} blurOnSubmit={false} returnKeyType="done" onBlur={() => { if (!v.trim()) setOpen(false); }} accessibilityLabel={placeholder} />
      </View>
      {v.trim() ? <Pressable onPress={submit} accessibilityRole="button" style={s.addBtn}><T v="button" style={{ color: colors.onPrimary }}>Adaugă</T></Pressable> : null}
    </View>
  );
}

/** Secțiune compactă: titlu serif, rezumat în dreapta, conținut la cerere. */
export function Fold({ title, summary, open, onToggle, children }: { title: string; summary?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <View style={s.fold}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={summary ? `${title}, ${summary}` : title} style={s.foldHead}>
        <T v="heading" style={{ fontSize: 23, lineHeight: 28, flexShrink: 0 }}>{title}</T>
        <T v="label" style={[lining, { flex: 1, textAlign: 'right', fontSize: 13 }]} numberOfLines={1}>{summary}</T>
        {open ? <ChevronUp size={18} color={colors.muted} strokeWidth={1.5} /> : <ChevronDown size={18} color={colors.muted} strokeWidth={1.5} />}
      </Pressable>
      {open ? <View style={{ paddingBottom: space.lg }}>{children}</View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  check: { width: 44, height: 44, marginLeft: -11, marginRight: 1, alignItems: 'center', justifyContent: 'center' },
  checked: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  task: { borderBottomWidth: hairline, borderBottomColor: colors.divider, paddingVertical: 4 },
  taskBody: { flex: 1, minHeight: 44, justifyContent: 'center', paddingVertical: 6 },
  subToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, marginTop: -6, marginLeft: -10 },
  addRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  addBtn: { minHeight: 46, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: colors.primary, justifyContent: 'center' },
  fold: { borderTopWidth: hairline, borderTopColor: colors.divider },
  foldHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60 },
});
