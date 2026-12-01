/**
 * Identitate: logo „ora.” și avatarul lui Milo (hibrid Friendly + Abstract).
 * Avatarul este o direcție vizuală, nu asset final. Animația de „respirație”
 * se oprește când sistemul cere Reduce Motion.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';
import { T } from './components';
import { colors, fonts } from './theme';

export function Logo({ size = 40, color = colors.ink, descriptor = false }: { size?: number; color?: string; descriptor?: boolean }) {
  return (
    <View accessible accessibilityLabel="Ora Planning">
      <T style={{ fontFamily: fonts.serifItalic, fontSize: size, lineHeight: size * 1.1, color }}>ora.</T>
      {descriptor ? (
        <T v="meta" style={{ letterSpacing: size * 0.12, color, marginTop: 2 }}>PLANNING</T>
      ) : null}
    </View>
  );
}

export type MiloMood = 'relaxed' | 'focused' | 'happy' | 'listening' | 'thinking' | 'worried';

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

/** Ochii și „gura” minimaliste pentru fiecare expresie. */
function Face({ mood }: { mood: MiloMood }) {
  const eyeY = mood === 'thinking' ? 44 : 46;
  const eyes =
    mood === 'happy' ? (
      <>
        <Path d="M34 47 q4 -5 8 0" stroke={colors.ink} strokeWidth={2.6} strokeLinecap="round" fill="none" />
        <Path d="M58 47 q4 -5 8 0" stroke={colors.ink} strokeWidth={2.6} strokeLinecap="round" fill="none" />
      </>
    ) : mood === 'focused' ? (
      <>
        <Ellipse cx={38} cy={eyeY} rx={3.6} ry={2.4} fill={colors.ink} />
        <Ellipse cx={62} cy={eyeY} rx={3.6} ry={2.4} fill={colors.ink} />
      </>
    ) : (
      <>
        <Ellipse cx={mood === 'thinking' ? 40 : 38} cy={eyeY} rx={3.4} ry={mood === 'listening' ? 4.6 : 4} fill={colors.ink} />
        <Ellipse cx={mood === 'thinking' ? 64 : 62} cy={eyeY} rx={3.4} ry={mood === 'listening' ? 4.6 : 4} fill={colors.ink} />
      </>
    );
  const mouth =
    mood === 'worried' ? (
      <Path d="M44 62 q6 -4 12 0" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" fill="none" />
    ) : mood === 'happy' ? (
      <Path d="M42 58 q8 8 16 0" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" fill="none" />
    ) : mood === 'relaxed' ? (
      <Path d="M45 59 q5 4 10 0" stroke={colors.ink} strokeWidth={2} strokeLinecap="round" fill="none" />
    ) : null;
  return (
    <>
      {eyes}
      {mouth}
    </>
  );
}

export function MiloAvatar({ size = 64, mood = 'relaxed', animated = true, simplified = false }: {
  size?: number;
  mood?: MiloMood;
  animated?: boolean;
  simplified?: boolean;
}) {
  const reduce = useReduceMotion();
  const breath = useRef(new Animated.Value(0)).current;
  // id unic per avatar: pe web, gradientele cu același id se pot „pierde” dacă primul e ascuns
  const gradId = `miloBody${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  useEffect(() => {
    if (!animated || reduce) {
      breath.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: mood === 'listening' ? 700 : 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(breath, { toValue: 0, duration: mood === 'listening' ? 700 : 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [animated, reduce, mood, breath]);

  const scale = breath.interpolate({ inputRange: [0, 1], outputRange: [1, mood === 'listening' ? 1.06 : 1.035] });

  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Milo, ${moodLabel[mood]}`}
      style={{ width: size, height: size, transform: [{ scale }] }}
    >
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id={gradId} cx="38%" cy="32%" r="75%">
            <Stop offset="0" stopColor="#D9E0CC" />
            <Stop offset="0.55" stopColor={colors.sage} />
            <Stop offset="1" stopColor={colors.primary} />
          </RadialGradient>
        </Defs>
        {/* formă organică, ușor asimetrică */}
        <Path
          d="M50 6 C74 6 94 24 94 50 C94 75 75 94 50 94 C25 94 7 76 7 51 C7 26 26 6 50 6 Z"
          fill={`url(#${gradId})`}
        />
        {!simplified ? <Circle cx={34} cy={28} r={9} fill="#FFFFFF" opacity={0.18} /> : null}
        <Face mood={mood} />
      </Svg>
    </Animated.View>
  );
}

const moodLabel: Record<MiloMood, string> = {
  relaxed: 'relaxat',
  focused: 'concentrat',
  happy: 'bucuros',
  listening: 'ascultă',
  thinking: 'se gândește',
  worried: 'îngrijorat',
};
