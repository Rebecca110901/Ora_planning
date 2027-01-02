/**
 * Movement · biblioteca de exerciții: validarea fișierului, importul idempotent, exercițiile proprii,
 * aparatele din fiecare sală, reglajele și Gym Confidence.
 *
 * Fișierele importate sunt tratate strict ca date: se copiază doar câmpurile cunoscute, verificate.
 */
import bundled from '@/data/movement/exercises.json';
import expansion01 from '@/data/movement/exercises-expansion-01.json';
import expansion02 from '@/data/movement/exercises-expansion-02.json';
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import type { Attachment, Confidence, ExerciseDefinition, ExerciseIllustration, ExerciseLog, ExerciseTemplate, ID, LoadMode, MachineProfile, MovementSettings } from './types';

export const LIBRARY_KIND = 'ora.movement.exercise-library';
export const LIBRARY_VERSION = 1;
export const HOME_LOCATION = { id: 'home', name: 'Acasă' };

/* ---------- Verificări comune ---------- */

export type Obj = Record<string, unknown>;
export const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
export class ImportError extends Error {}
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const fail = (m: string): never => { throw new ImportError(m); };

export function str(x: unknown, where: string, max = 600): string {
  if (typeof x !== 'string' || !x.trim()) return fail(`${where}: lipsește textul.`);
  if (x.length > max) return fail(`${where}: textul e prea lung.`);
  return x;
}
export const optStr = (x: unknown, where: string, max = 1200) => (x == null || x === '' ? null : str(x, where, max));
export function idStr(x: unknown, where: string): string {
  if (typeof x !== 'string' || !ID_RE.test(x)) return fail(`${where}: identificator lipsă sau nevalid.`);
  return x;
}
export function int(x: unknown, where: string, min: number, max: number): number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < min || x > max) return fail(`${where}: trebuie un număr întreg între ${min} și ${max}.`);
  return x;
}
export function arr(x: unknown, where: string, max = 500): unknown[] {
  if (!Array.isArray(x)) return fail(`${where}: lista lipsește.`);
  if (x.length > max) return fail(`${where}: prea multe elemente.`);
  return x;
}
const strs = (x: unknown, where: string) => arr(x, where, 40).map((v, i) => str(v, `${where} ${i + 1}`));
export const httpsUrls = (x: unknown) => (Array.isArray(x) ? x : []).filter((u): u is string => typeof u === 'string' && /^https:\/\/[^\s<>"']+$/.test(u)).slice(0, 10);

export function parseJson(text: string): Obj {
  let o: unknown;
  try { o = JSON.parse(text); } catch { return fail('Fișierul nu este un JSON valid.'); }
  return isObj(o) ? o : fail('Fișierul nu are forma așteptată.');
}

/* ---------- Biblioteca ---------- */

export const LOAD_MODES: LoadMode[] = ['machine_displayed_kg', 'cable_stack_kg', 'dumbbell_each_kg', 'single_dumbbell_kg', 'total_kg', 'plate_total_kg', 'bodyweight_reps', 'bodyweight_hold', 'cardio_time'];
/** Unitatea, scrisă mereu lângă greutate. */
export const LOAD_LABEL: Record<LoadMode, string> = {
  machine_displayed_kg: 'kg afișate de aparat', cable_stack_kg: 'kg afișate la cablu', dumbbell_each_kg: 'kg per ganteră', single_dumbbell_kg: 'kg, o ganteră', total_kg: 'kg total', plate_total_kg: 'kg în discuri, total (fără sanie sau bară)',
  bodyweight_reps: 'greutatea corpului', bodyweight_hold: 'secunde de menținere', cardio_time: 'minute',
};
export const isCardio = (m?: LoadMode | null) => m === 'cardio_time';
export const isHold = (m?: LoadMode | null) => m === 'bodyweight_hold';
export const hasWeight = (m?: LoadMode | null) => !m || !['bodyweight_reps', 'bodyweight_hold', 'cardio_time'].includes(m);
/** Ce are reglaje și diferă de la o sală la alta. */
export const isMachine = (e: Pick<ExerciseDefinition, 'loadMode' | 'settingsFields' | 'initialConfidence'>) => e.initialConfidence !== 'new_non_machine' && (['machine_displayed_kg', 'cable_stack_kg', 'plate_total_kg'].includes(e.loadMode) || e.settingsFields.length > 0);

export const CATEGORY_LABEL: Record<ExerciseDefinition['category'], string> = { lower: 'Picioare și fesieri', upper: 'Partea superioară', core: 'Trunchi', cardio: 'Cardio', recovery: 'Mobilitate și stretching', other: 'Ale mele' };

export const SETTING_LABEL: Record<string, string> = {
  seat: 'Scaun', backrest: 'Spătar', footPlatform: 'Platforma pentru picioare', safetyStop: 'Opritor de siguranță', startAngle: 'Unghi de pornire', pad: 'Perne', thighPad: 'Suport coapse',
  ankleRoller: 'Rolă glezne', rangeOfMotion: 'Amplitudine', backSupport: 'Suport spate', hipPad: 'Pernă bazin', pulleyHeight: 'Înălțime scripete', ankleCuff: 'Manșetă gleznă', chestPad: 'Suport piept',
  handle: 'Mânere', speedKmh: 'Viteză (km/h)', inclinePercent: 'Înclinație (%)', level: 'Nivel', seatHeight: 'Înălțime șa', seatDistance: 'Distanță șa', resistance: 'Rezistență',
  sledWeightKnownKg: 'Greutatea saniei, dacă o știi (kg)', barWeightKnownKg: 'Greutatea barei, dacă o știi (kg)', barHeight: 'Înălțimea barei', benchHeight: 'Înălțimea băncii', platformHeight: 'Înălțimea platformei',
  shoulderPad: 'Suport umeri', platform: 'Platformă', bench: 'Bancă', footSupport: 'Suport picioare', rope: 'Frânghie',
};

const ASSET_RE = /^illustrations\/[a-z0-9-]+\.svg$/;
/** Doar resursele livrate cu aplicația; orice altă cale din fișier e ignorată. */
export const LOCAL_ASSETS: ReadonlySet<string> = new Set([bundled, expansion01, expansion02].flatMap((f) => f.exercises as { illustration: { asset: string } }[]).map((e) => e.illustration.asset));

export type LibraryItem = Omit<ExerciseDefinition, keyof import('./types').BaseEntity> & { id: ID };
export interface LibraryFile { schemaVersion: number; locations: { id: ID; name: string }[]; exercises: LibraryItem[]; warnings: string[]; /** extensie: adaugă doar ce lipsește, nu schimbă ce există */ addOnly?: boolean }

function parseIllustration(x: unknown, where: string, warnings: string[]): ExerciseIllustration | null {
  if (!isObj(x)) { warnings.push(`${where}: fără ilustrație.`); return null; }
  if (typeof x.asset !== 'string' || !ASSET_RE.test(x.asset) || !LOCAL_ASSETS.has(x.asset)) { warnings.push(`${where}: ilustrația nu există în aplicație.`); return null; }
  const width = int(x.width, `${where}, lățime`, 1, 8000), height = int(x.height, `${where}, înălțime`, 1, 8000);
  if (x.mode !== 'two_pose' && x.mode !== 'hold' && x.mode !== 'static_reference') return fail(`${where}: tip de ilustrație necunoscut.`);
  const frames = arr(x.frames, `${where}, cadre`, 4).map((f) => {
    if (!isObj(f)) return fail(`${where}: cadru nevalid.`);
    const r = { label: str(f.label, `${where}, cadru`, 80), x: int(f.x, where, 0, width), y: int(f.y, where, 0, height), width: int(f.width, where, 1, width), height: int(f.height, where, 1, height) };
    if (r.x + r.width > width || r.y + r.height > height) return fail(`${where}: cadrul iese din imagine.`);
    return r;
  });
  return { asset: x.asset, mode: x.mode, width, height, frames, verificationStatus: optStr(x.verificationStatus, where, 60) ?? 'illustrative_draft', note: optStr(x.note, where) };
}

/** `known`: exercițiile deja din aplicație, ca alternativele unei extensii să poată trimite și la ele. */
export function parseLibrary(raw: Obj, known: Iterable<ID> = []): LibraryFile {
  if (raw.kind !== LIBRARY_KIND) fail('Fișierul nu este o bibliotecă de exerciții Movement.');
  if (raw.schemaVersion !== LIBRARY_VERSION) fail(`Versiunea ${String(raw.schemaVersion)} a bibliotecii nu e cunoscută încă.`);
  const warnings: string[] = [];
  const seen = new Set<string>();
  const exercises = arr(raw.exercises, 'Exerciții').map((e, i): LibraryItem => {
    if (!isObj(e)) return fail(`Exercițiul ${i + 1}: nu are forma așteptată.`);
    const id = idStr(e.id, `Exercițiul ${i + 1}`);
    if (seen.has(id)) fail(`Exercițiul „${id}” apare de două ori.`);
    if (id.startsWith('custom-') && e.custom !== true) fail(`Exercițiul „${id}” folosește un identificator rezervat.`);
    seen.add(id);
    const name = str(e.name, id, 120);
    if (!['lower', 'upper', 'core', 'cardio', 'recovery', 'other'].includes(e.category as string)) fail(`${name}: categorie necunoscută.`);
    if (!LOAD_MODES.includes(e.loadMode as LoadMode)) fail(`${name}: modul de încărcare nu e cunoscut.`);
    const rest = isObj(e.restSeconds) ? e.restSeconds : {};
    const min = int(rest.min ?? 0, `${name}, pauză`, 0, 1800), max = int(rest.max ?? 0, `${name}, pauză`, 0, 1800);
    if (max < min) fail(`${name}: pauza maximă e mai mică decât cea minimă.`);
    return {
      id, name, nameRo: optStr(e.nameRo, name, 160) ?? '', category: e.category as LibraryItem['category'], equipment: optStr(e.equipment, name, 200) ?? '',
      initialConfidence: optStr(e.initialConfidence, name, 40) ?? 'new', muscles: strs(e.muscles ?? [], `${name}, mușchi`), setup: strs(e.setup ?? [], `${name}, pregătire`),
      execution: strs(e.execution ?? [], `${name}, execuție`), commonMistakes: strs(e.commonMistakes ?? [], `${name}, greșeli`),
      alternativeIds: arr(e.alternativeIds ?? [], name, 20).map((a) => idStr(a, `${name}, alternative`)), alternativeNote: optStr(e.alternativeNote, name),
      loadMode: e.loadMode as LoadMode, restSeconds: { min, max }, settingsFields: arr(e.settingsFields ?? [], name, 20).map((f) => str(f, name, 40)),
      illustration: e.custom === true ? null : parseIllustration(e.illustration, name, warnings),
      ...(typeof e.perSideDefault === 'boolean' ? { perSideDefault: e.perSideDefault } : {}),
      equipmentVerification: optStr(e.equipmentVerification, name, 80), sourceLinks: httpsUrls(e.sourceLinks), ...(e.custom === true ? { custom: true } : {}),
    };
  });
  if (!exercises.length) fail('Biblioteca nu conține exerciții.');
  const all = new Set([...seen, ...known]);
  for (const e of exercises) for (const a of e.alternativeIds) if (!all.has(a)) warnings.push(`${e.name}: alternativa „${a}” nu e în bibliotecă.`);
  const locations = (Array.isArray(raw.locationPresets) ? raw.locationPresets : []).filter(isObj).map((l) => ({ id: idStr(l.id, 'Locație'), name: str(l.name, 'Locație', 80) }));
  return { schemaVersion: LIBRARY_VERSION, locations, exercises, warnings, ...(raw.mergeMode === 'add_only_by_id' ? { addOnly: true } : {}) };
}

let builtIn: LibraryFile | null = null;
/** Biblioteca livrată: cele 18 exerciții inițiale + extensiile, unite după id (primul rămâne). */
export function builtInLibrary(): LibraryFile {
  if (builtIn) return builtIn;
  const base = parseLibrary(bundled as unknown as Obj);
  const have = new Set(base.exercises.map((e) => e.id));
  const out = { ...base, exercises: [...base.exercises], warnings: [...base.warnings] };
  for (const x of [expansion01, expansion02]) {
    const ext = parseLibrary(x as unknown as Obj, have);
    for (const e of ext.exercises) if (!have.has(e.id)) { have.add(e.id); out.exercises.push(e); }
    out.warnings.push(...ext.warnings);
  }
  return (builtIn = out);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const fieldsOf = (e: LibraryItem) => Object.keys(e).filter((k) => k !== 'id') as (keyof LibraryItem)[];

export interface LibraryPreview { added: LibraryItem[]; updated: LibraryItem[]; unchanged: number; warnings: string[]; newLocations: { id: ID; name: string }[] }
export function previewLibrary(store: Store, file: LibraryFile): LibraryPreview {
  const added: LibraryItem[] = [], updated: LibraryItem[] = [];
  let unchanged = 0;
  for (const e of file.exercises) {
    const cur = store.get('exercises', e.id);
    if (!cur) added.push(e);
    else if (!file.addOnly && fieldsOf(e).some((k) => !same(cur[k as keyof ExerciseDefinition], e[k]))) updated.push(e);
    else unchanged++;
  }
  const have = new Set(movementSettings(store)?.locations.map((l) => l.id) ?? []);
  return { added, updated, unchanged, warnings: file.warnings, newLocations: file.locations.filter((l) => !have.has(l.id)) };
}

/** Import atomic: adaugă și actualizează după id; nu șterge nimic și nu creează dubluri. */
export async function importLibrary(store: Store, file: LibraryFile, actor: 'user' | 'system' = 'user') {
  const st = await ensureMovementSettings(store);
  const p = previewLibrary(store, file);
  const ops: Op[] = [];
  for (const e of p.added) ops.push({ type: 'put', collection: 'exercises', record: { ...store.base('import', { id: e.id }), ...e } as ExerciseDefinition });
  for (const e of p.updated) { const { id, ...changes } = e; ops.push({ type: 'patch', collection: 'exercises', id, changes }); }
  if (p.newLocations.length) ops.push({ type: 'patch', collection: 'movementSettings', id: st.id, changes: { locations: [...st.locations, ...p.newLocations] } });
  if (ops.length) await store.commit({ actor, kind: 'movement.library', description: `Biblioteca de exerciții: ${p.added.length} noi, ${p.updated.length} actualizate`, ops });
  return p;
}

/* ---------- Setări ---------- */

const SETTINGS_ID = 'movement-settings';
export const movementSettings = (store: Store): MovementSettings | undefined => store.all('movementSettings')[0];

export async function ensureMovementSettings(store: Store): Promise<MovementSettings> {
  const cur = movementSettings(store);
  if (cur) return cur;
  const rec: MovementSettings = { ...store.base('system', { id: SETTINGS_ID }), locations: [...builtInLibrary().locations, HOME_LOCATION], defaultLocationId: builtInLibrary().locations[0]?.id ?? HOME_LOCATION.id, confidence: {}, lastProfile: {} };
  await store.commit({ actor: 'system', kind: 'movement.setup', description: 'Movement: setări', ops: [{ type: 'put', collection: 'movementSettings', record: rec }] });
  return movementSettings(store)!;
}

/** La prima deschidere pune în aplicație exercițiile lipsă; nu atinge nimic din ce există. */
export async function ensureMovement(store: Store) {
  await ensureMovementSettings(store);
  const missing = builtInLibrary().exercises.filter((e) => !store.get('exercises', e.id));
  if (missing.length) await importLibrary(store, { ...builtInLibrary(), locations: [], exercises: missing }, 'system');
}

export async function addLocation(store: Store, name: string) {
  const n = name.trim();
  if (!n) throw new Error('Dă un nume locației.');
  const st = await ensureMovementSettings(store);
  const ex = st.locations.find((l) => l.name.toLowerCase() === n.toLowerCase());
  if (ex) return ex.id;
  const id = `loc-${newId()}`;
  await store.commit({ actor: 'user', kind: 'movement.location', description: `Locație nouă: ${n}`, ops: [{ type: 'patch', collection: 'movementSettings', id: st.id, changes: { locations: [...st.locations, { id, name: n }] } }] });
  return id;
}

/* ---------- Gym Confidence ---------- */

export const CONFIDENCE_LABEL: Record<Confidence, string> = { learn: 'De învățat', familiar: 'În curs de familiarizare', confident: 'Îl folosesc cu încredere' };
/** „Familiar” din bibliotecă nu înseamnă că aparatul din sala ta e confirmat, deci nu pornește de la „cu încredere”. */
export function confidenceOf(st: MovementSettings | null | undefined, e: Pick<ExerciseDefinition, 'id' | 'initialConfidence'>): Confidence {
  return st?.confidence?.[e.id]?.level ?? (e.initialConfidence === 'familiar' ? 'familiar' : 'learn');
}
export async function setConfidence(store: Store, exerciseId: ID, level: Confidence, now = new Date()) {
  const st = await ensureMovementSettings(store);
  if (st.confidence[exerciseId]?.level === level) return;
  await store.commit({ actor: 'user', kind: 'movement.confidence', description: `Gym Confidence: ${CONFIDENCE_LABEL[level]}`, ops: [{ type: 'patch', collection: 'movementSettings', id: st.id, changes: { confidence: { ...st.confidence, [exerciseId]: { level, at: now.toISOString() } } } }] });
}

/* ---------- Exerciții proprii ---------- */

export interface CustomDraft { name: string; nameRo?: string; category: ExerciseDefinition['category']; loadMode: LoadMode; notes?: string; muscles?: string[]; equipment?: string; tips?: string }
const lines = (s?: string) => (s ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
/** Câmpurile pe care le completezi tu: un rând = un pas. */
const customFields = (d: CustomDraft) => ({ name: d.name.trim(), nameRo: d.nameRo?.trim() ?? '', category: d.category, loadMode: d.loadMode, equipment: d.equipment?.trim() ?? '', muscles: d.muscles ?? [], execution: lines(d.notes), commonMistakes: lines(d.tips) });
export async function addCustomExercise(store: Store, d: CustomDraft) {
  const name = d.name.trim();
  if (!name) throw new Error('Dă un nume exercițiului.');
  if (store.all('exercises').some((e) => e.name.toLowerCase() === name.toLowerCase())) throw new Error('Există deja un exercițiu cu acest nume.');
  const rec: ExerciseDefinition = {
    ...store.base('manual', { id: `custom-${newId().toLowerCase()}` }), initialConfidence: 'new', setup: [], ...customFields(d), alternativeIds: [], restSeconds: isCardio(d.loadMode) ? { min: 0, max: 0 } : { min: 60, max: 90 },
    settingsFields: d.loadMode === 'machine_displayed_kg' || d.loadMode === 'cable_stack_kg' || d.loadMode === 'plate_total_kg' ? ['seat', 'backrest', 'handle'] : [], illustration: null, sourceLinks: [], custom: true,
  };
  await store.commit({ actor: 'user', kind: 'movement.exercise', description: `Exercițiu nou: ${name}`, ops: [{ type: 'put', collection: 'exercises', record: rec }] });
  return rec;
}

/** Doar exercițiile create de tine. Istoricul păstrează numele de atunci. */
export async function editCustomExercise(store: Store, e: ExerciseDefinition, d: CustomDraft) {
  if (!e.custom) throw new Error('Exercițiile din bibliotecă nu se modifică.');
  const f = customFields(d);
  if (!f.name) throw new Error('Dă un nume exercițiului.');
  if (store.all('exercises').some((x) => x.id !== e.id && x.name.toLowerCase() === f.name.toLowerCase())) throw new Error('Există deja un exercițiu cu acest nume.');
  await store.commit({ actor: 'user', kind: 'movement.exercise', description: `Exercițiu modificat: ${f.name}`, ops: [{ type: 'patch', collection: 'exercises', id: e.id, changes: f }] });
  return { ...e, ...f };
}
/** Sesiunile și șabloanele au copia lor, deci rămân întregi; dispare doar fișa din bibliotecă. */
export function deleteCustomExercise(store: Store, e: ExerciseDefinition) {
  if (!e.custom) return Promise.reject(new Error('Exercițiile din bibliotecă nu se șterg.'));
  return store.commit({ actor: 'user', kind: 'movement.exercise', description: `Exercițiu șters: ${e.name}`, ops: [{ type: 'delete', collection: 'exercises', id: e.id }] });
}

/* ---------- Filtre ---------- */

export const MUSCLES = ['Fesieri', 'Coapse, față', 'Coapse, spate', 'Interiorul coapselor', 'Gambe', 'Spate', 'Piept', 'Umeri', 'Brațe', 'Abdomen și trunchi'] as const;
const MUSCLE_RE: [RegExp, (typeof MUSCLES)[number]][] = [[/fesier/, 'Fesieri'], [/cvadriceps|^picioare/, 'Coapse, față'], [/ischiogamb/, 'Coapse, spate'], [/adductor/, 'Interiorul coapselor'], [/gamb/, 'Gambe'], [/dorsal|spate|extensori|coloana|toracic/, 'Spate'], [/piept/, 'Piept'], [/deltoi|umeri|umarul/, 'Umeri'], [/biceps|triceps/, 'Brațe'], [/abdomen|trunchi|stabiliz|oblici|^core$/, 'Abdomen și trunchi']];
/** Grupele unui exercițiu, din numele mușchilor. „Cvadriceps” și „biceps” nu se confundă. */
export function muscleGroups(e: Pick<ExerciseDefinition, 'muscles'>): string[] {
  const out = new Set<string>();
  for (const m of e.muscles) { const t = fold(m); if ((MUSCLES as readonly string[]).includes(m)) { out.add(m); continue; } for (const [re, g] of MUSCLE_RE) if (re.test(t) && !(g === 'Brațe' && /cvadriceps/.test(t))) { out.add(g); break; } }
  return [...out];
}
export const EQUIPMENT = ['Aparat', 'Cablu', 'Gantere', 'Bară sau discuri', 'Fără greutate', 'Cardio'] as const;
export const equipmentOf = (e: Pick<ExerciseDefinition, 'loadMode'>): (typeof EQUIPMENT)[number] => (e.loadMode === 'machine_displayed_kg' ? 'Aparat' : e.loadMode === 'cable_stack_kg' ? 'Cablu' : e.loadMode === 'dumbbell_each_kg' || e.loadMode === 'single_dumbbell_kg' ? 'Gantere' : e.loadMode === 'cardio_time' ? 'Cardio' : e.loadMode === 'total_kg' || e.loadMode === 'plate_total_kg' ? 'Bară sau discuri' : 'Fără greutate');
export interface LibraryFilter { q?: string; muscle?: string | null; equipment?: string | null; category?: ExerciseDefinition['category'] | null; mine?: boolean }
export function filterExercises(xs: ExerciseDefinition[], f: LibraryFilter) {
  return searchExercises(xs, f.q ?? '').filter((e) => (!f.muscle || muscleGroups(e).includes(f.muscle)) && (!f.equipment || equipmentOf(e) === f.equipment) && (!f.category || e.category === f.category) && (!f.mine || !!e.custom));
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function searchExercises(xs: ExerciseDefinition[], q: string) {
  const t = fold(q.trim());
  return t ? xs.filter((e) => fold(`${e.name} ${e.nameRo} ${e.muscles.join(' ')} ${e.equipment}`).includes(t)) : xs;
}

/** Un rând nou într-o sesiune sau într-un șablon, cu valori obișnuite (fără greutate inventată). */
export function entryFor(e: ExerciseDefinition, section: 'warmup' | 'main' | 'cooldown' = 'main', from?: ExerciseTemplate | null): ExerciseTemplate {
  const base = { id: newId(), name: e.name, exerciseId: e.id, section, loadMode: e.loadMode, weight: null, perSide: from && from.exerciseId === e.id ? from.perSide : (e.perSideDefault ?? ['dead-bug', 'cable-kickback'].includes(e.id)), optional: from?.optional ?? false };
  if (isCardio(e.loadMode)) return { ...base, sets: 1, reps: null, minutesMin: from?.minutesMin ?? 10, minutesMax: from?.minutesMax ?? from?.minutesMin ?? 10, effort: from?.effort ?? 'ușoară', restSec: null };
  const sets = from && !isCardio(from.loadMode) ? from.sets : 2;
  if (isHold(e.loadMode)) return { ...base, sets, reps: null, secondsMin: from?.secondsMin ?? 20, secondsMax: from?.secondsMax ?? 30, restSec: e.restSeconds.min, restMaxSec: e.restSeconds.max };
  return { ...base, sets, reps: from?.reps ?? 10, repsMax: from?.repsMax ?? from?.reps ?? 12, restSec: e.restSeconds.min, restMaxSec: e.restSeconds.max };
}

export function planText(e: ExerciseTemplate): string {
  const range = (a?: number | null, b?: number | null) => (a == null && b == null ? '' : a != null && b != null && a !== b ? `${a}–${b}` : String(a ?? b));
  const side = e.perSide ? ' pe fiecare parte' : '';
  if (isCardio(e.loadMode) || e.minutesMin != null) return `${range(e.minutesMin, e.minutesMax)} min${e.effort ? ` · intensitate ${e.effort}` : ''}${e.notes ? ` · ${e.notes}` : ''}`;
  const n = `${e.sets} × `;
  if (isHold(e.loadMode) || e.secondsMin != null) return `${n}${range(e.secondsMin, e.secondsMax)} s${side}`;
  const r = range(e.reps, e.repsMax);
  return r ? `${n}${r}${side || ' repetări'}` : `${e.sets} ${e.sets === 1 ? 'serie' : 'serii'}`;
}

/* ---------- Aparatele din fiecare sală ---------- */

export type ProfileDraft = Pick<MachineProfile, 'exerciseId' | 'locationId' | 'name' | 'brand' | 'model' | 'qrUrl' | 'settings' | 'notes' | 'photo' | 'confidence'>;
export async function saveProfile(store: Store, d: ProfileDraft, id?: ID) {
  const name = d.name.trim();
  if (!name) throw new Error('Dă un nume aparatului (ex. Leg Press A).');
  const settings = Object.fromEntries(Object.entries(d.settings).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  const clean = { ...d, name, settings, brand: d.brand?.trim() || null, model: d.model?.trim() || null, qrUrl: d.qrUrl?.trim() || null, notes: d.notes?.trim() || null };
  if (store.all('machineProfiles').some((p) => p.id !== id && p.exerciseId === d.exerciseId && p.locationId === d.locationId && p.name.toLowerCase() === name.toLowerCase())) throw new Error('Ai deja un aparat cu acest nume în locația asta.');
  if (id) {
    await store.commit({ actor: 'user', kind: 'movement.machine', description: `Aparat actualizat: ${name}`, ops: [{ type: 'patch', collection: 'machineProfiles', id, changes: clean }] });
    return id;
  }
  const rec: MachineProfile = { ...store.base('manual'), ...clean };
  const st = await ensureMovementSettings(store);
  await store.commit({ actor: 'user', kind: 'movement.machine', description: `Aparat nou: ${name}`, ops: [{ type: 'put', collection: 'machineProfiles', record: rec }, { type: 'patch', collection: 'movementSettings', id: st.id, changes: { lastProfile: { ...st.lastProfile, [`${d.exerciseId}|${d.locationId}`]: rec.id } } }] });
  return rec.id;
}
/** Istoricul păstrează greutățile; dispare doar fișa aparatului. */
export const deleteProfile = (store: Store, p: MachineProfile) => store.commit({ actor: 'user', kind: 'movement.machine', description: `Aparat șters: ${p.name}`, ops: [{ type: 'delete', collection: 'machineProfiles', id: p.id }] });

export function profilesFor(profiles: MachineProfile[], exerciseId?: ID | null, locationId?: ID | null) {
  return profiles.filter((p) => p.exerciseId === exerciseId && (locationId === undefined || p.locationId === locationId));
}
export function defaultProfileId(profiles: MachineProfile[], st: MovementSettings | null | undefined, exerciseId: ID | null | undefined, locationId: ID | null | undefined): ID | null {
  if (!exerciseId || !locationId) return null;
  const mine = profilesFor(profiles, exerciseId, locationId);
  const key = `${exerciseId}|${locationId}`;
  if (st?.lastProfile && key in st.lastProfile) { const last = st.lastProfile[key]; if (last === null || mine.some((p) => p.id === last)) return last; }
  return mine.length === 1 ? mine[0].id : null;
}

/** Greutățile se compară doar în aceeași serie: exercițiu + locație + aparat + felul în care se citesc kilogramele. */
export function seriesKey(e: Pick<ExerciseLog, 'key' | 'exerciseId' | 'machineProfileId' | 'loadMode'>, locationId?: ID | null) {
  return e.exerciseId ? `${e.exerciseId}|${locationId ?? ''}|${e.machineProfileId ?? ''}|${e.loadMode ?? ''}` : e.key;
}
export type { Attachment };
