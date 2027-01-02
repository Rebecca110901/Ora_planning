/** Movement: elementele botanice — coroana rezumatului și ramura din locul ilustrațiilor lipsă. */
import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { C, Flower, Leaf, Sprig } from './seasonArt';

const N = 22;
/** Coroană de frunze cu o bifă; `soft` = fără bifă (sesiuni parțiale). */
export function Wreath({ size = 148, soft }: { size?: number; soft?: boolean }) {
  return (
    <View aria-hidden pointerEvents="none">
      <Svg width={size} height={size} viewBox="0 0 160 160">
        <Circle cx={80} cy={80} r={42} fill="#F1F2E8" />
        <Circle cx={80} cy={80} r={54} fill="none" stroke={C.stem} strokeWidth={1} opacity={0.5} />
        {Array.from({ length: N }, (_, i) => {
          const a = (i / N) * 360, r = (a * Math.PI) / 180;
          return <Leaf key={i} x={80 + Math.sin(r) * 54} y={80 - Math.cos(r) * 54} a={a + (i % 2 ? 62 : 128)} l={i % 3 ? 19 : 23} c={[C.leaf, C.leafPale, C.leafDeep][i % 3]} />;
        })}
        <Flower x={42} y={42} r={13} /><Flower x={121} y={113} r={12} c="#EBCFC8" a={24} /><Flower x={54} y={127} r={8.5} c="#EBCFC8" a={10} />
        {[[112, 37], [119, 44], [30, 92]].map(([x, y]) => <Circle key={x} cx={x} cy={y} r={2.6} fill={C.gold} />)}
        {soft ? null : <Path d="M62 81 L75 94 L99 67" fill="none" stroke={C.leafDeep} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />}
      </Svg>
    </View>
  );
}

export function NoArtSprig({ size }: { size: number | `${number}%` }) {
  return <View style={{ width: size, aspectRatio: 1 }} aria-hidden><Svg width="100%" height="100%" viewBox="0 0 48 48"><G opacity={0.75}><Sprig p={[14, 43, 20, 28, 32, 11]} n={6} l={15} w={3.8} c={[C.leafPale, C.leaf]} /></G></Svg></View>;
}
