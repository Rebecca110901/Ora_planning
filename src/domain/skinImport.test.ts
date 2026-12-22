import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import {
  checkRoutine, checkWeek, completeSlot, copyTemplateDay, dayProgress, deleteProduct, ensureSkinDefaults, extendTransition, nextAlternate, productUsage, rangeStats,
  resolveDay, saveProduct, setAlternateAnchor, setHeld, setPostponed, setRecovery, setTemplateSteps, skinData, toggleStep,
} from './skin';
import { importSkinRitual, matchProduct, parseSkinFile, previewSkinImport, type SkinRitualFile } from './skinImport';

let store: Store;
const TODAY = '2026-12-22'; // marți
const data = () => skinData((k) => store.all(k));
const names = (date: string, slot: 'morning' | 'evening') => resolveDay(data(), date)[slot].steps.map((s) => store.get('skinProducts', s.productId)!.name);

const P = (id: string, name: string, brand: string, category: string, status = 'existing', extra = {}) => ({ id, name, brand, category, status, aliases: [] as string[], instructions: `Aplică ${name}.`, ...extra });
const st = (...xs: string[]) => xs.map((x) => ({ productId: x.replace('?', ''), optional: x.endsWith('?') }));
const day = (d: string, evening: string[], morning = ['gel', 'glow', 'spf']) => ({ day: d, morning: { title: `AM ${d}`, steps: st(...morning) }, evening: { title: `PM ${d}`, steps: st(...evening) } });
const FILE = (): SkinRitualFile => ({
  format: 'ora.skin-ritual.transfer', schemaVersion: 1, title: 'Rutină test',
  products: [
    P('gel', 'Gel Nou', 'Marca', 'Curățare', 'new', { aliases: ['Gel de curățare'] }),
    P('bha', 'BHA Liquid', 'Marca', 'Exfoliere', 'new'),
    P('crema', 'Cremă calmă', 'Marca', 'Cremă', 'new'),
    P('centella', 'Madagascar Centella Ampoule', 'SKIN1004', 'Fiolă / ser', 'existing', { instructions: '2–3 picături, delicat.' }),
    P('glow', 'Glow Rich Serum', 'Sereskin', 'Ser'),
    P('brighten', 'Brighten Rich Serum', 'Sereskin', 'Ser', 'existing', { instructions: 'Doar dacă e tolerat, altfel introdu ulterior.' }),
    P('retinol', 'Resurfacing Retinol Serum', 'CeraVe', 'Ser'),
    P('spf', 'Protecție 50', 'Marca', 'Protecție solară', 'existing', { aliases: ['SPF 50'] }),
    P('masca', 'Mască de orez', 'Marca', 'Mască de față', 'existing_or_add'),
    P('argila', 'Mască cu argilă', 'Marca', 'Mască de față', 'existing_or_add', { instructions: 'Nu cu alți exfolianți.' }),
    P('toner', 'Poremizing Clear Toner', 'SKIN1004', 'Toner', 'reserve'),
    P('vitac', 'Deep Vita C Capsule Cream', 'Medicube', 'Cremă', 'paused'),
  ],
  weeklyRoutine: [
    day('monday', ['gel', 'retinol', 'crema']), day('tuesday', ['gel', 'centella', 'crema'], ['gel', 'brighten', 'spf']), day('wednesday', ['gel', 'bha', 'crema']),
    day('thursday', ['gel', 'centella', 'crema']), day('friday', ['gel', 'retinol', 'crema']), day('saturday', ['gel', 'centella', 'crema']), day('sunday', ['gel', 'centella', 'crema']),
  ],
  alternatingSunday: { day: 'sunday', intervalWeeks: 2, anchorDate: null, alternateEvening: { title: 'Spa', steps: st('gel', 'masca', 'crema') } },
  occasional: [{ productId: 'argila', frequency: 'la nevoie' }],
  transition: { initialDays: 7, fallbackEvening: { title: 'Calmare', steps: st('gel', 'centella', 'crema') } },
  rules: ['O regulă'], tracking: { photoIntervalDays: 14, reviewAfterWeeks: 12 },
});
const run = (anchor: string | null = '2027-01-10', hold = ['brighten'], f = FILE()) => importSkinRitual(store, data(), TODAY, f, { anchor, hold });

beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  await ensureSkinDefaults(store);
});

describe('import rutină', () => {
  it('fără duplicate; poza, data deschiderii și notele rămân', async () => {
    const c = store.all('skinProducts').find((p) => p.seedKey === 'centella')!;
    await saveProduct(store, { ...c, openedOn: '2026-10-01', paoMonths: 12, usage: 'Cum fac eu' }, c.id);
    expect(await run()).toEqual({ added: 4, updated: 8 });
    expect(store.all('skinProducts')).toHaveLength(21);
    const after = store.get('skinProducts', c.id)!;
    expect(after).toMatchObject({ openedOn: '2026-10-01', paoMonths: 12, usage: '2–3 picături, delicat.' });
    expect(after.notes).toMatch(/Varianta aurie[\s\S]*Cum fac eu/);
    const gel = store.all('skinProducts').find((p) => p.seedKey === 'cleanser')!;
    expect(gel).toMatchObject({ name: 'Gel Nou', brand: 'Marca' });
    await run();
    expect(store.all('skinProducts')).toHaveLength(21);
  });

  it('aliasul generic nu preia un produs de la alt brand', () => {
    const p = { ...store.all('skinProducts').find((x) => x.seedKey === 'cleanser')!, brand: 'Alt brand' };
    expect(matchProduct(FILE().products[0], [p])).toBeNull();
  });

  it('statusurile și exfoliantul', async () => {
    await run();
    const by = (n: string) => store.all('skinProducts').find((p) => p.name === n)!;
    expect(by('Mască cu argilă').status).toBe('occasional');
    expect(by('Mască cu argilă').actives).toContain('exfoliant');
    expect(by('Mască de orez')).toMatchObject({ status: 'in_use', category: 'mask' });
    expect(by('Poremizing Clear Toner').status).toBe('reserve');
    expect(by('Deep Vita C Capsule Cream').status).toBe('paused');
    expect(by('BHA Liquid').actives).toContain('exfoliant');
    expect(checkRoutine('evening', [{ id: 'a', productId: by('Deep Vita C Capsule Cream').id }], data().products).some((w) => /pauză/.test(w.text))).toBe(true);
  });

  it('istoricul și rutina începută azi rămân neatinse', async () => {
    await completeSlot(store, '2026-12-21', 'evening', resolveDay(data(), '2026-12-21').evening.steps);
    const m = resolveDay(data(), TODAY).morning.steps;
    await completeSlot(store, TODAY, 'morning', m);
    const before = rangeStats(data(), '2026-12-14', TODAY, TODAY);
    const past = resolveDay(data(), '2026-12-16');
    await run();
    const after = rangeStats(data(), '2026-12-14', TODAY, TODAY);
    expect({ m: after.morning, e: after.evening, a: after.actives }).toEqual({ m: before.morning, e: before.evening, a: before.actives });
    expect(resolveDay(data(), '2026-12-16')).toEqual(past);
    expect(resolveDay(data(), TODAY).morning.steps).toEqual(m);
    expect(names(TODAY, 'evening')).toEqual(['Gel Nou', 'Madagascar Centella Ampoule', 'Cremă calmă']);
  });

  it('importul se poate anula dintr-o singură acțiune', async () => {
    const before = resolveDay(data(), '2026-12-24');
    await run();
    await store.undo(store.history(1)[0].id);
    expect(store.all('skinProducts')).toHaveLength(17);
    expect(resolveDay(data(), '2026-12-24')).toEqual(before);
  });

  it('fișiere greșite sunt refuzate', () => {
    expect(() => parseSkinFile('{')).toThrow(/JSON/);
    expect(() => parseSkinFile('{"format":"x"}')).toThrow(/Skin Ritual/);
    const f = FILE(); f.weeklyRoutine[0].evening.steps[0].productId = 'nimic';
    expect(() => parseSkinFile(JSON.stringify(f))).toThrow(/necunoscut/);
    const g = FILE(); g.weeklyRoutine.pop();
    expect(() => parseSkinFile(JSON.stringify(g))).toThrow(/fiecare zi/);
    expect(parseSkinFile(JSON.stringify(FILE())).title).toBe('Rutină test');
  });
});

describe('acomodare și așteptare', () => {
  it('prima miercuri e calmantă; exfoliantul începe după 7 zile; se poate prelungi', async () => {
    const pv = previewSkinImport(FILE(), data(), TODAY);
    expect(pv).toMatchObject({ transitionUntil: '2026-12-29', firstExfoliant: '2026-12-30' });
    expect(pv.anchors[0]).toBe('2027-01-10');
    expect(pv.conditional.map((x) => x.id)).toEqual(['brighten']);
    await run();
    expect(resolveDay(data(), '2026-12-23').evening.source).toBe('transition');
    expect(resolveDay(data(), '2026-12-23').themes).toEqual({ morning: 'AM wednesday', evening: 'Calmare' });
    expect(names('2026-12-23', 'evening')).not.toContain('BHA Liquid');
    expect(names('2026-12-30', 'evening')).toContain('BHA Liquid');
    expect(checkWeek(data(), '2026-12-28')).toEqual([]);
    await extendTransition(store, data(), TODAY);
    expect(names('2026-12-30', 'evening')).not.toContain('BHA Liquid');
    expect(names('2027-01-06', 'evening')).toContain('BHA Liquid');
  });

  it('produsul în așteptare nu apare și nu contează, până e reintrodus', async () => {
    await run();
    expect(names('2026-12-29', 'morning')).toEqual(['Gel Nou', 'Protecție 50']);
    expect(resolveDay(data(), '2026-12-29').morning.held).toHaveLength(1);
    const b = store.all('skinProducts').find((p) => p.name === 'Brighten Rich Serum')!;
    await setHeld(store, data(), '2026-12-25', b.id, false);
    expect(names('2026-12-29', 'morning')).toEqual(['Gel Nou', 'Brighten Rich Serum', 'Protecție 50']);
  });
});

describe('duminica alternativă', () => {
  const sundays = ['2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31', '2027-02-07'];
  const src = () => sundays.map((x) => resolveDay(data(), x).evening.source);

  it('alternează singură la două săptămâni', async () => {
    await run();
    expect(src()).toEqual(['template', 'alternate', 'template', 'alternate', 'template', 'alternate']);
    expect(resolveDay(data(), '2027-01-10').themes.evening).toBe('Spa');
  });

  it('amânarea păstrează ritmul și bifele', async () => {
    await run();
    const gel = resolveDay(data(), '2027-01-10').evening.steps[0];
    await toggleStep(store, '2027-01-10', 'evening', gel.id);
    await setPostponed(store, '2027-01-10', true);
    expect(src()).toEqual(['template', 'postponed', 'template', 'alternate', 'template', 'alternate']);
    expect(names('2027-01-10', 'evening')).toEqual(['Gel Nou', 'Madagascar Centella Ampoule', 'Cremă calmă']);
    expect(dayProgress(data(), '2027-01-10').evening.done).toBe(1);
    expect(nextAlternate(data(), '2027-01-09')).toBe('2027-01-24');
    await setPostponed(store, '2027-01-10', false);
    expect(src()[1]).toBe('alternate');
  });

  it('fără dată aleasă rămâne seara obișnuită; data se poate alege mai târziu, fără a schimba trecutul', async () => {
    await run(null);
    expect(src().every((x) => x === 'template')).toBe(true);
    await setAlternateAnchor(store, data(), '2027-01-12', '2027-01-17');
    expect(src()).toEqual(['template', 'template', 'alternate', 'template', 'alternate', 'template']);
    expect(() => setAlternateAnchor(store, data(), '2027-01-12', '2027-01-18')).toThrow(/duminică/);
  });

  it('Recovery Mode scoate masca; editarea programului păstrează planul', async () => {
    await run();
    await setTemplateSteps(store, data(), '2027-01-04', 1, 'evening', []);
    await copyTemplateDay(store, data(), '2027-01-05', 2, 4);
    expect(src()[1]).toBe('alternate');
    expect(resolveDay(data(), '2027-01-07').themes.evening).toBe('PM tuesday');
    const masca = store.all('skinProducts').find((p) => p.name === 'Mască de orez')!;
    expect(productUsage(data(), masca.id, '2027-01-05')).toEqual(['Spa']);
    await expect(deleteProduct(store, data(), masca, '2027-01-05')).rejects.toThrow(/încă în program/);
    await setRecovery(store, true, '2027-01-08');
    expect(names('2027-01-10', 'evening')).toEqual(['Gel Nou', 'Cremă calmă']);
  });
});
