/**
 * Milo — etapa 0: identitatea și starea reală a agentului.
 * Nu simulăm răspunsuri: conversația cu AI se activează în etapa 2.
 */
import { View } from 'react-native';
import { MiloAvatar, type MiloMood } from '@/ui/brand';
import { EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { colors, space } from '@/ui/theme';

const MOODS: { mood: MiloMood; label: string }[] = [
  { mood: 'relaxed', label: 'relaxat' },
  { mood: 'focused', label: 'concentrat' },
  { mood: 'happy', label: 'bucuros' },
  { mood: 'listening', label: 'ascultă' },
  { mood: 'thinking', label: 'gândește' },
  { mood: 'worried', label: 'îngrijorat' },
];

export default function MiloScreen() {
  return (
    <Screen>
      <EditorialHeader title="Milo." />
      <View style={{ alignItems: 'center', marginVertical: space.xl }}>
        <MiloAvatar size={132} mood="relaxed" />
        <T v="heading" style={{ marginTop: space.lg, textAlign: 'center' }}>Încă nu sunt conectat.</T>
        <T v="label" style={{ textAlign: 'center', marginTop: space.sm, maxWidth: 320 }}>
          Mă activez în etapa 2, cu acțiuni reale în planner, confirmări și undo. Până atunci nu inventez răspunsuri.
        </T>
      </View>

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.md }}>Expresii (direcție vizuală)</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.lg }}>
        {MOODS.map((m) => (
          <View key={m.mood} style={{ width: '30%', alignItems: 'center', gap: 6 }}>
            <MiloAvatar size={56} mood={m.mood} animated={false} />
            <T v="label" style={{ color: colors.ink }}>{m.label}</T>
          </View>
        ))}
      </View>
      <StatusNote>Animația de „respirație” se oprește automat dacă ai activat „Reducere mișcare” în setările iPhone-ului.</StatusNote>
    </Screen>
  );
}
