/**
 * Ilustrațiile din My habits. Registrul e assets/habits/manifest.json; imaginile se încarcă singure din folder.
 * Ilustrație nouă: PNG-ul în assets/habits/illustrations și o intrare în manifest. Cheile rămân stabile.
 *
 * `Habit.illustration`: cheie = aleasă, null = „Iconiță” (fără ilustrație), absent = obicei de dinainte, neconfigurat.
 * Doar cele neconfigurate primesc ilustrația implicită, după numele exact; etichetele și aliasurile servesc numai căutării.
 */
import manifest from '../../assets/habits/manifest.json';
import type { Habit } from './types';

export interface HabitArt { key: string; label: string; image: string; aliases: string[] }
export const HABIT_ART: HabitArt[] = manifest.illustrations;
const KEYS = new Set(HABIT_ART.map((x) => x.key));
const DEFAULTS: Record<string, string> = { hidratare: 'hydration', 'no sugar': 'apple', suplimente: 'supplements', read: 'reading', plimbare: 'walking' };
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function habitIllustration(h: Pick<Habit, 'title' | 'illustration'>): string | null {
  const key = h.illustration === undefined ? DEFAULTS[norm(h.title)] : h.illustration;
  return key && KEYS.has(key) ? key : null;
}

export function searchHabitArt(q: string): HabitArt[] {
  const n = norm(q);
  return n ? HABIT_ART.filter((x) => [x.label, ...x.aliases].some((a) => norm(a).includes(n))) : HABIT_ART;
}
