import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import { cycleStats, dayKind, deleteAllCycleData, editPeriod, endPeriod, exportReport, predictNext, saveDayLog, startPeriod, symptomStats, today } from './cycle';
import { searchAll } from './search';

let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
});
const recs = () => store.all('cycleRecords');

async function seed(starts: string[], len = 5) {
  for (const s of starts) {
    await startPeriod(store, s);
    const r = recs().find((x) => x.periodStart === s)!;
    const [y, m, d] = s.split('-').map(Number);
    const e = new Date(Date.UTC(y, m - 1, d + len - 1)).toISOString().slice(0, 10);
    await endPeriod(store, r, e);
  }
}

describe('estimări', () => {
  it('fără date suficiente nu presupune 28 de zile', async () => {
    await seed(['2026-11-03']);
    expect(predictNext(recs())).toBeNull();
    expect(today(recs(), '2026-11-20').cycleDay).toBe(18);
  });

  it('mediana ciclurilor reale, cu interval și încredere', async () => {
    await seed(['2026-06-01', '2026-07-03', '2026-08-02', '2026-09-03', '2026-10-04', '2026-11-04']);
    const st = cycleStats(recs());
    expect(st.avgCycle).toBe(31);
    expect(st.avgPeriod).toBe(5);
    const p = predictNext(recs())!;
    expect(p.next).toBe('2026-12-05');
    expect(p.earliest < p.next && p.latest > p.next).toBe(true);
    expect(p.confidence).toBe('medie');
    const t = today(recs(), '2026-11-28');
    expect(t.phase).toBe('luteală');
    expect(t.daysUntilNext).toBe(7);
  });

  it('confirmat vs estimat; fereastra fertilă doar dacă e activată', async () => {
    await seed(['2026-09-01', '2026-09-29', '2026-10-27', '2026-11-24']);
    const logs = store.all('symptomLogs');
    expect(dayKind(recs(), logs, '2026-11-25', undefined, '2026-12-01')).toBe('period');
    expect(dayKind(recs(), logs, '2026-12-22', undefined, '2026-12-01')).toBe('period_estimated');
    expect(dayKind(recs(), logs, '2026-12-07', undefined, '2026-12-01')).toBe('none');
    expect(dayKind(recs(), logs, '2026-12-07', { fertilityPredictions: true }, '2026-12-01')).toBe('fertile_estimated');
  });

  it('corecția recalculează predicția', async () => {
    await seed(['2026-10-01', '2026-10-29']);
    const before = predictNext(recs())!.next;
    await editPeriod(store, recs()[1], '2026-11-02', '2026-11-06');
    expect(predictNext(recs())!.next).not.toBe(before);
  });
});

describe('simptome și confidențialitate', () => {
  it('numitor explicit; nu apare în căutare; ștergerea elimină și istoricul', async () => {
    await seed(['2026-11-01']);
    await saveDayLog(store, '2026-11-01', { flow: 'moderate', symptoms: [{ name: 'crampe', intensity: 2 }], energy: 2 });
    await saveDayLog(store, '2026-11-02', { symptoms: [{ name: 'oboseală' }], energy: 3 });
    const s = symptomStats(store.all('symptomLogs'));
    expect(s.loggedDays).toBe(2);
    expect(s.symptoms.find((x) => x.name === 'crampe')!.share).toBe(0.5);
    expect(searchAll(store, 'crampe', { tz: 'Europe/Bucharest' })).toHaveLength(0);
    expect(store.history(20).every((a) => !/crampe|menstrua/i.test(a.description))).toBe(true);
    expect(exportReport(recs(), store.all('symptomLogs'), '2026-12-01')).toMatch(/crampe: 1 zile \(50%\)/);
    await deleteAllCycleData(store);
    expect(recs()).toHaveLength(0);
    expect(JSON.stringify(store.history(100))).not.toMatch(/crampe|2026-11-01/);
  });
});
