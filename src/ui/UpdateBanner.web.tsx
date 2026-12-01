/**
 * Verifică periodic dacă pe server e publicată o versiune nouă și oferă reîncărcarea.
 * Datele rămân pe dispozitiv; reîncărcarea schimbă doar codul aplicației.
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from './components';
import { colors, fonts, maxContentWidth, radius, space } from './theme';

const CURRENT = process.env.EXPO_PUBLIC_BUILD_ID;

export function UpdateBanner() {
  const [available, setAvailable] = useState(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!CURRENT) return;
    let stopped = false;
    const check = async () => {
      try {
        const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) return;
        const { id } = (await r.json()) as { id?: string };
        if (!stopped && id && id !== CURRENT) setAvailable(true);
      } catch {
        // offline: încercăm din nou mai târziu
      }
    };
    check();
    const iv = setInterval(check, 5 * 60 * 1000);
    const onVis = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  if (!available) return null;
  return (
    <View style={[styles.wrap, { top: insets.top + 8 }]} pointerEvents="box-none">
      <View style={styles.banner} accessibilityLiveRegion="polite">
        <T style={styles.text}>Versiune nouă disponibilă</T>
        <Pressable onPress={() => window.location.reload()} accessibilityRole="button" style={styles.btn}>
          <T style={[styles.text, { fontFamily: fonts.sansSemi }]}>Actualizează</T>
        </Pressable>
        <Pressable onPress={() => setAvailable(false)} accessibilityRole="button" accessibilityLabel="Mai târziu" style={styles.btn}>
          <T style={[styles.text, { opacity: 0.7 }]}>Mai târziu</T>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: space.lg },
  banner: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.ink, borderRadius: radius.md, paddingLeft: space.lg, width: '100%', maxWidth: maxContentWidth },
  text: { fontFamily: fonts.sans, fontSize: 14, color: colors.onPrimary },
  btn: { minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center' },
});
