/**
 * Piese comune pentru ecranele modulelor (Projects, Goals, Habits, Notes…):
 * buton înapoi, foaie de jos, câmpuri, cipuri, bară de progres, selector de dată.
 */
import { router, type Href } from 'expo-router';
import { ChevronLeft, X } from 'lucide-react-native';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addDays } from '@/domain/time';
import { T } from './components';
import { longDate } from './format';
import { DateOverlay } from './pickers';
import { colors, fonts, hairline, maxContentWidth, radius, space } from './theme';

export function BackButton({ fallback = '/life' }: { fallback?: Href }) {
  return (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))} accessibilityRole="button" accessibilityLabel="Înapoi" style={styles.back}>
      <ChevronLeft size={26} color={colors.ink} strokeWidth={1.4} />
    </Pressable>
  );
}

export function BottomSheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Închide" accessibilityRole="button" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap} pointerEvents="box-none">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <T v="heading" style={{ flex: 1 }}>{title}</T>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Închide" style={styles.iconBtn}>
              <X size={22} color={colors.ink} strokeWidth={1.5} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.lg }}>{children}</ScrollView>
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Field({ label, error, hint, children }: { label: string; error?: string | null; hint?: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: space.lg }}>
      <T v="meta" style={{ marginBottom: space.sm }}>{label}</T>
      {children}
      {hint ? <T v="label" style={{ marginTop: 4, fontSize: 13 }}>{hint}</T> : null}
      {error ? <T v="label" style={{ color: colors.warning, marginTop: 4 }} accessibilityLiveRegion="polite">{error}</T> : null}
    </View>
  );
}

export function Input(props: TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }) {
  return <TextInput placeholderTextColor={colors.faint} maxFontSizeMultiplier={1.6} {...props} style={[styles.input, props.multiline && { minHeight: 88, textAlignVertical: 'top' }, props.style]} />;
}

export function Chip({ label, selected, onPress, dot, small }: { label: string; selected: boolean; onPress: () => void; dot?: string; small?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, small && { minHeight: 34, paddingHorizontal: space.sm }, selected && styles.chipOn]}>
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <T v="label" style={{ color: selected ? colors.onPrimary : colors.ink, fontSize: small ? 13 : 14 }}>{label}</T>
    </Pressable>
  );
}

export function Chips({ children }: { children: ReactNode }) {
  return <View style={styles.chips}>{children}</View>;
}

/** Bară de progres subțire; `value` null = fără date (afișată ca linie punctată). */
export function ProgressBar({ value, color = colors.primary, planned, height = 6, label }: { value: number | null; color?: string; planned?: number | null; height?: number; label?: string }) {
  const pct = value == null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={pct == null ? { text: 'fără date' } : { min: 0, max: 100, now: pct }}
      style={[styles.track, { height, borderRadius: height / 2 }, value == null && { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.divider, backgroundColor: 'transparent' }]}
    >
      {pct != null ? <View style={{ width: `${pct}%`, height: '100%', backgroundColor: color, borderRadius: height / 2 }} /> : null}
      {planned != null ? <View style={[styles.plannedMark, { left: `${Math.round(Math.min(1, Math.max(0, planned)) * 100)}%`, height: height + 8, top: -4 }]} /> : null}
    </View>
  );
}

/** Dată opțională: ‹ data › + „Fără dată”. Atingerea pe dată deschide calendarul nativ. */
export function DateField({ value, onChange, label, emptyLabel = 'Fără dată', defaultDate }: { value: string | null | undefined; onChange: (v: string | null) => void; label: string; emptyLabel?: string; defaultDate: string }) {
  if (!value) {
    return (
      <Chips>
        <Chip label={emptyLabel} selected onPress={() => undefined} />
        <Chip label="Alege data" selected={false} onPress={() => onChange(defaultDate)} />
      </Chips>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.stepper}>
        <Pressable onPress={() => onChange(addDays(value, -1))} accessibilityRole="button" accessibilityLabel={`${label}: o zi mai devreme`} style={styles.iconBtn}>
          <ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} />
        </Pressable>
        <DateOverlay value={value} onChange={onChange} label={label}>
          <T v="body" style={{ textAlign: 'center' }}>{longDate(value)}</T>
        </DateOverlay>
        <Pressable onPress={() => onChange(addDays(value, 1))} accessibilityRole="button" accessibilityLabel={`${label}: o zi mai târziu`} style={styles.iconBtn}>
          <ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} style={{ transform: [{ rotate: '180deg' }] }} />
        </Pressable>
      </View>
      <View style={{ alignSelf: 'flex-start' }}>
        <Chip label={emptyLabel} selected={false} small onPress={() => onChange(null)} />
      </View>
    </View>
  );
}

/** − valoare + (pentru ponderi, ținte mici). */
export function Stepper({ value, onChange, min = 0, max = 100, step = 1, label, suffix = '' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label: string; suffix?: string }) {
  return (
    <View style={[styles.stepper, { alignSelf: 'flex-start' }]}>
      <Pressable onPress={() => onChange(Math.max(min, value - step))} disabled={value <= min} accessibilityRole="button" accessibilityLabel={`Scade ${label}`} style={[styles.iconBtn, value <= min && { opacity: 0.3 }]}>
        <T v="heading" style={{ fontFamily: fonts.sans, fontSize: 22 }}>−</T>
      </Pressable>
      <T v="body" style={{ minWidth: 48, textAlign: 'center', fontFamily: fonts.sansSemi }} accessibilityLabel={`${label}: ${value}${suffix}`}>{value}{suffix}</T>
      <Pressable onPress={() => onChange(Math.min(max, value + step))} disabled={value >= max} accessibilityRole="button" accessibilityLabel={`Crește ${label}`} style={[styles.iconBtn, value >= max && { opacity: 0.3 }]}>
        <T v="heading" style={{ fontFamily: fonts.sans, fontSize: 22 }}>+</T>
      </Pressable>
    </View>
  );
}

/** Rânduri cu file (Overview / Roadmap / …), discrete, editoriale. */
export function Tabs({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: space.lg }} contentContainerStyle={{ gap: space.lg }} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[styles.tab, on && styles.tabOn]}>
            <T v="label" style={{ color: on ? colors.ink : colors.muted, fontFamily: on ? fonts.sansSemi : fonts.sans, fontSize: 15 }}>{o.label}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <View style={{ flex: 1 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <T v="title" style={{ fontSize: 30, lineHeight: 34 }}>{value}</T>
      <T v="meta" style={{ marginTop: 2 }}>{label}</T>
    </View>
  );
}

export const kitStyles = StyleSheet.create({
  box: { backgroundColor: colors.surfaceMilo, borderRadius: radius.md, padding: space.md, marginTop: space.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});

const styles = StyleSheet.create({
  back: { width: 44, height: 44, justifyContent: 'center' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(57,61,53,0.28)' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surfaceRaised, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    paddingHorizontal: space.xl, paddingTop: space.sm, maxHeight: '92%', width: '100%', maxWidth: maxContentWidth + 48, alignSelf: 'center',
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.divider, marginBottom: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  input: {
    fontFamily: fonts.sans, fontSize: 16, color: colors.ink, borderWidth: hairline, borderColor: colors.divider,
    borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: 12, backgroundColor: colors.surface,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dot: { width: 8, height: 8, borderRadius: 4 },
  track: { width: '100%', backgroundColor: '#ECE6DA', overflow: 'visible', position: 'relative' },
  plannedMark: { position: 'absolute', width: 2, backgroundColor: colors.ink, marginLeft: -1, opacity: 0.55 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, backgroundColor: colors.surface },
  tab: { paddingVertical: space.sm, borderBottomWidth: 2, borderBottomColor: 'transparent', minHeight: 40, justifyContent: 'center' },
  tabOn: { borderBottomColor: colors.ink },
});
