/**
 * Ilustrațiile din Insights, desenate în SVG: o scenă pentru fiecare anotimp, copacul anului
 * și un motiv mic pentru fiecare lună. Toate sunt decorative (ascunse pentru cititoarele de ecran).
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export const seasonOf = (month: number): Season => (month === 12 || month <= 2 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'autumn');

export const C = {
  stem: '#8B8265', leaf: '#9CAA86', leafDeep: '#7F9070', leafPale: '#BCC7A8', pink: '#E3BDB6', pinkDeep: '#C99A93', cream: '#FFFDF6',
  gold: '#D9BC82', goldDeep: '#BE9A5E', clay: '#CE9F87', rust: '#B98070', lilac: '#B3A3BF', lilacDeep: '#93839F', fir: '#8FA192', firDeep: '#74887A',
  berry: '#BC7D74', sky: '#D5DEDE', bark: '#A48E72',
};

/** Fundalul bannerului, pe anotimp. */
export const SEASON_TINT: Record<Season, string> = { winter: '#EBEFEA', spring: '#F5ECE6', summer: '#EFF0E0', autumn: '#F5EBDB' };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function Leaf({ x, y, a, l, w = l * 0.3, c, vein = true }: { x: number; y: number; a: number; l: number; w?: number; c: string; vein?: boolean }) {
  return (
    <G transform={`translate(${r1(x)} ${r1(y)}) rotate(${r1(a)})`}>
      <Path d={`M0 0 C${w} ${-l * 0.28} ${w * 0.85} ${-l * 0.75} 0 ${-l} C${-w * 0.85} ${-l * 0.75} ${-w} ${-l * 0.28} 0 0 Z`} fill={c} />
      {vein ? <Path d={`M0 0 V${-l * 0.8}`} stroke={C.cream} strokeWidth={0.6} opacity={0.55} /> : null}
    </G>
  );
}

export function Flower({ x, y, r, c = C.pink, core = C.goldDeep, petals = 5, a = 0 }: { x: number; y: number; r: number; c?: string; core?: string; petals?: number; a?: number }) {
  return (
    <G transform={`translate(${x} ${y}) rotate(${a})`}>
      {Array.from({ length: petals }, (_, i) => <Ellipse key={i} cx={0} cy={-r * 0.58} rx={petals > 6 ? r * 0.2 : r * 0.36} ry={r * 0.46} fill={c} transform={`rotate(${(360 / petals) * i})`} />)}
      <Circle cx={0} cy={0} r={r * 0.22} fill={core} />
    </G>
  );
}

/** Frunze alternate de-a lungul unei curbe (Bézier pătratică). */
export function Sprig({ p, n, l, c, stem = C.stem, from = 0.12, spread = 48, w }: { p: [number, number, number, number, number, number]; n: number; l: number; c: string[]; stem?: string; from?: number; spread?: number; w?: number }) {
  const [x0, y0, x1, y1, x2, y2] = p;
  const at = (t: number) => ({ x: (1 - t) ** 2 * x0 + 2 * (1 - t) * t * x1 + t * t * x2, y: (1 - t) ** 2 * y0 + 2 * (1 - t) * t * y1 + t * t * y2, a: (Math.atan2(2 * (1 - t) * (y1 - y0) + 2 * t * (y2 - y1), 2 * (1 - t) * (x1 - x0) + 2 * t * (x2 - x1)) * 180) / Math.PI + 90 });
  const end = at(1);
  return (
    <G>
      <Path d={`M${x0} ${y0} Q${x1} ${y1} ${x2} ${y2}`} stroke={stem} strokeWidth={1.2} fill="none" strokeLinecap="round" />
      {Array.from({ length: n }, (_, i) => { const q = at(from + ((1 - from) * i) / n); return <Leaf key={i} x={q.x} y={q.y} a={q.a + (i % 2 ? spread : -spread)} l={l * (1 - (i / n) * 0.35)} w={w} c={c[i % c.length]} />; })}
      <Leaf x={end.x} y={end.y} a={end.a} l={l * 0.7} w={w} c={c[0]} />
    </G>
  );
}

function Fir({ x, y, h, c = C.fir, snow }: { x: number; y: number; h: number; c?: string; snow?: boolean }) {
  const w = h * 0.3;
  const tier = (top: number, half: number, len: number) => `M0 ${-top} Q${half * 0.4} ${-top + len * 0.6} ${half} ${-top + len} Q0 ${-top + len * 1.14} ${-half} ${-top + len} Q${-half * 0.4} ${-top + len * 0.6} 0 ${-top} Z`;
  return (
    <G transform={`translate(${x} ${y})`}>
      <Path d={`M${-h * 0.025} 0 V${-h * 0.14} H${h * 0.025} V0 Z`} fill={C.bark} />
      <Path d={tier(h * 0.62, w, h * 0.5)} fill={c} />
      <Path d={tier(h * 0.82, w * 0.78, h * 0.42)} fill={c} />
      <Path d={tier(h, w * 0.54, h * 0.34)} fill={c} />
      {snow ? <Path d={`M0 ${-h} Q${w * 0.1} ${-h * 0.9} ${w * 0.26} ${-h * 0.82} Q0 ${-h * 0.87} ${-w * 0.26} ${-h * 0.82} Q${-w * 0.1} ${-h * 0.9} 0 ${-h} Z M${-w * 0.5} ${-h * 0.53} Q0 ${-h * 0.63} ${w * 0.5} ${-h * 0.53} Q0 ${-h * 0.56} ${-w * 0.5} ${-h * 0.53} Z`} fill={C.cream} opacity={0.92} /> : null}
    </G>
  );
}

function Lavender({ x, y, h, a = 0 }: { x: number; y: number; h: number; a?: number }) {
  return (
    <G transform={`translate(${x} ${y}) rotate(${a})`}>
      <Path d={`M0 0 V${-h * 0.62}`} stroke={C.leafDeep} strokeWidth={1.1} />
      <Leaf x={0} y={-h * 0.14} a={-28} l={h * 0.26} w={h * 0.035} c={C.leaf} vein={false} />
      <Leaf x={0} y={-h * 0.2} a={28} l={h * 0.24} w={h * 0.035} c={C.leaf} vein={false} />
      {Array.from({ length: 6 }, (_, i) => <G key={i} transform={`translate(0 ${-h * (0.56 + i * 0.075)})`}>{[-1, 1].map((s) => <Ellipse key={s} cx={s * h * 0.035 * (1 - i * 0.08)} cy={0} rx={h * 0.042} ry={h * 0.032} fill={i % 2 ? C.lilacDeep : C.lilac} transform={`rotate(${s * 24})`} />)}</G>)}
    </G>
  );
}

const Mushroom = ({ x, y, s }: { x: number; y: number; s: number }) => (
  <G transform={`translate(${x} ${y}) scale(${s})`}>
    <Path d="M-3.2 0 Q-2.2 -6 -2.6 -11 H2.6 Q2.2 -6 3.2 0 Q0 1.4 -3.2 0 Z" fill="#F3E6D0" />
    <Path d="M-11 -10 Q-9 -20 0 -20.5 Q9 -20 11 -10 Q0 -7.4 -11 -10 Z" fill={C.rust} />
    <Circle cx={-4} cy={-14} r={1.5} fill={C.cream} opacity={0.9} /><Circle cx={2.4} cy={-16.6} r={1.2} fill={C.cream} opacity={0.9} /><Circle cx={5.4} cy={-12.2} r={1.1} fill={C.cream} opacity={0.9} />
  </G>
);

const Flake = ({ x, y, r, c = '#A9B9BA', w = 1 }: { x: number; y: number; r: number; c?: string; w?: number }) => (
  <G transform={`translate(${x} ${y})`}>
    {[0, 60, 120, 180, 240, 300].map((a) => <Path key={a} d={`M0 0 V${-r} M0 ${-r * 0.62} L${r * 0.24} ${-r * 0.86} M0 ${-r * 0.62} L${-r * 0.24} ${-r * 0.86}`} stroke={c} strokeWidth={w} strokeLinecap="round" transform={`rotate(${a})`} />)}
  </G>
);

const SCENES: Record<Season, ReactNode> = {
  winter: (
    <G>
      <Circle cx={104} cy={50} r={30} fill="#F8F1E3" />
      <Path d="M-68 131 Q-20 117.7 0 104 Q38 78 82 94 T170 84 V131 Z" fill="#DCE4DF" />
      <Fir x={54} y={102} h={44} c="#A9B8AC" snow /><Fir x={134} y={100} h={60} snow /><Fir x={110} y={106} h={44} c={C.firDeep} snow />
      <Path d="M-46 131 Q-20 123.8 0 116 Q46 98 96 110 T170 104 V131 Z" fill="#F7F7F1" />
      {[[30, 42], [52, 20], [76, 34], [126, 16], [150, 36], [88, 62], [22, 70], [158, 62]].map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={i % 3 ? 1.4 : 2} fill={C.cream} />)}
      <Flake x={62} y={50} r={7} /><Flake x={142} y={22} r={5} />
    </G>
  ),
  spring: (
    <G>
      <Circle cx={100} cy={56} r={36} fill="#FAF4E6" />
      <Path d="M-52 131 Q-20 122.0 0 112 Q44 90 92 104 T170 96 V131 Z" fill="#DFE5CE" />
      <Path d="M170 26 Q128 30 92 54 Q70 68 48 70" stroke={C.bark} strokeWidth={2.4} fill="none" strokeLinecap="round" />
      <Path d="M122 36 Q112 22 98 18 M96 52 Q94 70 104 82" stroke={C.bark} strokeWidth={1.5} fill="none" strokeLinecap="round" />
      <Leaf x={134} y={31} a={18} l={15} c={C.leaf} /><Leaf x={78} y={62} a={-20} l={14} c={C.leafPale} /><Leaf x={103} y={80} a={140} l={13} c={C.leaf} /><Leaf x={60} y={69} a={200} l={12} c={C.leaf} />
      <Flower x={116} y={42} r={13} a={10} /><Flower x={97} y={18} r={11} c="#EBCFC8" a={40} /><Flower x={86} y={55} r={12} a={-14} /><Flower x={104} y={74} r={9.5} c="#EBCFC8" a={20} /><Flower x={148} y={30} r={10.5} c="#EBCFC8" a={4} /><Flower x={50} y={69} r={8} a={30} />
      {[[66, 92], [124, 92], [38, 98], [146, 72]].map(([x, y], i) => <Ellipse key={i} cx={x} cy={y} rx={2.8} ry={1.7} fill={C.pink} transform={`rotate(${i * 40} ${x} ${y})`} />)}
    </G>
  ),
  summer: (
    <G>
      <Circle cx={108} cy={46} r={28} fill="#F6E3B6" />
      <Path d="M-70 131 Q-20 116.9 0 106 Q44 82 92 96 T170 86 V131 Z" fill="#DBE2C6" />
      <Lavender x={54} y={120} h={62} a={-9} /><Lavender x={66} y={122} h={76} a={-2} /><Lavender x={79} y={121} h={66} a={7} />
      <Path d="M104 124 Q106 96 102 74 M124 124 Q124 102 130 86 M146 122 Q144 104 148 92" stroke={C.leafDeep} strokeWidth={1.3} fill="none" />
      <Leaf x={105} y={106} a={-48} l={16} c={C.leaf} /><Leaf x={125} y={108} a={46} l={15} c={C.leaf} /><Leaf x={145} y={112} a={-40} l={12} c={C.leaf} />
      <Flower x={102} y={72} r={14} c={C.cream} core={C.gold} petals={10} /><Flower x={131} y={84} r={11.5} c={C.cream} core={C.gold} petals={10} a={14} /><Flower x={149} y={91} r={8.5} c={C.cream} core={C.gold} petals={10} />
      <Path d="M-31 131 Q-20 128.0 0 124 Q60 112 110 119 T170 115 V131 Z" fill="#C7D1AC" />
    </G>
  ),
  autumn: (
    <G>
      <Circle cx={100} cy={52} r={34} fill="#FBF1DD" />
      <Path d="M-71 131 Q-20 116.7 0 108 Q46 88 92 101 T170 92 V131 Z" fill="#EAD9BC" />
      <Sprig p={[168, 14, 120, 24, 66, 62]} n={9} l={24} w={6.6} c={[C.clay, C.gold, C.rust, '#DDB996']} stem={C.bark} from={0.06} />
      <Sprig p={[126, 27, 122, 50, 132, 76]} n={4} l={18} w={5.2} c={[C.gold, C.clay]} stem={C.bark} from={0.2} />
      <Leaf x={52} y={92} a={70} l={15} c={C.clay} /><Leaf x={34} y={54} a={-30} l={12} c={C.gold} />
      <Path d="M-41 131 Q-20 125.0 0 120 Q56 106 108 114 T170 109 V131 Z" fill="#DFCBA8" />
      <Mushroom x={86} y={117} s={1.05} /><Mushroom x={102} y={118} s={0.72} />
    </G>
  ),
};

export function SeasonScene({ season, width = 150 }: { season: Season; width?: number }) {
  return <View aria-hidden pointerEvents="none"><Svg width={width} height={(width * 130) / 170} style={{ overflow: 'visible' }} viewBox="0 0 170 130">{SCENES[season]}</Svg></View>;
}

/** Copacul anului: coroana trece prin cele patru anotimpuri. */
const CROWN = Array.from({ length: 74 }, (_, i) => {
  const a = i * 2.39996, rad = Math.sqrt((i + 0.6) / 74);
  const x = 85 + Math.cos(a) * rad * 50, y = 50 + Math.sin(a) * rad * 36;
  const q = (x - 35) / 100; // de la stânga la dreapta: iarnă, primăvară, vară, toamnă
  const set = q < 0.25 ? ['#C9D5D3', '#B6C5C2', '#DDE4E0'] : q < 0.5 ? [C.pink, '#EBCFC8', C.leafPale] : q < 0.75 ? [C.leaf, C.leafDeep, C.leafPale] : [C.gold, C.clay, C.rust];
  return { x, y, a: ((a * 180) / Math.PI + 90) % 360, l: 11 + ((i * 7) % 5), c: set[i % 3] };
});
export function YearTree({ width = 160 }: { width?: number }) {
  return (
    <View aria-hidden pointerEvents="none">
      <Svg width={width} height={(width * 130) / 170} style={{ overflow: 'visible' }} viewBox="0 0 170 130">
        <Path d="M-44 131 Q-20 124.4 0 118 Q44 104 90 112 T170 107 V131 Z" fill="#DFE5D3" />
        <Path d="M81 116 Q84 92 80 74 Q70 64 58 58 M80 76 Q86 60 84 42 M82 84 Q96 70 112 60 M88 116 Q86 94 84 76" stroke={C.bark} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {CROWN.map((l, i) => <Leaf key={i} x={r1(l.x)} y={r1(l.y)} a={l.a} l={l.l} c={l.c} vein={false} />)}
        <Leaf x={40} y={112} a={80} l={9} c="#C9D5D3" vein={false} /><Leaf x={122} y={111} a={-70} l={10} c={C.clay} vein={false} /><Leaf x={138} y={113} a={60} l={9} c={C.gold} vein={false} />
      </Svg>
    </View>
  );
}

const MONTHS: ReactNode[] = [
  <Flake key={1} x={24} y={24} r={17} w={1.6} />,
  <G key={2}><Path d="M22 44 Q20 22 27 12 Q31 8 33 14" stroke={C.leafDeep} strokeWidth={1.5} fill="none" strokeLinecap="round" /><Leaf x={21} y={44} a={-20} l={26} w={3.4} c={C.leaf} vein={false} /><Leaf x={23} y={44} a={24} l={22} w={3.2} c={C.leafDeep} vein={false} /><G transform="translate(33 13)"><Path d="M0 0 Q-8 5 -6 15 Q-2 13 0 6 Q2 13 6 15 Q8 5 0 0 Z" fill={C.cream} stroke="#CDD3C4" strokeWidth={0.8} /><Ellipse cx={0} cy={1.4} rx={2.4} ry={2.6} fill={C.leaf} /></G></G>,
  <G key={3}><Path d="M24 45 V22" stroke={C.leafDeep} strokeWidth={1.6} /><Leaf x={24} y={45} a={-32} l={22} w={4.4} c={C.leaf} /><Leaf x={24} y={45} a={34} l={19} w={4.2} c={C.leafDeep} /><Path d="M15 8 Q14 23 24 24 Q34 23 33 8 Q29 10 28 14 Q26 8 24 5 Q22 8 20 14 Q19 10 15 8 Z" fill={C.pinkDeep} opacity={0.9} /></G>,
  <G key={4}><Path d="M6 40 Q20 32 42 12" stroke={C.bark} strokeWidth={1.9} fill="none" strokeLinecap="round" /><Leaf x={34} y={20} a={90} l={11} c={C.leaf} /><Flower x={16} y={30} r={10} /><Flower x={31} y={20} r={9} c="#EBCFC8" a={20} /></G>,
  <G key={5}><Path d="M14 45 Q20 18 38 10" stroke={C.leafDeep} strokeWidth={1.4} fill="none" strokeLinecap="round" /><Leaf x={14} y={45} a={-8} l={34} w={7} c={C.leaf} />{[[22, 24], [28, 18], [34, 14.5], [39, 13]].map(([x, y], i) => <Path key={i} d={`M${x} ${y} q-4 2 -4 7 q2 -1.4 4 0 q2 -1.4 4 0 q0 -5 -4 -7 Z`} fill={C.cream} stroke="#B4BDA6" strokeWidth={0.9} />)}</G>,
  <G key={6}><Path d="M24 46 Q25 32 24 20" stroke={C.leafDeep} strokeWidth={1.5} fill="none" /><Leaf x={24} y={39} a={-52} l={14} c={C.leaf} /><Leaf x={24} y={36} a={52} l={13} c={C.leaf} /><Flower x={24} y={17} r={14} c="#EBCFC8" core={C.goldDeep} petals={10} /></G>,
  <G key={7}><Lavender x={15} y={45} h={34} a={-12} /><Lavender x={24} y={46} h={42} /><Lavender x={33} y={45} h={35} a={12} /></G>,
  <G key={8}><Path d="M24 46 V20" stroke={C.leafDeep} strokeWidth={1.7} /><Leaf x={24} y={40} a={-58} l={15} c={C.leaf} /><Leaf x={24} y={37} a={58} l={14} c={C.leaf} /><Flower x={24} y={17} r={15} c={C.gold} core="#96775A" petals={12} /><Circle cx={24} cy={17} r={4.8} fill="#96775A" /></G>,
  <G key={9}><Path d="M24 13 Q24 8 28 5" stroke={C.bark} strokeWidth={1.7} fill="none" strokeLinecap="round" /><Leaf x={25} y={10} a={-62} l={15} c={C.leaf} />{[[17, 17], [24, 16], [31, 17], [20.5, 23.5], [27.5, 23.5], [17.5, 30], [24, 30], [30.5, 30], [21, 36.5], [27, 36.5], [24, 42.5]].map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={3.9} fill={i % 2 ? C.lilacDeep : C.lilac} />)}</G>,
  <G key={10}><Sprig p={[12, 44, 20, 28, 34, 12]} n={6} l={17} w={4.8} c={[C.clay, C.gold, C.rust]} stem={C.bark} /></G>,
  <G key={11}><Mushroom x={20} y={42} s={1.45} /><Mushroom x={36} y={43} s={0.85} /><Path d="M5 43 Q24 39 44 43" stroke={C.leaf} strokeWidth={1.6} fill="none" strokeLinecap="round" /></G>,
  <G key={12}><Fir x={24} y={45} h={38} snow />{[[21, 20], [28, 25], [19, 30], [27, 35], [17, 38]].map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={1.6} fill={i % 2 ? C.gold : C.berry} />)}</G>,
];

export function MonthArt({ month, size = 44 }: { month: number; size?: number }) {
  return <View aria-hidden pointerEvents="none"><Svg width={size} height={size} viewBox="0 0 48 48">{MONTHS[month - 1]}</Svg></View>;
}
