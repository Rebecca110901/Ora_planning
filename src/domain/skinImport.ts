/**
 * Importul unei rutine Skin Ritual dintr-un fișier JSON („ora.skin-ritual.transfer”).
 *
 * - produsele se potrivesc după brand + nume sau alias, fără duplicate; poza, data deschiderii,
 *   valabilitatea și observațiile rămân;
 * - programul devine o versiune nouă, valabilă de azi → istoricul folosește versiunile vechi;
 * - o rutină deja începută azi rămâne cum era;
 * - totul se salvează într-o singură acțiune, care se poate anula din Setări.
 */
import { newId } from '@/data/ids';
import type { Op, Store } from '@/data/store';
import { logFor, resolveDay, scheduleFor, SEED_PRODUCTS, type SkinData } from './skin';
import { addDays, weekday } from './time';
import type { ID, LocalDate, SkinActive, SkinCategory, SkinDayLog, SkinDayTemplate, SkinPlan, SkinProduct, SkinProductStatus, SkinSchedule, SkinSlot, SkinStep } from './types';

interface FileStep { productId: string; optional?: boolean; instructions?: string }
interface FileRoutine { title: string; steps: FileStep[] }
interface FileProduct { id: string; name: string; brand?: string; category: string; status: string; aliases?: string[]; instructions?: string }
export interface SkinRitualFile {
  format: string; schemaVersion: number; title: string;
  products: FileProduct[];
  weeklyRoutine: { day: string; morning: FileRoutine; evening: FileRoutine }[];
  alternatingSunday?: { day: string; intervalWeeks: number; anchorDate?: string | null; alternateEvening: FileRoutine; skipIf?: string } | null;
  occasional?: { productId: string; frequency?: string; replaces?: string }[];
  transition?: { initialDays?: number; instructions?: string; fallbackEvening?: FileRoutine; retinolCondition?: string } | null;
  rules?: string[];
  tracking?: { photoIntervalDays?: number; reviewAfterWeeks?: number } | null;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const CATEGORY: Record<string, SkinCategory> = {
  'demachiere': 'micellar', 'curatare': 'cleanser', 'exfoliere': 'exfoliant', 'crema': 'moisturizer', 'fiola ser': 'ampoule', 'esenta': 'essence', 'ser': 'serum',
  'zona ochilor': 'eye', 'protectie solara': 'spf', 'machiaj': 'makeup', 'masca de noapte crema': 'sleeping_pack', 'masca de fata': 'mask', 'toner': 'toner',
};
const STATUS: Record<string, SkinProductStatus> = { existing: 'in_use', new: 'in_use', existing_or_add: 'in_use', occasional: 'occasional', reserve: 'reserve', paused: 'paused' };

export const norm = (s?: string | null) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function parseSkinFile(text: string): SkinRitualFile {
  let f: SkinRitualFile;
  try { f = JSON.parse(text); } catch { throw new Error('Fișierul nu este un JSON valid.'); }
  if (f?.format !== 'ora.skin-ritual.transfer') throw new Error('Fișierul nu este o rutină Skin Ritual pentru Ora.');
  if (f.schemaVersion !== 1) throw new Error(`Versiunea ${f.schemaVersion} a formatului nu e cunoscută încă.`);
  if (!Array.isArray(f.products) || !Array.isArray(f.weeklyRoutine)) throw new Error('Lipsesc produsele sau programul săptămânal.');
  const ids = new Set<string>();
  for (const p of f.products) {
    if (!p?.id || !p.name?.trim()) throw new Error('Un produs nu are nume sau identificator.');
    if (ids.has(p.id)) throw new Error(`Produsul „${p.id}” apare de două ori.`);
    if (!STATUS[p.status]) throw new Error(`Status necunoscut la ${p.name}: ${p.status}.`);
    ids.add(p.id);
  }
  const check = (r: FileRoutine | undefined, where: string) => {
    if (!r || !Array.isArray(r.steps) || !r.steps.length) throw new Error(`Rutina lipsește: ${where}.`);
    for (const s of r.steps) if (!ids.has(s.productId)) throw new Error(`Produs necunoscut în ${where}: ${s.productId}.`);
  };
  for (const day of DAYS) {
    const found = f.weeklyRoutine.filter((x) => x.day === day);
    if (found.length !== 1) throw new Error(`Programul trebuie să aibă fiecare zi o singură dată (${day}).`);
    check(found[0].morning, `${day}, dimineața`);
    check(found[0].evening, `${day}, seara`);
  }
  if (f.alternatingSunday) {
    if (!DAYS.includes(f.alternatingSunday.day) || !(f.alternatingSunday.intervalWeeks >= 1)) throw new Error('Alternarea nu are o zi sau un interval valid.');
    check(f.alternatingSunday.alternateEvening, 'seara alternativă');
  }
  if (f.transition?.fallbackEvening) check(f.transition.fallbackEvening, 'seara de acomodare');
  for (const o of f.occasional ?? []) if (!ids.has(o.productId)) throw new Error(`Produs ocazional necunoscut: ${o.productId}.`);
  return f;
}

/** Produsul din inventar care corespunde celui din fișier. */
export function matchProduct(fp: FileProduct, products: SkinProduct[], taken: ReadonlySet<ID> = new Set()): SkinProduct | null {
  const free = products.filter((p) => !p.deletedAt && !taken.has(p.id));
  const brand = norm(fp.brand), name = norm(fp.name);
  const full = `${brand} ${name}`.trim();
  const sameBrand = (p: SkinProduct) => norm(p.brand) === brand;
  return free.find((p) => sameBrand(p) && [name, full].includes(norm(p.name)))
    // brandul scris în numele produsului
    ?? free.find((p) => !norm(p.brand) && (norm(p.name) === full || (!!brand && norm(p.name) === brand && p.category === CATEGORY[norm(fp.category)])))
    // aliasul e un nume generic: nu preia fișa unui produs de la alt brand
    ?? free.find((p) => (!norm(p.brand) || sameBrand(p)) && (fp.aliases ?? []).some((a) => norm(a) === norm(p.name)))
    ?? null;
}

function guessActives(fp: FileProduct): SkinActive[] {
  const n = norm(fp.name), out: SkinActive[] = [];
  if (CATEGORY[norm(fp.category)] === 'exfoliant' || /\b(bha|aha|pha)\b/.test(n) || /alti exfolianti/.test(norm(fp.instructions))) out.push('exfoliant');
  if (/retin(ol|al)/.test(n)) out.push('retinoid');
  if (/hyaluron/.test(n)) out.push('hyaluronic');
  if (/centella/.test(n)) out.push('centella');
  if (/niacinamid/.test(n)) out.push('niacinamide');
  if (/ceramid/.test(n)) out.push('ceramides');
  if (/peptid/.test(n)) out.push('peptides');
  if (/vita(min)? c\b/.test(n)) out.push('vitamin_c');
  return out;
}

export interface SkinImportPreview {
  file: SkinRitualFile;
  added: FileProduct[];
  matched: { file: FileProduct; product: SkinProduct; renamed: boolean }[];
  /** Produse din program pe care fișierul le amână până sunt bine tolerate. */
  conditional: FileProduct[];
  transitionUntil: LocalDate | null;
  firstExfoliant: LocalDate | null;
  /** Date posibile pentru prima seară alternativă; prima e cea propusă. */
  anchors: LocalDate[];
  alreadyActive: boolean;
}

export function previewSkinImport(file: SkinRitualFile, d: SkinData, today: LocalDate): SkinImportPreview {
  const taken = new Set<ID>();
  const added: FileProduct[] = [], matched: SkinImportPreview['matched'] = [];
  for (const fp of file.products) {
    const p = matchProduct(fp, d.products, taken);
    if (p) { taken.add(p.id); matched.push({ file: fp, product: p, renamed: norm(p.name) !== norm(fp.name) }); } else added.push(fp);
  }
  const days = file.transition?.initialDays ?? 0;
  const transitionUntil = days > 0 ? addDays(today, days) : null;
  const exf = new Set(file.products.filter((p) => CATEGORY[norm(p.category)] === 'exfoliant').map((p) => p.id));
  const exfDays = new Set(file.weeklyRoutine.filter((x) => x.evening.steps.some((s) => exf.has(s.productId))).map((x) => DAYS.indexOf(x.day)));
  const nextOn = (from: LocalDate, ok: (wd: number) => boolean) => { let x = from; for (let i = 0; i < 7 && !ok(weekday(x)); i++) x = addDays(x, 1); return x; };
  const firstExfoliant = exfDays.size ? nextOn(transitionUntil ?? today, (wd) => exfDays.has(wd)) : null;
  const alt = file.alternatingSunday;
  // și exfoliantul are nevoie de acomodare: încă un interval inițial după prima lui folosire
  const first = alt ? nextOn(addDays(firstExfoliant ?? transitionUntil ?? today, firstExfoliant ? days : 0), (wd) => wd === DAYS.indexOf(alt.day)) : null;
  const inProgram = new Set(file.weeklyRoutine.flatMap((x) => [...x.morning.steps, ...x.evening.steps]).map((s) => s.productId));
  return {
    file, added, matched, transitionUntil, firstExfoliant,
    conditional: file.products.filter((p) => inProgram.has(p.id) && /altfel introdu ulterior/.test(norm(p.instructions))),
    anchors: first ? [0, 1, 2, 3].map((i) => addDays(first, i * 7)) : [],
    alreadyActive: scheduleFor(d.schedules, today)?.plan?.title === file.title,
  };
}

export interface SkinImportOptions { anchor: LocalDate | null; /** Id-uri din fișier. */ hold: string[] }

export async function importSkinRitual(store: Store, d: SkinData, today: LocalDate, file: SkinRitualFile, opts: SkinImportOptions) {
  const pv = previewSkinImport(file, d, today);
  const settings = store.all('skinSettings')[0];
  if (!settings) throw new Error('Skin Ritual nu e încă pregătit. Deschide secțiunea și încearcă din nou.');
  const ops: Op[] = [];
  const ids = new Map<string, ID>();
  const occasional = new Map((file.occasional ?? []).map((o) => [o.productId, [o.frequency, o.replaces && `înlocuiește ${o.replaces}`].filter(Boolean).join('; ')]));
  const status = (fp: FileProduct) => (occasional.has(fp.id) ? 'occasional' as const : STATUS[fp.status]);

  for (const { file: fp, product: p } of pv.matched) {
    ids.set(fp.id, p.id);
    const seed = SEED_PRODUCTS.find((s) => s.key === p.seedKey);
    const usage = fp.instructions?.trim() || p.usage || null;
    const notes = [p.notes?.trim(), occasional.get(fp.id)];
    // instrucțiunile scrise de ea nu se pierd: trec în observații
    if (p.usage?.trim() && p.usage !== seed?.usage && p.usage.trim() !== usage) notes.push(`Instrucțiuni anterioare: ${p.usage.trim()}`);
    const saysAmount = /picatur|pompit|bob de/.test(norm(fp.instructions));
    ops.push({ type: 'patch', collection: 'skinProducts', id: p.id, changes: {
      name: fp.name.trim(), brand: fp.brand?.trim() || p.brand || null, status: status(fp), usage,
      amount: saysAmount && p.amount === seed?.amount ? null : p.amount ?? null,
      notes: [...new Set(notes.filter(Boolean))].filter((x, i, xs) => i === 0 || !xs[0]!.includes(x!)).join('\n') || null,
    } });
  }
  for (const fp of pv.added) {
    const actives = guessActives(fp);
    const rec: SkinProduct = {
      ...store.base('import'), name: fp.name.trim(), brand: fp.brand?.trim() || null, category: CATEGORY[norm(fp.category)] ?? 'other', actives,
      usage: fp.instructions?.trim() || null, notes: occasional.get(fp.id) || null, status: status(fp), photo: null, openedOn: null, paoMonths: null,
      preferredSlot: actives.includes('exfoliant') || actives.includes('retinoid') ? 'evening' : null,
    };
    ids.set(fp.id, rec.id);
    ops.push({ type: 'put', collection: 'skinProducts', record: rec });
  }

  // Același produs are același id de pas în toate serile: bifele rămân când masca e amânată.
  const batch = newId();
  const usageOf = new Map(file.products.map((p) => [p.id, p.instructions?.trim()]));
  const steps = (r: FileRoutine, slot: SkinSlot): SkinStep[] => {
    const seen = new Map<string, number>();
    return r.steps.map((s) => {
      const n = seen.get(s.productId) ?? 0;
      seen.set(s.productId, n + 1);
      const own = s.instructions?.trim();
      return { id: `${batch}-${slot}-${s.productId}${n ? `-${n}` : ''}`, productId: ids.get(s.productId)!, optional: !!s.optional, note: own && own !== usageOf.get(s.productId) ? own : null };
    });
  };
  const days: SkinDayTemplate[] = DAYS.map((day) => {
    const x = file.weeklyRoutine.find((w) => w.day === day)!;
    return { theme: x.morning.title, eveningTheme: x.evening.title, morning: steps(x.morning, 'morning'), evening: steps(x.evening, 'evening'), eveningAlt: null };
  });
  const alt = file.alternatingSunday;
  if (opts.anchor && alt && weekday(opts.anchor) !== DAYS.indexOf(alt.day)) throw new Error('Data măștii nu cade în ziua potrivită.');
  const t = file.transition;
  const plan: SkinPlan = {
    title: file.title, startedOn: today, transitionUntil: pv.transitionUntil, transitionNote: t?.instructions ?? null,
    alternate: alt ? { weekday: DAYS.indexOf(alt.day), intervalWeeks: alt.intervalWeeks, anchor: opts.anchor, theme: alt.alternateEvening.title, steps: steps(alt.alternateEvening, 'evening'), skipNote: alt.skipIf ?? null } : null,
    held: opts.hold.map((x) => ids.get(x)).filter((x): x is ID => !!x),
    rules: [...(file.rules ?? []), ...(t?.retinolCondition ? [`Retinol: ${t.retinolCondition}`] : [])],
    photoIntervalDays: file.tracking?.photoIntervalDays ?? null,
    reviewOn: file.tracking?.reviewAfterWeeks ? addDays(today, file.tracking.reviewAfterWeeks * 7) : null,
  };
  const cur = scheduleFor(d.schedules, today);
  const rec: SkinSchedule = {
    ...store.base('import'), validFrom: today, days, plan,
    hydrationEvening: t?.fallbackEvening ? steps(t.fallbackEvening, 'evening') : cur?.hydrationEvening ?? [],
    hydrationTheme: t?.fallbackEvening?.title ?? cur?.hydrationTheme ?? null,
  };
  ops.push({ type: 'put', collection: 'skinSchedules', record: rec });

  // Ce ai început deja azi rămâne pe rutina veche.
  const log = logFor(d.logs, today);
  if (log) {
    const now = resolveDay({ ...d, settings: d.settings ? { ...d.settings, recovery: [] } : null }, today);
    const pin = (slot: SkinSlot) => { const l = log[slot]; return l && !l.steps && (l.done.length || l.skipped.length) ? { [slot]: { ...l, steps: now[slot].steps } } : {}; };
    const changes: Partial<SkinDayLog> = { ...pin('morning'), ...pin('evening') };
    if (Object.keys(changes).length) ops.push({ type: 'patch', collection: 'skinDayLogs', id: log.id, changes });
  }
  await store.commit({ actor: 'user', kind: 'skin.import', description: `Rutină importată: ${file.title}`, ops });
  return { added: pv.added.length, updated: pv.matched.length };
}
