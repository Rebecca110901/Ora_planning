/**
 * My Workouts — biblioteca de șabloane: categorii, favorite, cele 16 antrenamente livrate și importul JSON.
 * Un șablon e doar un punct de plecare: sesiunile programate și cele făcute își păstrează propria copie.
 */
import workouts16 from '@/data/movement/workouts-16.json';
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { ensureMovementSettings, fail, idStr, int, isCardio, isHold, isObj, optStr, arr, str } from './movementLibrary';
import type { ExerciseDefinition, ExerciseTemplate, ID, MovementType, WorkoutCategory, WorkoutRoutine } from './types';

export const WORKOUTS_KIND = 'ora.movement.workout-library';
export const CATEGORIES: { id: WorkoutCategory; label: string; tint: string }[] = [
  { id: 'booty', label: 'Booty', tint: '#EBD0CC' }, { id: 'legs', label: 'Legs', tint: '#D3DDCB' }, { id: 'upper', label: 'Upper Body', tint: '#EADFCD' }, { id: 'core', label: 'Abs & Core', tint: '#DFD9E8' },
  { id: 'cardio', label: 'Cardio', tint: '#F3D9C7' }, { id: 'full_body', label: 'Full Body', tint: '#E0DFCC' }, { id: 'recovery', label: 'Recovery', tint: '#D2DEE5' }, { id: 'quick', label: 'Quick Workouts', tint: '#F1E6C9' },
];
export const categoryOf = (id?: WorkoutCategory | null) => CATEGORIES.find((c) => c.id === id) ?? null;

/* ---------- Import ---------- */

type Obj = Record<string, unknown>;
export type WorkoutItem = Pick<WorkoutRoutine, 'name' | 'type' | 'intensity' | 'estMinutes' | 'exercises' | 'notes' | 'category' | 'favorite' | 'coverExerciseId'> & { id: ID };
export interface WorkoutFile { workouts: WorkoutItem[]; /** cele care nu se pot importa, cu motivul */ errors: string[]; missing: ID[] }

const prefixed = (id: ID) => (id.startsWith('ora-') ? id : `ora-${id}`);

/** Un antrenament greșit nu le oprește pe celelalte: e raportat și sărit. */
export function parseWorkouts(raw: Obj, library: Pick<ExerciseDefinition, 'id' | 'name' | 'loadMode' | 'category'>[]): WorkoutFile {
  if (raw.kind !== WORKOUTS_KIND) fail('Fișierul nu este o bibliotecă de antrenamente.');
  if (raw.schemaVersion !== 1) fail(`Versiunea ${String(raw.schemaVersion)} a bibliotecii de antrenamente nu e cunoscută încă.`);
  const byId = new Map(library.map((e) => [e.id, e]));
  const errors: string[] = [], missing = new Set<ID>(), seen = new Set<ID>(), workouts: WorkoutItem[] = [];
  arr(raw.workouts, 'Antrenamente', 200).forEach((w, i) => {
    try {
      if (!isObj(w)) return fail(`Antrenamentul ${i + 1}: nu are forma așteptată.`);
      const id = prefixed(idStr(w.id, `Antrenamentul ${i + 1}`)), name = str(w.name, id, 120);
      if (seen.has(id)) fail(`${name}: apare de două ori în fișier.`);
      const category = categoryOf(w.category as WorkoutCategory)?.id ?? fail(`${name}: categoria „${String(w.category)}” nu e cunoscută.`);
      const rows = arr(w.exercises, `${name}, exerciții`, 40);
      if (!rows.length) fail(`${name}: nu are exerciții.`);
      const gone = rows.filter(isObj).map((e) => String(e.exerciseId)).filter((x) => !byId.has(x));
      if (gone.length) { gone.forEach((x) => missing.add(x)); fail(`${name}: lipsesc din bibliotecă ${[...new Set(gone)].join(', ')}.`); }
      const exercises = rows.map((e): ExerciseTemplate => {
        if (!isObj(e)) return fail(`${name}: un exercițiu nu are forma așteptată.`);
        const def = byId.get(e.exerciseId as ID)!, at = `${name}, ${def.name}`;
        const cardio = isCardio(def.loadMode), sec = e.durationSeconds == null ? null : int(e.durationSeconds, `${at}, durata`, 5, 36000);
        const reps = e.reps == null ? null : int(e.reps, `${at}, repetări`, 1, 500);
        if (sec == null && (cardio || isHold(def.loadMode))) fail(`${at}: lipsește durata.`);
        if (sec == null && reps == null) fail(`${at}: lipsesc repetările.`);
        if (e.loadKg != null && (typeof e.loadKg !== 'number' || e.loadKg < 0 || e.loadKg > 1000)) fail(`${at}: greutatea nu e validă.`);
        const inc = isObj(e.inclinePercent) ? [int(e.inclinePercent.min, `${at}, înclinație`, 0, 40), int(e.inclinePercent.max, `${at}, înclinație`, 0, 40)] : null;
        const min = sec == null ? null : Math.max(1, Math.round(sec / 60));
        return {
          id: newId(), name: def.name, exerciseId: def.id, loadMode: def.loadMode, section: e.phase === 'warmup' || e.phase === 'cooldown' ? e.phase : 'main', sets: int(e.sets ?? 1, `${at}, serii`, 1, 20), weight: (e.loadKg as number | null) ?? null, perSide: e.perSide === true,
          restSec: cardio ? null : int(e.restSeconds ?? 60, `${at}, pauza`, 0, 1800),
          ...(cardio ? { reps: null, minutesMin: min, minutesMax: min, notes: inc ? `înclinație ${inc[0]}–${inc[1]}%` : null } : sec != null ? { reps: null, secondsMin: sec, secondsMax: sec } : { reps, repsMax: reps }),
        };
      });
      const cats = exercises.map((e) => byId.get(e.exerciseId!)!);
      const walk = cats.every((e) => e.id === 'treadmill');
      const type: MovementType = category === 'recovery' ? 'mobility' : cats.every((e) => e.category === 'cardio') ? (walk ? 'walking' : 'cardio') : 'strength';
      const cover = typeof w.coverExerciseId === 'string' && byId.has(w.coverExerciseId) ? w.coverExerciseId : null;
      workouts.push({ id, name, type, intensity: type === 'strength' ? null : type === 'mobility' ? 'light' : 'moderate', estMinutes: w.estimatedMinutes == null ? null : int(w.estimatedMinutes, `${name}, durata`, 1, 600), exercises, notes: optStr(w.notes, name), category, favorite: w.favorite === true, coverExerciseId: cover });
      seen.add(id);
    } catch (e) { errors.push((e as Error).message); }
  });
  return { workouts, errors, missing: [...missing] };
}

export const previewWorkouts = (store: Store, f: WorkoutFile) => { const added = f.workouts.filter((w) => !store.get('workoutRoutines', w.id) || store.get('workoutRoutines', w.id)!.deletedAt); return { added, existing: f.workouts.length - added.length }; };

/** Doar adaugă: un antrenament care există (poate modificat de tine) nu e atins. */
export async function importWorkouts(store: Store, f: WorkoutFile, actor: 'user' | 'system' = 'user', more: Op[] = []) {
  const { added } = previewWorkouts(store, f);
  // ordinea din fișier = ordinea de afișare
  const ops: Op[] = added.map((w) => ({ type: 'put', collection: 'workoutRoutines', record: { ...store.base('import'), ...w, archived: false } as WorkoutRoutine }));
  if (ops.length + more.length) await store.commit({ actor, kind: 'movement.routine', description: `My Workouts: ${added.length} antrenamente adăugate`, ops: [...ops, ...more] });
  return added.length;
}

export const builtInWorkouts = (store: Store) => parseWorkouts(workouts16 as unknown as Obj, store.all('exercises'));
const PACK = 'workouts-16';
/** O singură dată pe telefon: dacă ștergi unul, nu revine singur. */
export async function ensureWorkouts(store: Store) {
  const st = await ensureMovementSettings(store);
  if (st.packs?.includes(PACK)) return;
  await importWorkouts(store, builtInWorkouts(store), 'system', [{ type: 'patch', collection: 'movementSettings', id: st.id, changes: { packs: [...(st.packs ?? []), PACK] } }]);
}

/* ---------- Favorite și varianta pentru început ---------- */

export const setFavorite = (store: Store, r: WorkoutRoutine, favorite: boolean) => store.commit({ actor: 'user', kind: 'movement.routine', description: `${r.name}: ${favorite ? 'la favorite' : 'scos de la favorite'}`, ops: [{ type: 'patch', collection: 'workoutRoutines', id: r.id, changes: { favorite } }] });
export const setBeginner = (store: Store, r: WorkoutRoutine, beginner: boolean) => store.commit({ actor: 'user', kind: 'movement.routine', description: `${r.name}: ${beginner ? '2 serii' : 'seriile întregi'}`, ops: [{ type: 'patch', collection: 'workoutRoutines', id: r.id, changes: { beginner } }] });

type Def = Pick<ExerciseDefinition, 'category'>;
const lighter = (e: ExerciseTemplate, byId: Map<ID, Def>) => { const c = byId.get(e.exerciseId ?? '')?.category; return e.sets > 2 && !isCardio(e.loadMode) && c !== 'cardio' && c !== 'recovery'; };
/** Are sens varianta cu 2 serii? (cardio și mobilitatea își păstrează timpii) */
export const canLighten = (r: Pick<WorkoutRoutine, 'exercises'>, byId: Map<ID, Def>) => r.exercises.some((e) => lighter(e, byId));
/** Antrenamentul așa cum pornește sau se programează acum. Șablonul rămâne cu seriile lui. */
export function versionOf(r: Pick<WorkoutRoutine, 'exercises' | 'estMinutes' | 'beginner'>, byId: Map<ID, Def>): { entries: ExerciseTemplate[]; estMinutes: number | null } {
  if (!r.beginner) return { entries: r.exercises, estMinutes: r.estMinutes ?? null };
  const cut = r.exercises.filter((e) => lighter(e, byId));
  const saved = cut.reduce((n, e) => n + (e.sets - 2) * (40 * (e.perSide ? 2 : 1) + (e.restSec ?? 60)), 0) / 60;
  return { entries: r.exercises.map((e) => (lighter(e, byId) ? { ...e, sets: 2, setPlan: null } : e)), estMinutes: r.estMinutes ? Math.max(5, Math.round((r.estMinutes - saved) / 5) * 5) : null };
}
/** Ce primește sesiunea: o copie, cu felul mișcării cu tot. */
export const startArgs = (r: WorkoutRoutine, byId: Map<ID, Def>) => ({ entries: versionOf(r, byId).entries, name: r.name, routineId: r.id, type: r.type, intensity: r.intensity ?? null });
