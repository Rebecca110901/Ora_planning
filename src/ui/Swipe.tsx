/**
 * Swipe orizontal: dreapta = finalizat, stânga = amânare. Se activează doar la mișcare
 * clar orizontală, ca să nu încurce derularea verticală. Toate acțiunile au și alternative
 * prin butoane (bottom sheet) și prin acțiunile VoiceOver.
 */
import { CalendarArrowUp, Check } from 'lucide-react-native';
import { useRef, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius } from './theme';

const TRIGGER = 72;

export function Swipe({ children, onSwipeRight, onSwipeLeft, style, fill }: {
  children: ReactNode;
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Umple containerul (pentru blocurile din timeline). */
  fill?: boolean;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const cb = useRef({ onSwipeRight, onSwipeLeft });
  cb.current = { onSwipeRight, onSwipeLeft };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        const allowR = !!cb.current.onSwipeRight;
        const allowL = !!cb.current.onSwipeLeft;
        const dx = g.dx > 0 ? (allowR ? g.dx : g.dx * 0.15) : allowL ? g.dx : g.dx * 0.15;
        x.setValue(Math.max(-140, Math.min(140, dx)));
      },
      onPanResponderRelease: (_e, g) => {
        if (g.dx > TRIGGER && cb.current.onSwipeRight) cb.current.onSwipeRight();
        else if (g.dx < -TRIGGER && cb.current.onSwipeLeft) cb.current.onSwipeLeft();
        Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: false }).start(),
    }),
  ).current;

  const leftOpacity = x.interpolate({ inputRange: [0, TRIGGER], outputRange: [0, 1], extrapolate: 'clamp' });
  const rightOpacity = x.interpolate({ inputRange: [-TRIGGER, 0], outputRange: [1, 0], extrapolate: 'clamp' });

  return (
    <View style={[fill && { flex: 1 }, style]}>
      {onSwipeRight ? (
        <Animated.View pointerEvents="none" style={[styles.under, { backgroundColor: colors.sage, opacity: leftOpacity, alignItems: 'flex-start' }]}>
          <Check size={20} color={colors.onPrimary} strokeWidth={2} />
        </Animated.View>
      ) : null}
      {onSwipeLeft ? (
        <Animated.View pointerEvents="none" style={[styles.under, { backgroundColor: colors.warmGold, opacity: rightOpacity, alignItems: 'flex-end' }]}>
          <CalendarArrowUp size={20} color={colors.onPrimary} strokeWidth={1.8} />
        </Animated.View>
      ) : null}
      <Animated.View style={[fill && { flex: 1 }, { transform: [{ translateX: x }], backgroundColor: fill ? undefined : colors.surface }]} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  under: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.sm, justifyContent: 'center', paddingHorizontal: 14 },
});
