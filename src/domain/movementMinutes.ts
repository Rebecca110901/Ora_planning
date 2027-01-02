/**
 * Movement · minute și calorii, dintr-un singur loc. Un minut se numără o dată: dacă două înregistrări din
 * aceeași zi au oră și se suprapun, partea comună contează doar la una. Caloriile estimate nu se salvează ca
 * valoare: se calculează din durată, tip, intensitate și greutatea corporală, deci se corectează singure.
 */
import type { ExerciseLog, ID, Intensity, MovementType, Workout } from './types';

export function workoutMinutes(w: Workout) {
  if (w.minutes != null) return w.minutes;
  if (w.startedAt && w.endedAt) return Math.max(0, Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt) - (w.pausedMs ?? 0)) / 60000));
  return 0;
}

/** Minutele fiecărei înregistrări încheiate, fără partea suprapusă cu alta. */
export function effectiveMinutes(workouts: Workout[]): Map<ID, number> {
  const out = new Map<ID, number>();
  const taken: [number, number, string][] = [];
  const done = workouts.filter((w) => !w.deletedAt && w.status === 'done');
  // antrenamentul are prioritate față de activitatea notată separat; apoi cea notată mai întâi
  for (const w of [...done].sort((a, b) => Number(b.kind === 'workout') - Number(a.kind === 'workout') || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))) {
    const min = workoutMinutes(w);
    const at = w.startedAt ? Date.parse(w.startedAt) : NaN;
    if (!min || !Number.isFinite(at)) { out.set(w.id, min); continue; }
    let free: [number, number][] = [[at, at + min * 60000]];
    // două antrenamente nu pot fi deschise deodată, deci între ele nu există suprapunere reală
    if (w.kind === 'activity') for (const [a, b, day] of taken) if (day === w.date) free = free.flatMap(([x, y]): [number, number][] => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a)], [Math.max(x, b), y]].filter(([p, q]) => q > p) as [number, number][]));
    taken.push(...free.map(([x, y]): [number, number, string] => [x, y, w.date]));
    out.set(w.id, Math.round(free.reduce((n, [x, y]) => n + y - x, 0) / 60000));
  }
  return out;
}

/* ---------- Calorii ---------- */

/** MET pe tip și intensitate: 2024 Adult Compendium of Physical Activities (pacompendium.com). `other` nu are o valoare potrivită, deci nu se estimează. */
const MET: Partial<Record<MovementType, Record<Intensity, number>>> = {
  walking: { light: 2.8, moderate: 3.8, vigorous: 4.8 },
  running: { light: 7.5, moderate: 8.5, vigorous: 9.3 },
  cycling: { light: 4, moderate: 6, vigorous: 8 },
  cardio: { light: 4, moderate: 5, vigorous: 9 },
  pilates: { light: 2.8, moderate: 2.8, vigorous: 2.8 },
  yoga: { light: 2.3, moderate: 2.3, vigorous: 4 },
  stretching: { light: 2.3, moderate: 2.3, vigorous: 2.3 },
  mobility: { light: 2.3, moderate: 2.3, vigorous: 2.3 },
  strength: { light: 3.5, moderate: 3.5, vigorous: 6 },
};
const USUAL: Partial<Record<MovementType, Intensity>> = { running: 'moderate', cycling: 'moderate', cardio: 'moderate' };

const isCardioSet = (e: ExerciseLog) => e.loadMode === 'cardio_time';
/** Minutele bifate la un aparat de cardio, într-un antrenament. */
export const cardioMinutes = (e: ExerciseLog) => (e.skipped || !isCardioSet(e) ? 0 : e.sets.reduce((n, s) => n + (s.done ? (s.minutes ?? 0) : 0), 0));

export interface Energy { kcal: number; estimated: boolean }

/**
 * Calorii active (peste repaus). Valoarea introdusă de tine are întâietate; altfel estimarea, dacă există durata și
 * greutatea. Cardio-ul dintr-un antrenament intră în aceeași durată, nu se adaugă peste ea.
 */
export function energyOf(w: Workout, bodyKg?: number | null): Energy | null {
  if (w.calories != null) return { kcal: w.calories, estimated: false };
  const kg = w.bodyKg ?? bodyKg;
  const min = workoutMinutes(w);
  const row = MET[w.type];
  if (!kg || !min || !row || w.fromTask) return null;
  const met = row[w.intensity ?? USUAL[w.type] ?? 'light'];
  let active = 0, left = min;
  if (w.type === 'strength') for (const e of w.exercises) {
    const m = Math.min(left, cardioMinutes(e));
    active += (e.exerciseId === 'treadmill' ? 2.8 : e.exerciseId === 'stairmaster' ? 9.3 : 4) * m - m;
    left -= m;
  }
  active += (met - 1) * left;
  return { kcal: Math.round((active * kg) / 60), estimated: true };
}

/** Totalul, cu partea suprapusă scoasă; `estimated` dacă măcar o valoare e estimată. */
export function totalEnergy(workouts: Workout[], bodyKg?: number | null): (Energy & { missing: number }) | null {
  const eff = effectiveMinutes(workouts);
  let kcal = 0, estimated = false, missing = 0, any = false;
  for (const w of workouts) {
    if (w.deletedAt || w.status !== 'done') continue;
    const e = energyOf(w, bodyKg);
    if (!e) { missing++; continue; }
    const min = workoutMinutes(w);
    any = true; estimated ||= e.estimated;
    kcal += min ? (e.kcal * (eff.get(w.id) ?? min)) / min : e.kcal;
  }
  return any ? { kcal: Math.round(kcal), estimated, missing } : null;
}
