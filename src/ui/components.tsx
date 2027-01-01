/**
 * Componente de bază Editorial Warm Minimal: liste separate prin linii fine,
 * titluri serif, etichete sans, fără carduri decât unde gruparea ajută.
 */
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight } from 'lucide-react-native';
import { colors, fonts, hairline, hitSlop, maxContentWidth, radius, space, type } from './theme';

type TypeKey = keyof typeof type;

export function T({ v = 'body', style, ...rest }: TextProps & { v?: TypeKey; style?: StyleProp<TextStyle> }) {
  return <Text maxFontSizeMultiplier={1.6} {...rest} style={[type[v], style]} />;
}

/** Ecran cu fundal ivory, safe area, lățime maximă (iPad/desktop) și spațiu pentru tab bar. */
export function Screen({ children, scroll = true, bottomInset = 120 }: { children: ReactNode; scroll?: boolean; bottomInset?: number }) {
  const insets = useSafeAreaInsets();
  const inner = (
    <View style={[styles.inner, { paddingTop: insets.top + space.lg, paddingBottom: bottomInset }]}>{children}</View>
  );
  return (
    <View style={styles.screen}>
      {scroll ? <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>{inner}</ScrollView> : inner}
    </View>
  );
}

/** Antet editorial: supratitlu cu spațiere + titlu serif italic mare. */
export function EditorialHeader({ overline, title, right, compact, script, small }: { overline?: string; title: string; right?: ReactNode; compact?: boolean; script?: boolean; small?: boolean }) {
  return (
    <View style={[styles.header, compact && { marginBottom: space.md }]}>
      <View style={{ flex: 1 }}>
        {overline ? <T v="overline" style={{ marginBottom: space.xs }}>{overline}</T> : null}
        <T v="display" accessibilityRole="header" style={script ? { fontFamily: fonts.script, fontSize: 68, lineHeight: 76, marginTop: -4 } : small ? { fontSize: 38, lineHeight: 43 } : undefined}>{title}</T>
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

export function SectionTitle({ title, action, small }: { title: string; action?: ReactNode; small?: boolean }) {
  return (
    <View style={styles.sectionTitle}>
      <T v="heading" accessibilityRole="header" style={small ? { fontSize: 22, lineHeight: 26 } : undefined}>{title}</T>
      {action}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: hairline, backgroundColor: colors.divider }, style]} />;
}

/** Rând editorial de listă: icon discret, titlu serif, rezumat, chevron. */
export function ListRow({ icon, title, summary, onPress, accessibilityHint, trailing, compact }: {
  compact?: boolean;
  icon?: ReactNode;
  title: string;
  summary?: string;
  onPress?: () => void;
  accessibilityHint?: string;
  trailing?: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={summary ? `${title}. ${summary}` : title}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.row, compact && { minHeight: 56, paddingVertical: 7 }, pressed && { opacity: 0.6 }]}
    >
      {icon ? <View style={styles.rowIcon}>{icon}</View> : null}
      <View style={{ flex: 1 }}>
        <T v="itemTitle">{title}</T>
        {summary ? <T v="label" style={{ marginTop: compact ? 0 : 2 }} numberOfLines={2}>{summary}</T> : null}
      </View>
      {trailing ?? (onPress ? <ChevronRight size={18} color={colors.faint} strokeWidth={1.5} /> : null)}
    </Pressable>
  );
}

export function IconBubble({ children, tint }: { children: ReactNode; tint?: string }) {
  return <View style={[styles.bubble, tint ? { backgroundColor: tint } : null]}>{children}</View>;
}

/** Stare goală onestă: spune ce lipsește și ce se poate face. */
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <T v="itemTitle" style={{ textAlign: 'center' }}>{title}</T>
      {body ? <T v="label" style={{ textAlign: 'center', marginTop: space.sm }}>{body}</T> : null}
      {action ? <View style={{ marginTop: space.lg }}>{action}</View> : null}
    </View>
  );
}

export function Button({ label, onPress, variant = 'primary', disabled, accessibilityHint }: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  accessibilityHint?: string;
}) {
  const bg = variant === 'primary' ? colors.primary : 'transparent';
  const fg = variant === 'primary' ? colors.onPrimary : variant === 'danger' ? colors.warning : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: variant === 'primary' ? bg : colors.divider, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
      ]}
    >
      <T v="button" style={{ color: fg, fontFamily: fonts.sansSemi }}>{label}</T>
    </Pressable>
  );
}

/** Etichetă mică de categorie: punct colorat + nume (nu se bazează doar pe culoare). */
export function CategoryTag({ name, color }: { name: string; color: string }) {
  return (
    <View style={styles.tag}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <T v="label">{name}</T>
    </View>
  );
}

/** Notă de stare a unei funcții — transparență: ce e real și ce urmează. */
export function StatusNote({ children }: { children: ReactNode }) {
  return (
    <View style={styles.note}>
      <T v="label">{children}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  scrollContent: { flexGrow: 1 },
  inner: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', paddingHorizontal: space.xl },
  header: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: space.xl },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingTop: space.md },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: space.lg, marginBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingVertical: space.md, gap: space.lg, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  rowIcon: { width: 40, alignItems: 'center' },
  bubble: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3EDE3' },
  empty: { paddingVertical: space.xxxl, paddingHorizontal: space.xl, alignItems: 'center' },
  button: { minHeight: hitSlop, paddingHorizontal: space.xl, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: hairline },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  note: { marginTop: space.lg, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surfaceMilo },
});
