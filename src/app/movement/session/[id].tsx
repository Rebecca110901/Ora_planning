/** Rezumatul salvat al unei sesiuni sau activități (și ecranul de după „Finish Workout”). */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Screen, T } from '@/ui/components';
import { BackButton } from '@/ui/kit';
import { useMovement } from '@/ui/movementKit';
import { SessionSummary } from '@/ui/movementSession';
import { colors, fonts, space } from '@/ui/theme';

export default function SessionScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const m = useMovement();
  const [gone, setGone] = useState(false);
  const w = m.d.workouts.find((x) => x.id === id && x.status === 'done');
  const back = () => (router.canGoBack() && fresh !== '1' ? router.back() : router.replace('/movement?tab=progress'));
  return (
    <Screen bottomInset={48}>
      <BackButton fallback="/movement" />
      {w ? <SessionSummary key={w.id} m={m} w={w} fresh={fresh === '1'} onDeleted={() => { setGone(true); back(); }} /> : gone ? null : (
        <View style={{ marginTop: space.xl }}>
          <T style={{ fontFamily: fonts.serifItalic, fontSize: 24, lineHeight: 30, color: colors.muted }}>Sesiunea nu mai e în istoric.</T>
          <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Button label="Înapoi la Movement" variant="ghost" onPress={() => router.replace('/movement')} /></View>
        </View>
      )}
    </Screen>
  );
}
