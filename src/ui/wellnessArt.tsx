/// <reference types="expo/types/metro-require" />
/** Miniaturile suplimentelor și carafa de apă din Wellness. */
import { Pill } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Image, type ImageSourcePropType, View } from 'react-native';
import { SUPPLEMENT_ART, supplementArt } from '@/domain/wellnessArt';
import type { Supplement } from '@/domain/types';
import { colors } from './theme';

const files = require.context('../../assets/wellness/illustrations', false, /\.png$/);
const found = new Set(files.keys());
const file = (name: string) => (found.has(`./${name}`) ? (files(`./${name}`) as ImageSourcePropType) : undefined);
const SRC = new Map(SUPPLEMENT_ART.map((x) => [x.key, file(x.image.split('/').pop()!)] as const));

/** Ilustrația produsului sau, fără asociere ori fișier, iconița generică. */
export function SupplementPicture({ s, size = 40, color = colors.faint }: { s: Pick<Supplement, 'name' | 'brand'>; size?: number; color?: string }) {
  const [broken, setBroken] = useState(false);
  const src = SRC.get(supplementArt(s) ?? '');
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} aria-hidden>
      {src && !broken ? <Image source={src} onError={() => setBroken(true)} resizeMode="contain" style={{ width: size, height: size }} accessible={false} /> : <Pill size={Math.round(size * 0.48)} color={color} strokeWidth={1.4} />}
    </View>
  );
}

/* ---------- Carafa ---------- */

const CARAFE = file('carafe_empty.png');
const MASK = (file('carafe_inside_mask.png') as { uri?: string } | undefined)?.uri;
/** Interiorul carafei în PNG-ul de 512 px: baza la 37 px de jos, înălțimea utilă 425 px. */
const BOTTOM = 7.23, DEPTH = 83.01;

function useReducedMotion() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (live) setOn(v); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setOn);
    return () => { live = false; sub?.remove?.(); };
  }, []);
  return on;
}

/** `level` 0–1 = progresul real; null = fără obiectiv (rămâne goală). Masca stă pe tot pătratul imaginii, nu pe apă. */
export function Carafe({ level, size = 144 }: { level: number | null; size?: number }) {
  const still = useReducedMotion();
  const [broken, setBroken] = useState(false);
  if (!CARAFE || broken) return null;
  const mask = MASK ? { maskImage: `url(${MASK})`, maskSize: '100% 100%', maskRepeat: 'no-repeat' } : null;
  // sticla ocupă doar mijlocul pătratului: marginile goale nu rezervă spațiu
  return (
    <View style={{ width: size * 0.5, height: size * 0.94, overflow: 'hidden' }} aria-hidden testID="carafe">
      <View style={{ position: 'absolute', left: -size * 0.25, top: -size * 0.03, width: size, height: size }}>
        <Image source={CARAFE} onError={() => setBroken(true)} resizeMode="contain" style={{ width: size, height: size }} accessible={false} />
        {mask ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, mixBlendMode: 'multiply', ...mask } as object}>
            <View testID="water" style={{ position: 'absolute', left: 0, right: 0, bottom: `${BOTTOM}%`, height: `${DEPTH * (level ?? 0)}%`, backgroundColor: '#D2E3EC', overflow: 'hidden', ...(still ? null : { transitionProperty: 'height', transitionDuration: '420ms', transitionTimingFunction: 'ease-out' }) } as object}>
              <View style={{ height: 1.5, backgroundColor: '#AFC9D8' }} />
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}
