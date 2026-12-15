/**
 * „A little overlap.” — apare când adaugi, muți sau editezi o activitate care se suprapune cu alta.
 * Alegerea se memorează (nu te mai întreb pentru aceeași pereche). La activitățile recurente
 * poți alege: doar în ziua aceasta sau toate aparițiile viitoare.
 */
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Blend, CalendarClock, PanelTopOpen, TriangleAlert } from 'lucide-react-native';
import { useStore } from '@/data/StoreProvider';
import { containerOf, findLink, setRelation, type RelationScope } from '@/domain/parallel';
import { formatDuration } from '@/domain/time';
import type { LocalDate, OverlapMode, Task } from '@/domain/types';
import { T } from './components';
import { hhmm } from './format';
import { colors, fonts, maxContentWidth, radius, space } from './theme';

export interface OverlapRequest { a: Task; b: Task; date: LocalDate }

export function OverlapSheet({ req, tz, remaining, onClose, onReschedule, notify }: {
  req: OverlapRequest;
  tz: string;
  /** câte alte suprapuneri mai urmează după aceasta */
  remaining: number;
  onClose: () => void;
  onReschedule: (t: Task) => void;
  notify: (message: string, undoActionId?: string) => void;
}) {
  const store = useStore();
  const insets = useSafeAreaInsets();
  const { a, b, date } = req;
  const recurring = !!(a.recurrenceId || b.recurrenceId);
  const existing = findLink(a, b, date, store.all('overlapLinks'));
  const [scope, setScope] = useState<RelationScope>(existing && !existing.date ? 'series' : 'day');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const container = containerOf(a, b);
  // la intervale identice, activitatea deja existentă rămâne principală
  const primary = container && containerOf(b, a)?.id === b.id ? b : container;
  const inner = primary ? (primary.id === a.id ? b : a) : null;
  const iv = (t: Task) => `${hhmm(t.start!, tz)}–${hhmm(t.end!, tz)}`;
  const overlap = Math.round((Math.min(Date.parse(a.end!), Date.parse(b.end!)) - Math.max(Date.parse(a.start!), Date.parse(b.start!))) / 60000);

  const choose = async (mode: OverlapMode) => {
    setBusy(true);
    setError(null);
    try {
      const e = await setRelation(store, a, b, mode, scope, date, mode === 'nested' ? primary : null);
      const where = recurring ? (scope === 'series' ? ' Se aplică și aparițiilor viitoare.' : ' Doar pentru ziua aceasta.') : '';
      notify(mode === 'parallel' ? `În paralel.${where}` : mode === 'nested' ? `„${inner!.title}” e acum în „${primary!.title}”.${where}` : `Conflictul rămâne marcat.${where}`, e.id);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Mai târziu" />
      <View style={styles.wrap} pointerEvents="box-none">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <View style={styles.grabber} />
          <T style={styles.title} accessibilityRole="header">A little overlap.</T>
          <T v="label" style={styles.lead}>
            „{a.title}” ({iv(a)}) și „{b.title}” ({iv(b)}) se suprapun {formatDuration(overlap)}.
          </T>

          {recurring ? (
            <View style={styles.segmented} accessibilityRole="tablist">
              {([['day', 'Doar în ziua aceasta'], ['series', 'Toate aparițiile viitoare']] as const).map(([v, label]) => {
                const on = scope === v;
                return (
                  <Pressable key={v} onPress={() => setScope(v)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[styles.seg, on && styles.segOn]}>
                    <T v="label" style={{ color: on ? colors.ink : colors.muted, fontFamily: on ? fonts.sansSemi : fonts.sans, fontSize: 13 }}>{label}</T>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <Option
            icon={<Blend size={20} color={colors.primary} strokeWidth={1.5} />}
            title="În paralel"
            hint="Pot realiza ambele activități simultan."
            selected={existing?.mode === 'parallel'}
            disabled={busy}
            onPress={() => choose('parallel')}
          />
          <Option
            icon={<PanelTopOpen size={20} color={primary ? colors.primary : colors.faint} strokeWidth={1.5} />}
            title="În interiorul activității"
            hint={primary && inner ? `„${inner.title}” apare în cardul „${primary.title}”, la ora ei.` : 'Intervalele nu permit: una trebuie să încapă complet în cealaltă.'}
            selected={existing?.mode === 'nested'}
            disabled={busy || !primary}
            onPress={() => choose('nested')}
          />
          <Option
            icon={<TriangleAlert size={20} color={colors.warning} strokeWidth={1.5} />}
            title="Păstrează conflictul"
            hint="Rămâne marcat, dar nu te mai întreb."
            selected={existing?.mode === 'conflict'}
            disabled={busy}
            onPress={() => choose('conflict')}
          />
          <Option
            icon={<CalendarClock size={20} color={colors.ink} strokeWidth={1.5} />}
            title="Replanifică"
            hint={`Alege altă oră pentru „${a.title}”.`}
            disabled={busy}
            onPress={() => { onClose(); onReschedule(a); }}
          />

          {error ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }} accessibilityLiveRegion="polite">{error}</T> : null}
          <Pressable onPress={onClose} accessibilityRole="button" style={styles.later}>
            <T v="label" style={{ color: colors.muted }}>{remaining ? `Mai târziu · încă ${remaining}` : 'Mai târziu'}</T>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function Option({ icon, title, hint, onPress, disabled, selected }: { icon: React.ReactNode; title: string; hint: string; onPress: () => void; disabled?: boolean; selected?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      accessibilityHint={hint}
      style={({ pressed }) => [styles.option, selected && styles.optionOn, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
    >
      <View style={styles.optIcon}>{icon}</View>
      <View style={{ flex: 1 }}>
        <T style={styles.optTitle}>{title}</T>
        <T v="label" style={{ fontSize: 13, lineHeight: 17 }}>{hint}</T>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(57,61,53,0.28)' },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surfaceRaised, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    paddingHorizontal: space.xl, paddingTop: space.sm, width: '100%', maxWidth: maxContentWidth + 48, alignSelf: 'center',
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.divider, marginBottom: space.md },
  title: { fontFamily: fonts.serifItalic, fontSize: 30, lineHeight: 34, color: colors.ink },
  lead: { marginTop: space.xs, marginBottom: space.md, fontSize: 14, lineHeight: 20 },
  segmented: { flexDirection: 'row', backgroundColor: '#EFEBDF', borderRadius: radius.pill, padding: 3, marginBottom: space.md },
  seg: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, paddingHorizontal: 6 },
  segOn: { backgroundColor: colors.surfaceRaised },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colors.surface, marginBottom: space.sm, borderWidth: 1, borderColor: 'transparent' },
  optionOn: { borderColor: colors.primary },
  optIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#EFEBDF', alignItems: 'center', justifyContent: 'center' },
  optTitle: { fontFamily: fonts.serifItalic, fontSize: 19, lineHeight: 23, color: colors.ink },
  later: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: space.lg },
});
