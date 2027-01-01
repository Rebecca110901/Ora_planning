/// <reference types="expo/types/metro-require" />
/** Ilustrația unui obicei și selectorul ei. Fișierele se găsesc după registru, fără listă scrisă de mână. */
import { Check } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { Image, type ImageSourcePropType, Pressable, StyleSheet, View } from 'react-native';
import { HABIT_ART, searchHabitArt } from '@/domain/habitArt';
import { T } from './components';
import { BottomSheet, Input } from './kit';
import { colors, fonts, hairline, radius, space } from './theme';

const files = require.context('../../assets/habits/illustrations', false, /\.png$/);
const found = new Set(files.keys());
const SRC = new Map(HABIT_ART.map((x) => [x.key, `./${x.image.split('/').pop()}`] as const).filter(([, f]) => found.has(f)).map(([k, f]) => [k, files(f) as ImageSourcePropType]));

/** Fără imagine (lipsă sau neîncărcată) apare `fallback`, iconița clasică. */
export function HabitPicture({ art, size, fallback }: { art: string | null; size: number; fallback: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  const src = art ? SRC.get(art) : undefined;
  if (!src || broken === art) return <>{fallback}</>;
  return <Image source={src} onError={() => setBroken(art)} resizeMode="contain" style={{ width: size, height: size }} accessible={false} />;
}

export function HabitArtPicker({ value, icon, onPick, onClose }: { value: string | null; icon: ReactNode; onPick: (key: string | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const list = searchHabitArt(q);
  const tile = (key: string | null, label: string, picture: ReactNode) => {
    const on = value === key;
    return (
      <Pressable key={key ?? 'icon'} onPress={() => onPick(key)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} style={({ pressed }) => [st.tile, pressed && { opacity: 0.6 }]}>
        <View style={[st.box, on && { borderColor: colors.primary }]}>
          <View style={st.picture}>{picture}</View>
          <T v="label" numberOfLines={2} style={{ fontSize: 12, lineHeight: 15, textAlign: 'center', color: on ? colors.ink : colors.muted, fontFamily: on ? fonts.sansMedium : fonts.sans }}>{label}</T>
          {on ? <View style={st.tick}><Check size={11} color={colors.onPrimary} strokeWidth={2.6} /></View> : null}
        </View>
      </Pressable>
    );
  };
  return (
    <BottomSheet title="Ilustrații" onClose={onClose}>
      <Input value={q} onChangeText={setQ} placeholder="Caută, ex. ceai, yoga" accessibilityLabel="Caută o ilustrație" autoCapitalize="none" />
      <View style={st.grid}>
        {!q.trim() ? tile(null, 'Iconiță', icon) : null}
        {list.map((x) => tile(x.key, x.label, <HabitPicture art={x.key} size={56} fallback={icon} />))}
      </View>
      {!list.length ? <T v="label" style={{ marginTop: space.md }}>Nicio ilustrație pentru „{q.trim()}”.</T> : null}
    </BottomSheet>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md, marginHorizontal: -3 },
  tile: { width: '33.333%', padding: 3 },
  box: { flex: 1, alignItems: 'center', paddingVertical: space.sm, paddingHorizontal: 4, borderRadius: radius.md, borderWidth: hairline, borderColor: 'transparent' },
  picture: { height: 60, justifyContent: 'center', marginBottom: 4 },
  tick: { position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
