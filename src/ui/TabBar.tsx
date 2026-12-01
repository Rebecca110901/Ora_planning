/**
 * Navigarea inferioară: Today | Planner | Milo | My Life | Insights.
 * Milo este central, accentuat discret prin avatar.
 */
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { BarChart3, CalendarDays, House, LayoutGrid } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MiloAvatar } from './brand';
import { T } from './components';
import { colors, fonts, hairline, maxContentWidth } from './theme';

const ICONS: Record<string, (c: string) => React.ReactNode> = {
  index: (c) => <House size={24} color={c} strokeWidth={1.5} />,
  planner: (c) => <CalendarDays size={24} color={c} strokeWidth={1.5} />,
  life: (c) => <LayoutGrid size={24} color={c} strokeWidth={1.5} />,
  insights: (c) => <BarChart3 size={24} color={c} strokeWidth={1.5} />,
};

export function TabBar({ state, descriptors, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={styles.inner}>
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const { options } = descriptors[route.key];
          const label = (options.title ?? route.name) as string;
          const color = focused ? colors.ink : colors.muted;
          const onPress = () => {
            if (!focused) navigateToTab(route.key);
          };
          const isMilo = route.name === 'milo';
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              style={styles.item}
            >
              {isMilo ? (
                <View style={[styles.miloRing, focused && { borderColor: colors.primary }]}>
                  <MiloAvatar size={46} simplified animated={focused} mood={focused ? 'happy' : 'relaxed'} />
                </View>
              ) : (
                ICONS[route.name]?.(color)
              )}
              <T
                v="label"
                style={{ color, fontSize: 12, marginTop: isMilo ? 2 : 4, fontFamily: focused ? fonts.sansSemi : fonts.sans }}
              >
                {label}
              </T>
              {focused && !isMilo ? <View style={styles.underline} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.surface, borderTopWidth: hairline, borderTopColor: colors.divider, paddingTop: 8 },
  inner: { flexDirection: 'row', width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', alignItems: 'flex-end' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', minHeight: 52 },
  miloRing: { marginTop: -22, borderRadius: 40, padding: 3, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: colors.surface },
  underline: { position: 'absolute', bottom: -4, width: 28, height: 2, borderRadius: 1, backgroundColor: colors.primary },
});
