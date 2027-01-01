/**
 * Design system — Editorial Warm Minimal (spec cap. 2).
 *
 * TOATĂ estetica aplicației pornește de aici: culori, tipografie, spațiere, linii.
 * Ajustările vizuale ulterioare se fac în acest fișier, nu în ecrane.
 */
import type { PaletteId } from '@/domain/types';

export interface Palette {
  surface: string; // fundal principal
  surfaceRaised: string; // foi (bottom sheet), zone ridicate
  surfaceMilo: string; // mesaje Milo, suprafețe discrete
  ink: string; // text principal, logo
  muted: string; // etichete, metadate (contrast ≥ 4.5:1 pe surface)
  faint: string; // text secundar decorativ — doar pentru text mare
  divider: string;
  primary: string; // acțiuni principale, tab Milo
  onPrimary: string;
  sage: string;
  dustyRose: string;
  lavender: string;
  softBlue: string;
  warmGold: string;
  sea: string;
  moss: string;
  clay: string;
  warning: string;
}

/**
 * Warm Olive — paleta implicită. Valorile din spec sunt păstrate; acolo unde contrastul
 * pentru text mic era sub 4.5:1 am folosit o nuanță ușor mai închisă (notat mai jos).
 */
export const warmOlive: Palette = {
  surface: '#FAF7F1',
  surfaceRaised: '#FFFDF8',
  surfaceMilo: '#E7EBDF',
  ink: '#393D35',
  muted: '#6F6A5F', // spec: #797468 — închis puțin pentru contrast AA la text mic
  faint: '#938B7E',
  divider: '#DED7CB',
  primary: '#777D59',
  onPrimary: '#FAF7F1',
  sage: '#819177',
  dustyRose: '#B88F8B',
  lavender: '#93839F',
  softBlue: '#9DAAB3',
  warmGold: '#B49A70',
  sea: '#86A09C',
  moss: '#9AA67E',
  clay: '#B98C7A',
  warning: '#B77C72',
};

/** Celelalte palete propuse (personalizare B) vor fi definite în etapa de setări. */
export const palettes: Partial<Record<PaletteId, Palette>> = { warm_olive: warmOlive };

export const colors = warmOlive;

/** Culoarea unei categorii: acceptă un token din paletă sau un hex propriu. */
export function categoryColor(token: string | undefined, p: Palette = colors): string {
  if (!token) return p.faint;
  if (token.startsWith('#')) return token;
  return (p as unknown as Record<string, string>)[token] ?? p.faint;
}

/** Varianta pastel, discretă, a unei culori: amestecată cu fundalul (0 = fundal, 1 = culoarea plină). */
export function pastel(hex: string, amount = 0.2, base = colors.surface): string {
  const at = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return base;
  return '#' + [0, 1, 2].map((i) => Math.round(at(base, i) * (1 - amount) + at(hex, i) * amount).toString(16).padStart(2, '0')).join('');
}

export const fonts = {
  serif: 'CormorantGaramond_500Medium',
  serifItalic: 'CormorantGaramond_500Medium_Italic',
  /** Caligrafic — folosit DOAR pentru ziua săptămânii de pe Today. */
  script: 'Corinthia_400Regular',
  serifSemiItalic: 'CormorantGaramond_600SemiBold_Italic',
  sans: 'DMSans_400Regular',
  sansMedium: 'DMSans_500Medium',
  sansSemi: 'DMSans_600SemiBold',
};

/** Cifre aliniate (lining) în serif — Cormorant are implicit cifre old-style. */
export const lining = { fontVariant: ['lining-nums' as const] };

/** Scara tipografică. Titlurile editoriale sunt serif; textul funcțional sans. */
export const type = {
  display: { fontFamily: fonts.serifItalic, ...lining, fontSize: 48, lineHeight: 54, color: colors.ink },
  title: { fontFamily: fonts.serifItalic, ...lining, fontSize: 34, lineHeight: 40, color: colors.ink },
  heading: { fontFamily: fonts.serifItalic, ...lining, fontSize: 26, lineHeight: 32, color: colors.ink },
  itemTitle: { fontFamily: fonts.serifItalic, ...lining, fontSize: 21, lineHeight: 26, color: colors.ink },
  time: { fontFamily: fonts.serifItalic, ...lining, fontSize: 24, lineHeight: 28, color: colors.ink },
  body: { fontFamily: fonts.sans, fontSize: 16, lineHeight: 23, color: colors.ink },
  label: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 19, color: colors.muted },
  overline: { fontFamily: fonts.sansMedium, fontSize: 12, lineHeight: 16, letterSpacing: 2.4, color: colors.ink, textTransform: 'uppercase' as const },
  meta: { fontFamily: fonts.sansMedium, fontSize: 11, lineHeight: 14, letterSpacing: 1.6, color: colors.muted, textTransform: 'uppercase' as const },
  button: { fontFamily: fonts.sansMedium, fontSize: 15, lineHeight: 20, color: colors.ink },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { sm: 10, md: 16, lg: 22, pill: 999 };
export const hairline = 1;
export const hitSlop = 44; // țintă minimă de atingere (Apple HIG)
export const maxContentWidth = 560;
