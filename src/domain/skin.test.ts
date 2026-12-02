import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import {
  checkRoutine, checkWeek, completeSlot, copyDay, dayProgress, deleteProduct, diaryTrend, ensureSkinDefaults, productNotes, rangeStats,
  replaceProductInSchedule, resolveDay, saveDiaryEntry, saveProduct, setDayOverride, setExfoliation, setRecovery, setReminders,
  setTemplateSteps, skinData, skinReminderItems, skinSummaryLine, skipStep, slotProgress, suggestionsFor, toggleStep,
} from './skin';

let store: Store;
const data = () => skinData((k) => store.all(k));
const prod = (key: string) => store.all('skinProducts').find((p) => p.seedKey === key)!;
const names = (date: string, slot: 'morning' | 'evening') => resolveDay(data(), date)[slot].steps.map((s) => store.get('skinProducts', s.productId)!.seedKey);

// 2026-11-30 = luni, 2026-12-06 = duminică
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
  await ensureSkinDefaults(store);
});

describe('date inițiale', () => {
  it('17 produse, programul exact din specificație, o singură dată', async () => {
    await ensureSkinDefaults(store);
    expect(store.all('skinProducts')).toHaveLength(17);
    expect(store.all('skinSchedules')).toHaveLength(1);
    expect(resolveDay(data(), '2026-11-30').theme).toBe('Retinol & Texture');
    expect(names('2026-11-30', 'morning')).toEqual(['cleanser', 'poremizing_ampoule', 'sereskin_glow', 'revox_caffeine', 'purito_ceramide', 'spf', 'bb_cream']);
    expect(names('2026-11-30', 'evening')).toEqual(['micellar', 'cleanser', 'cerave_retinol', 'hedison_eye', 'purito_ceramide']);
    expect(names('2026-12-03', 'evening')).toEqual(['micellar', 'cleanser', 'centella', 'isntree_ha', 'hedison_eye', 'medicube_collagen']);
    expect(names('2026-12-06', 'evening')).toEqual(['cleanser', 'centella', 'isntree_ha', 'purito_ceramide']);
    expect(prod('purito_retinal').alternativeOf).toBe(prod('cerave_retinol').id);
    expect(prod('purito_retinal').status).toBe('reserve');
  });

  it('programul implicit nu declanșează avertizări de siguranță', () => {
    const d = data();
    for (let i = 0; i < 7; i++) {
      const date = `2026-12-0${i + 1}`;
      const r = resolveDay(d, date);
      expect(checkRoutine('morning', r.morning.steps, d.products).filter((w) => w.level === 'safety')).toEqual([]);
      expect(checkRoutine('evening', r.evening.steps, d.products).filter((w) => w.level === 'safety')).toEqual([]);
    }
    expect(checkWeek(d, '2026-11-30')).toEqual([]);
  });
});

describe('progres', () => {
  it('opționalele nu împiedică finalizarea; pașii omiși contează ca rezolvați', async () => {
    const r = resolveDay(data(), '2026-11-30');
    const req = r.evening.steps.filter((s) => !s.optional);
    for (const s of req.slice(0, -1)) await toggleStep(store, '2026-11-30', 'evening', s.id);
    expect(dayProgress(data(), '2026-11-30').evening.complete).toBe(false);
    await skipStep(store, '2026-11-30', 'evening', req[req.length - 1].id);
    const p = dayProgress(data(), '2026-11-30').evening;
    expect(p).toMatchObject({ complete: true, required: 4, handled: 4, optionalDone: 0 });
    // omis → bifat: nu rămâne în ambele liste
    await toggleStep(store, '2026-11-30', 'evening', req[req.length - 1].id);
    const log = store.all('skinDayLogs')[0].evening!;
    expect(log.skipped).toEqual([]);
  });

  it('„Gata” bifează doar pașii obligatorii neomiși', async () => {
    const r = resolveDay(data(), '2026-12-01');
    await completeSlot(store, '2026-12-01', 'morning', r.morning.steps);
    const p = dayProgress(data(), '2026-12-01').morning;
    expect(p.complete).toBe(true);
    expect(p.optionalDone).toBe(0);
    expect(slotProgress([], null).complete).toBe(false);
  });
});

describe('exfoliere și Recovery Mode', () => {
  it('exfolierea e manuală; duminica primește tonerul, iar lunea retinolul devine hidratare', async () => {
    expect(names('2026-12-06', 'evening')).not.toContain('poremizing_toner');
    await setExfoliation(store, true, '2026-12-03');
    expect(names('2026-12-06', 'evening')).toEqual(['cleanser', 'poremizing_toner', 'centella', 'hedison_eye', 'purito_ceramide']);
    const mon = resolveDay(data(), '2026-12-07');
    expect(mon.evening.source).toBe('swap');
    expect(names('2026-12-07', 'evening')).not.toContain('cerave_retinol');
    expect(names('2026-12-07', 'evening')).toContain('isntree_ha');
    expect(mon.theme).toMatch(/hidratare în loc de retinol/);
    // istoric: lunea dinainte de activare are retinolul
    expect(names('2026-11-30', 'evening')).toContain('cerave_retinol');
    // oprire: de azi înainte, fără exfoliere; perioada trecută rămâne
    await setExfoliation(store, false, '2026-12-10');
    expect(names('2026-12-13', 'evening')).not.toContain('poremizing_toner');
    expect(names('2026-12-06', 'evening')).toContain('poremizing_toner');
  });

  it('Recovery Mode păstrează doar curățare, hidratare și SPF', async () => {
    await setRecovery(store, true, '2026-12-01');
    const r = resolveDay(data(), '2026-12-04');
    expect(r.theme).toBe('Recovery Mode');
    const ev = names('2026-12-04', 'evening');
    expect(ev).not.toContain('cerave_retinol');
    expect(ev).toEqual(['micellar', 'cleanser', 'purito_ceramide']);
    const mo = names('2026-12-04', 'morning');
    expect(mo).toEqual(['cleanser', 'poremizing_ampoule', 'purito_ceramide', 'spf']);
    expect(r.evening.hidden.length).toBeGreaterThan(0);
    expect(resolveDay(data(), '2026-11-30').recovery).toBe(false);
    await setRecovery(store, false, '2026-12-05');
    expect(resolveDay(data(), '2026-12-05').recovery).toBe(false);
    expect(resolveDay(data(), '2026-12-04').recovery).toBe(true);
  });
});

describe('personalizare', () => {
  it('modificarea programului se aplică de azi; istoricul rămâne', async () => {
    const d = data();
    const mon = resolveDay(d, '2026-11-30').evening.steps;
    const newSteps = mon.filter((s) => store.get('skinProducts', s.productId)!.seedKey !== 'hedison_eye');
    await setTemplateSteps(store, d, '2026-12-02', 1, 'evening', newSteps);
    expect(names('2026-11-30', 'evening')).toContain('hedison_eye');
    expect(names('2026-12-07', 'evening')).not.toContain('hedison_eye');
    expect(store.all('skinSchedules')).toHaveLength(2);
    // a doua modificare în aceeași zi nu mai creează versiune nouă
    await setTemplateSteps(store, data(), '2026-12-02', 1, 'evening', newSteps.slice(1));
    expect(store.all('skinSchedules')).toHaveLength(2);
  });

  it('modificare doar pentru o dată, copiere între zile, revenire la program', async () => {
    const tue = resolveDay(data(), '2026-12-01').evening.steps;
    await setDayOverride(store, '2026-12-02', 'evening', tue.slice(0, 2));
    expect(names('2026-12-02', 'evening')).toEqual(['micellar', 'cleanser']);
    expect(names('2026-12-09', 'evening')).toContain('sereskin_brighten');
    await setDayOverride(store, '2026-12-02', 'evening', null);
    expect(names('2026-12-02', 'evening')).toContain('sereskin_brighten');
    await copyDay(store, data(), '2026-12-03', '2026-12-05');
    expect(names('2026-12-05', 'evening')).toEqual(names('2026-12-03', 'evening'));
    expect(names('2026-12-05', 'morning')).not.toContain('hedison_eye');
    expect(names('2026-12-12', 'morning')).toContain('hedison_eye');
  });

  it('înlocuirea unui produs în program și ștergerea protejată', async () => {
    const cerave = prod('cerave_retinol'), purito = prod('purito_retinal');
    await expect(deleteProduct(store, data(), cerave, '2026-12-02')).rejects.toThrow(/încă în program/);
    await replaceProductInSchedule(store, data(), '2026-12-02', cerave.id, purito.id);
    expect(names('2026-12-04', 'evening')).toContain('purito_retinal');
    expect(names('2026-11-27', 'evening')).toContain('cerave_retinol');
    await deleteProduct(store, data(), cerave, '2026-12-02');
    expect(store.get('skinProducts', cerave.id)).toBeUndefined();
  });

  it('produs nou validat', async () => {
    await expect(saveProduct(store, { name: ' ', category: 'serum', actives: [], status: 'in_use' })).rejects.toThrow(/obligatoriu/);
    await expect(saveProduct(store, { name: 'X', category: 'serum', actives: [], status: 'in_use', paoMonths: 0 })).rejects.toThrow(/1 și 60/);
    const id = await saveProduct(store, { name: 'Ser nou', brand: 'Brand', category: 'serum', actives: ['niacinamide'], status: 'in_use', paoMonths: 12, openedOn: '2026-12-01' });
    expect(store.get('skinProducts', id)?.name).toBe('Ser nou');
  });
});

describe('reguli inteligente', () => {
  it('siguranță vs. preferințe', () => {
    const d = data();
    const st = (k: string, optional = false) => ({ id: k, productId: prod(k).id, optional });
    const w1 = checkRoutine('evening', [st('cerave_retinol'), st('purito_retinal')], d.products);
    expect(w1.map((w) => w.key)).toContain('two-retinoids');
    expect(w1.find((w) => w.key === 'two-retinoids')!.level).toBe('safety');
    expect(checkRoutine('morning', [st('cleanser'), st('cerave_retinol'), st('spf')], d.products).map((w) => w.key)).toContain('retinoid-morning');
    expect(checkRoutine('evening', [st('poremizing_toner'), st('sereskin_brighten')], d.products).map((w) => w.key)).toContain('exfoliant-stack');
    const m = checkRoutine('morning', [st('cleanser'), st('spf'), st('centella'), st('bb_cream')], d.products);
    expect(m.find((w) => w.key === 'spf-last')?.level).toBe('caution');
    expect(checkRoutine('morning', [st('cleanser'), st('spf'), st('bb_cream')], d.products).map((w) => w.key)).not.toContain('spf-last');
    const pref = checkRoutine('morning', [st('cleanser'), st('medicube_collagen'), st('spf')], d.products).find((w) => w.key === 'evening-pref');
    expect(pref?.level).toBe('preference');
    expect(productNotes(prod('cerave_retinol'), d.products).map((w) => w.text).join(' ')).toMatch(/sarcină/);
    expect(productNotes(prod('purito_retinal'), d.products).map((w) => w.text).join(' ')).toMatch(/Alternativă la Resurfacing Retinol/);
  });

  it('două seri consecutive cu tratamente iritante', async () => {
    const tue = resolveDay(data(), '2026-12-01').evening.steps;
    await setTemplateSteps(store, data(), '2026-11-30', 2, 'evening', [...tue, { id: 'x', productId: prod('sereskin_brighten').id }]);
    const w = checkWeek(data(), '2026-11-30');
    expect(w.some((x) => x.level === 'caution' && /Două seri la rând/.test(x.text))).toBe(true);
  });

  it('joi seara: sugestia Medicube Deep Vita C', () => {
    const s = suggestionsFor(data(), '2026-12-03', 'evening');
    expect(s[0].text).toMatch(/pielea e calmă/);
    expect(suggestionsFor(data(), '2026-12-02', 'evening')).toEqual([]);
  });
});

describe('statistici, jurnal, memento-uri', () => {
  it('statistici fără penalizări pentru opționale; frecvența ingredientelor', async () => {
    const r = resolveDay(data(), '2026-11-30');
    await completeSlot(store, '2026-11-30', 'morning', r.morning.steps);
    await completeSlot(store, '2026-11-30', 'evening', r.evening.steps);
    const s = rangeStats(data(), '2026-11-30', '2026-12-06', '2026-12-01');
    expect(s).toMatchObject({ morning: 1, evening: 1, slots: 4, completeDays: 1 });
    expect(s.rate).toBe(0.5);
    expect(s.actives.find((a) => a.active === 'retinoid')?.count).toBe(1);
    expect(s.actives.find((a) => a.active === 'caffeine')).toBeUndefined();
  });

  it('jurnalul: scoruri 1–5 și evoluție pe săptămâni', async () => {
    await expect(saveDiaryEntry(store, '2026-12-01', { photos: [], scores: { redness: 7 } })).rejects.toThrow(/1 la 5/);
    await saveDiaryEntry(store, '2026-12-01', { photos: [], scores: { redness: 4, hydration: 2 } });
    await saveDiaryEntry(store, '2026-12-03', { photos: [], scores: { redness: 2 } });
    await saveDiaryEntry(store, '2026-12-08', { photos: [], scores: { redness: 1 } });
    await saveDiaryEntry(store, '2026-12-01', { photos: [], scores: { redness: 4, hydration: 3 }, notes: 'ok' });
    expect(store.all('skinDiary')).toHaveLength(3);
    const t = diaryTrend(store.all('skinDiary'), '2026-11-01', '2026-12-31', 'week');
    expect(t.map((x) => [x.key, x.avg.redness])).toEqual([['2026-11-30', 3], ['2026-12-07', 1]]);
    expect(t[0].avg.hydration).toBe(3);
    expect(store.history(5).every((a) => !/roșea|redness/i.test(a.description))).toBe(true);
  });

  it('memento-uri opționale doar pentru rutinele neterminate; rezumat discret pentru Evening Review', async () => {
    expect(skinReminderItems(data(), ['2026-12-02'])).toEqual([]);
    await setReminders(store, { morning: '08:00', evening: '21:30' });
    expect(skinReminderItems(data(), ['2026-12-02']).map((x) => x.time)).toEqual(['08:00', '21:30']);
    await completeSlot(store, '2026-12-02', 'morning', resolveDay(data(), '2026-12-02').morning.steps);
    expect(skinReminderItems(data(), ['2026-12-02']).map((x) => x.time)).toEqual(['21:30']);
    expect(skinSummaryLine(data(), '2026-12-02')).toMatch(/dimineața făcută, seara neînregistrată/);
  });
});
