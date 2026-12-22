import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { doseData, doseReminderItems, dosesOn, movableMissed, moveMissedToToday, scheduledOn, stockAlerts, toggleTaken, undoMove } from './dose';
import { pendingPhases, scheduledDates, setupConsultPlan, shiftStart, spacingConflicts, treatmentDayStatus, treatmentProgress, confirmPhase } from './treatment';

let store: Store;
beforeEach(async () => { store = new Store(new MemoryAdapter()); await store.init(); await ensureDefaults(store); });
const sup = (q: string) => store.all('supplements').find((s) => !s.deletedAt && s.name.includes(q))!;
const dd = () => doseData((k) => store.all(k));

describe('tratamentul din consult', () => {
  it('fierul: o zi da, o zi nu de la 11 decembrie, peste luni și ani', async () => {
    await setupConsultPlan(store, { ironStock: 30, d3Stock: 30, toLibrary: [] });
    const iron = sup('SiderAL');
    const dates = scheduledDates(iron, '2026-12-11', '2027-01-04');
    expect(dates.slice(0, 3)).toEqual(['2026-12-11', '2026-12-13', '2026-12-15']);
    expect(dates).toContain('2026-12-31');
    expect(dates).toContain('2027-01-02'); // peste an, fără să depindă de paritatea zilei
    expect(dates).not.toContain('2027-01-01');
    expect(scheduledOn(iron, '2027-03-29')).toBe(false); // după final
    // peste ora de vară (28 martie 2027) calculul rămâne pe zile calendaristice
    const longer = { ...iron, endDate: '2027-04-10' };
    expect(scheduledDates(longer, '2027-03-26', '2027-03-31')).toEqual(scheduledDates(longer, '2027-03-26', '2027-03-31').filter((d) => (Date.parse(d) - Date.parse('2026-12-11')) / 864e5 % 2 === 0));
    expect(treatmentDayStatus(iron, [], '2026-12-12', '2026-12-12')).toBe('rest');
  });

  it('nu se dublează la a doua apăsare; D3 întreținere așteaptă confirmarea', async () => {
    await setupConsultPlan(store, { ironStock: null, d3Stock: null, toLibrary: [] });
    await setupConsultPlan(store, { ironStock: null, d3Stock: null, toLibrary: [] });
    expect(store.all('supplements').filter((s) => s.name.includes('SiderAL'))).toHaveLength(1);
    const maint = sup('2000 UI');
    expect(scheduledOn(maint, '2027-03-11')).toBe(false);
    expect(pendingPhases(store.all('supplements'), '2027-02-25').map((s) => s.id)).toEqual([maint.id]);
    await confirmPhase(store, maint, { name: 'Vitamina D3 2000 UI (picături)' });
    expect(scheduledOn(sup('2000 UI'), '2027-03-11')).toBe(true);
    expect(scheduledOn(sup('2000 UI'), '2027-05-01')).toBe(false);
    expect(scheduledOn(sup('Zenyth'), '2027-03-10')).toBe(true);
    expect(scheduledOn(sup('Zenyth'), '2027-03-11')).toBe(false); // trecerea între etape
  });

  it('statusuri, progres și stoc', async () => {
    await setupConsultPlan(store, { ironStock: 30, d3Stock: 30, toLibrary: [] });
    const day = (date: string) => dosesOn(dd(), date).find((x) => x.supplement.name.includes('SiderAL'))!;
    await toggleTaken(store, day('2026-12-11'));
    expect(sup('SiderAL').stock!.qty).toBe(28);
    await toggleTaken(store, { ...day('2026-12-11') }); // corectarea unei bifări accidentale
    expect(sup('SiderAL').stock!.qty).toBe(30);
    await toggleTaken(store, day('2026-12-11'));
    const logs = store.all('doseLogs');
    const iron = sup('SiderAL');
    expect(treatmentDayStatus(iron, logs, '2026-12-11', '2026-12-14')).toBe('taken');
    expect(treatmentDayStatus(iron, logs, '2026-12-13', '2026-12-14')).toBe('missed');
    expect(treatmentDayStatus(iron, logs, '2026-12-15', '2026-12-14')).toBe('upcoming');
    const p = treatmentProgress(iron, logs, '2026-12-14');
    expect(p.taken).toBe(1);
    expect(p.missed).toBe(1); // ratat rămâne ratat, nu se reprogramează
    expect(p.total).toBe(45);
    expect(p.remaining).toBe(43);
    expect(p.consistency).toBe(0.5); // zilele de pauză nu contează
    expect(p.lastDate).toBe('2027-03-09');
    // 28 capsule ≈ 28 zile la fier (2 capsule o dată la 2 zile) → încă nu e alertă
    expect(stockAlerts(dd(), '2026-12-14').some((a) => a.supplement.id === iron.id)).toBe(false);
    await store.commit({ actor: 'user', kind: 't', description: 't', ops: [{ type: 'patch', collection: 'supplements', id: iron.id, changes: { stock: { ...iron.stock!, qty: 6 } } }] });
    expect(stockAlerts(dd(), '2026-12-14').some((a) => a.supplement.id === iron.id && a.kind === 'low')).toBe(true);
  });

  it('notificări: 13:00 zilnic, 16:00 doar în zilele de fier, cu textul propriu', async () => {
    await setupConsultPlan(store, { ironStock: null, d3Stock: null, toLibrary: [] });
    const n = doseReminderItems(dd(), ['2026-12-11', '2026-12-12'], new Date('2026-12-10T20:00:00Z'));
    expect(n.map((x) => `${x.date} ${x.time}`)).toEqual(['2026-12-11 13:00', '2026-12-11 16:00', '2026-12-12 13:00']);
    expect(n[1]).toMatchObject({ title: 'A small step towards feeling better.', body: 'Time for your iron.' });
    expect(n[0].title).toBe('A little sunshine for your day.');
  });

  it('mutarea începutului păstrează durata și mută etapa următoare', async () => {
    await setupConsultPlan(store, { ironStock: null, d3Stock: null, toLibrary: [] });
    await shiftStart(store, sup('Zenyth'), '2026-12-13', { keepDuration: true });
    expect(sup('Zenyth')).toMatchObject({ startDate: '2026-12-13', endDate: '2027-03-12' });
    expect(sup('2000 UI')).toMatchObject({ startDate: '2027-03-13', endDate: '2027-05-02' });
  });

  it('doza uitată luni se mută pe marți, apoi joi, sâmbătă', async () => {
    await setupConsultPlan(store, { ironStock: 30, d3Stock: null, toLibrary: [] });
    const today = '2026-12-22';
    const day = (date: string) => dosesOn(dd(), date).find((x) => x.supplement.name.includes('SiderAL'))!;
    for (const x of ['2026-12-11', '2026-12-13', '2026-12-15', '2026-12-17', '2026-12-19']) await toggleTaken(store, day(x));
    const before = treatmentProgress(sup('SiderAL'), store.all('doseLogs'), today);
    expect(movableMissed(sup('SiderAL'), store.all('doseLogs'), today)).toBe('2026-12-21');
    expect(movableMissed(sup('Zenyth'), store.all('doseLogs'), today)).toBeNull(); // zilnic
    expect(await moveMissedToToday(store, sup('SiderAL').id, today)).toBe(true);
    expect(await moveMissedToToday(store, sup('SiderAL').id, today)).toBe(false); // a doua apăsare
    const iron = sup('SiderAL');
    expect(scheduledDates(iron, '2026-12-17', '2026-12-27')).toEqual(['2026-12-17', '2026-12-19', '2026-12-21', '2026-12-22', '2026-12-24', '2026-12-26']);
    expect(treatmentDayStatus(iron, store.all('doseLogs'), '2026-12-21', today)).toBe('missed');
    expect(treatmentDayStatus(iron, store.all('doseLogs'), '2026-12-23', today)).toBe('rest');
    expect(iron.endDate).toBe('2027-03-10');
    const after = treatmentProgress(iron, store.all('doseLogs'), today);
    expect([before.remaining, after.remaining, after.missed]).toEqual([39, 40, 1]);
    const n = doseReminderItems(dd(), ['2026-12-22', '2026-12-23', '2026-12-24'], new Date('2026-12-22T08:00:00Z')).filter((x) => x.time === '16:00');
    expect(n.map((x) => x.date)).toEqual(['2026-12-22', '2026-12-24']);
    expect(await undoMove(store, iron.id, today)).toBe(true);
    expect(scheduledOn(sup('SiderAL'), '2026-12-23')).toBe(true);
    await moveMissedToToday(store, iron.id, today);
    await toggleTaken(store, day(today));
    expect(await undoMove(store, iron.id, today)).toBe(false); // deja luată
  });

  it('nu oferă mutarea dacă doza a fost luată, e zi programată sau pauză', async () => {
    await setupConsultPlan(store, { ironStock: null, d3Stock: null, toLibrary: [] });
    const iron = sup('SiderAL');
    expect(movableMissed(iron, [], '2026-12-23')).toBeNull();
    expect(movableMissed({ ...iron, pauses: [{ from: '2026-12-22', to: null }] }, [], '2026-12-22')).toBeNull();
    await toggleTaken(store, dosesOn(dd(), '2026-12-21').find((x) => x.supplement.id === iron.id)!);
    expect(movableMissed(iron, store.all('doseLogs'), '2026-12-22')).toBeNull();
  });

  it('avertizează discret când alt supliment e prea aproape de fier', async () => {
    await setupConsultPlan(store, { ironStock: null, d3Stock: null, toLibrary: [] });
    const iron = sup('SiderAL');
    const mag = { ...sup('Zenyth'), id: 'mag', name: 'Magneziu', slots: [{ id: 's', moment: 'evening' as const, time: '17:00' }] };
    expect(spacingConflicts([iron, mag], '2026-12-11')).toHaveLength(1);
    expect(spacingConflicts([iron, mag], '2026-12-12')).toHaveLength(0);
  });
});
