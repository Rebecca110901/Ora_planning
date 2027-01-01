/** Ilustrațiile din Reading Room: cotoare, cartea cu semn, ghilimele și raftul. Un set mic de SVG-uri, fără coperți. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { packShelf, spineLook } from '@/domain/readingShelf';
import type { Book } from '@/domain/types';
import { T } from './components';
import { colors, fonts, lining, radius, space } from './theme';

/** Fundalurile jurnalului. */
export const paper = { sage: '#EDF0E5', beige: '#F4EBDC', rose: '#F6EBE7', gold: '#F6EFDC', cream: colors.surfaceRaised, edge: '#E7DDCB' };
const GOLD = '#C2A56F';
const ROSE = '#C99A93';

/** [cotor, detalii] — pastel și nuanța lui mai închisă. */
const TONES: [string, string][] = [
  ['#BCC8AC', '#7F8F6C'], ['#E0CFB3', '#A98F68'], ['#DDBDB6', '#AB7F78'], ['#D6C193', '#9C8350'],
  ['#CDB294', '#8F7153'], ['#D3D9C6', '#8D9979'], ['#E8D8CC', '#B08E7C'], ['#A9B79E', '#6C7D61'],
];

type B = Pick<Book, 'id' | 'pages'>;

export function Spine({ b, width, height }: { b: B; width: number; height: number }) {
  const { tone, variant } = spineLook(b);
  const [fill, deep] = TONES[tone];
  const w = width, h = height;
  const k = Math.min(1, h / 90); // detaliile se strâng pe cotoarele mici
  const band = (y: number, t = 1) => <Line x1={0} x2={w} y1={y} y2={y} stroke={deep} strokeWidth={t} opacity={0.75} />;
  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <Rect x={0} y={0} width={w} height={h} rx={2.5} fill={fill} />
      <Rect x={0} y={0} width={Math.max(1.5, w * 0.09)} height={h} rx={1} fill={deep} opacity={0.22} />
      {variant === 0 ? <G>{band(8 * k)}{band(11 * k)}{band(h - 11 * k)}{band(h - 8 * k)}</G> : null}
      {variant === 1 ? <G>{band(10 * k, 4 * k)}{band(h - 9 * k)}</G> : null}
      {variant === 2 ? <G>{[9 * k, h - 9 * k].map((y) => <Path key={y} d={`M${w / 2} ${y - 3.6 * k} L${w / 2 + 3 * k} ${y} L${w / 2} ${y + 3.6 * k} L${w / 2 - 3 * k} ${y} Z`} fill={deep} opacity={0.8} />)}</G> : null}
      {variant === 3 ? <Rect x={w * 0.17} y={5 * k} width={w * 0.66} height={h - 10 * k} rx={1.5} fill="none" stroke={deep} strokeWidth={0.8} opacity={0.6} /> : null}
      {variant === 4 ? <G>{band(8 * k)}{band(h - 13 * k)}<Circle cx={w / 2} cy={h - 7 * k} r={1.6 * k} fill={deep} opacity={0.8} /></G> : null}
    </Svg>
  );
}

/** Cotorul mic din liste; proporțiile rămân ale cărții. */
export function SpineMini({ b, height = 54 }: { b: B; height?: number }) {
  const l = spineLook(b);
  const h = Math.round(height * (0.86 + (l.height - 104) / 230));
  return <View style={{ width: 20, height, justifyContent: 'flex-end', alignItems: 'center' }} aria-hidden><Spine b={b} width={Math.round(l.width * (height / 120)) + 1} height={h} /></View>;
}

/** Cartea cu semn de carte de pe cardul Currently reading, în culoarea ei. */
export function BookArt({ b, size = 92 }: { b: B; size?: number }) {
  const [fill, deep] = TONES[spineLook(b).tone];
  return (
    <View aria-hidden>
      <Svg width={size * 0.84} height={size} viewBox="0 0 88 105">
        <G transform="rotate(5 44 52)">
          <Path d="M50 82 V103 L54.5 98.5 L59 103 V82 Z" fill={ROSE} />
          <Rect x={17} y={13} width={57} height={76} rx={3} fill="#FBF6EA" stroke="#D9CBB0" strokeWidth={0.8} />
          <Path d="M19 86.5 H72 M19 84.5 H72" stroke="#DCCFB6" strokeWidth={0.6} />
          <Rect x={13} y={8} width={57} height={75} rx={3.5} fill={fill} />
          <Path d="M16.5 8 H22 V83 H16.5 A3.5 3.5 0 0 1 13 79.5 V11.5 A3.5 3.5 0 0 1 16.5 8 Z" fill={deep} opacity={0.35} />
          <Rect x={28} y={15} width={36} height={61} rx={2} fill="none" stroke="#FFFDF8" strokeWidth={0.9} opacity={0.85} />
          <Path d="M46 62 C46 52 46 42 46 32 M46 54 C41 53 38 50 37 45 C42 45 45 48 46 54 M46 48 C51 47 54 44 55 39 C50 39 47 42 46 48 M46 41 C42 40 40 37 39.5 33 C43.5 33.5 45.5 36 46 41 M46 32 C44.5 29.5 44.8 27 46 25 C47.2 27 47.5 29.5 46 32" stroke="#FFFDF8" strokeWidth={1.1} fill="#FFFDF8" fillOpacity={0.35} strokeLinecap="round" strokeLinejoin="round" />
        </G>
      </Svg>
    </View>
  );
}

export function QuoteMark({ size = 30, color = GOLD }: { size?: number; color?: string }) {
  const one = 'M12 2 C5 5 1 10 1 17 C1 22 4 25 8 25 C12 25 14.5 22 14.5 18.5 C14.5 15 12 12.5 8.5 12.5 C8 12.5 7.4 12.6 7 12.7 C7.6 9 10 6 13.4 4 Z';
  return <View aria-hidden><Svg width={size} height={size * 0.78} viewBox="0 0 34 26.5"><Path d={one} fill={color} opacity={0.8} /><Path d={one} transform="translate(18 0)" fill={color} opacity={0.8} /></Svg></View>;
}

/* ---------- Raftul ---------- */

export const booksCount = (n: number) => (n === 1 ? '1 carte' : `${n} ${n === 0 || (n % 100 > 0 && n % 100 < 20) ? '' : 'de '}cărți`);

const GAP = 3, PAD = 14, ROWS = 4;

export function Bookshelf({ books, onOpen, children }: { books: Book[]; onOpen: (b: Book) => void; children?: React.ReactNode }) {
  const [w, setW] = useState(0);
  const [all, setAll] = useState(false);
  const rows = w ? packShelf(books.map((b) => ({ b, ...spineLook(b) })), w - 2 * PAD, GAP) : [];
  const shown = all ? rows : rows.slice(-ROWS); // cele mai recente rămân la vedere
  return (
    <View style={{ backgroundColor: paper.beige, borderRadius: radius.lg, paddingTop: space.lg, paddingBottom: space.lg }}>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {shown.map((row, i) => (
          <View key={i} style={{ marginTop: i ? space.lg : 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: GAP, paddingHorizontal: PAD }}>
              {row.map(({ b, width, height, variant }) => (
                <Pressable key={b.id} onPress={() => onOpen(b)} accessibilityRole="button" accessibilityLabel={`${b.title}${b.author ? `, ${b.author}` : ''}`} style={({ pressed }) => ({ width, height, transform: [{ translateY: pressed ? -5 : 0 }] })}>
                  <Spine b={b} width={width} height={height} />
                  <View pointerEvents="none" style={{ position: 'absolute', width: height, height: width, left: (width - height) / 2, top: (height - width) / 2, transform: [{ rotate: '-90deg' }], justifyContent: 'center', paddingHorizontal: variant === 2 || variant === 4 ? 18 : 14 }}>
                    <T style={{ fontFamily: fonts.serifSemiItalic, ...lining, fontSize: 12.5, lineHeight: 15, color: colors.ink, textAlign: 'center' }} numberOfLines={1}>{b.title}</T>
                  </View>
                </Pressable>
              ))}
            </View>
            <Board />
          </View>
        ))}
        {!books.length ? <View style={{ paddingTop: space.lg }}><View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>{children}</View><Board /></View> : null}
      </View>
      {rows.length > ROWS ? (
        <Pressable onPress={() => setAll((x) => !x)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: space.sm, marginBottom: -space.sm }}>
          <T v="label" style={{ color: colors.ink }}>{all ? 'Arată mai puține' : `Arată toate cele ${booksCount(books.length)}`}</T>
        </Pressable>
      ) : null}
    </View>
  );
}

function Board() {
  return <View style={{ marginHorizontal: 6 }}><View style={{ height: 5, backgroundColor: '#CDB48F', borderRadius: 1.5 }} /><View style={{ height: 2, marginHorizontal: 3, backgroundColor: '#B59A74', opacity: 0.45 }} /></View>;
}
