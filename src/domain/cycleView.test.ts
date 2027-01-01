import { describe, expect, it } from 'vitest';
import { predictNext } from './cycle';
import { cycleRows, dayMark, untilText } from './cycleView';
import type { CycleRecord, SymptomLog } from './types';

const base = { createdAt: '', updatedAt: '', version: 1, source: 'manual' as const };
const rec = (periodStart: string, periodEnd: string | null = null) => ({ ...base, id: periodStart, periodStart, periodEnd }) as CycleRecord;
const log = (date: string, flow: SymptomLog['flow']) => ({ ...base, id: date, date, flow, symptoms: [] }) as SymptomLog;
const off = { fertilityPredictions: false };
// 28 și 30 de zile → mediana 29, următoarea ~27 ianuarie, interval ±4
const rs = [rec('2026-11-01', '2026-11-05'), rec('2026-11-29', '2026-12-03'), rec('2026-12-29', '2027-01-02')];

describe('calendarul', () => {
  it('înregistrat plin, intervalul de început punctat, restul gol', () => {
    const pred = predictNext(rs)!;
    expect([pred.earliest, pred.next, pred.latest]).toEqual(['2027-01-23', '2027-01-27', '2027-01-31']);
    const m = (d: string) => dayMark(rs, [], d, off, '2027-01-10');
    expect(['2026-12-29', '2027-01-02', '2027-01-03'].map(m)).toEqual(['period', 'period', 'none']);
    expect(['2027-01-22', '2027-01-23', '2027-01-31', '2027-02-01'].map(m)).toEqual(['none', 'start_estimated', 'start_estimated', 'none']);
  });

  it('zilele trecute din interval nu se marchează ca estimate', () => {
    expect(dayMark(rs, [], '2027-01-24', off, '2027-01-26')).toBe('none');
  });

  it('sfârșit neînregistrat: doar începutul și zilele cu flux notat sunt confirmate', () => {
    const r = [rec('2026-11-01', '2026-11-05'), rec('2026-11-29')];
    const m = (d: string) => dayMark(r, [log('2026-12-01', 'moderate')], d, off, '2026-12-20');
    expect(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04'].map(m)).toEqual(['period', 'assumed', 'period', 'assumed', 'none']);
    expect(dayMark([rec('2026-12-18')], [], '2026-12-19', off, '2026-12-20')).toBe('period');
  });

  it('fereastra fertilă apare doar dacă e pornită', () => {
    expect(dayMark(rs, [], '2027-01-12', off, '2027-01-10')).toBe('none');
    expect(dayMark(rs, [], '2027-01-12', { fertilityPredictions: true }, '2027-01-10')).toBe('fertile_estimated');
  });

  it('textul față de interval', () => {
    const p = predictNext(rs)!;
    expect(['2027-01-05', '2027-01-25', '2027-01-27', '2027-01-29', '2027-02-02'].map((d) => untilText(p, d))).toEqual(['peste ~22 de zile', 'ești în intervalul estimat', 'azi, ca estimare', 'ești în intervalul estimat', 'întârziere de 6 zile față de estimare']);
  });
});

describe('istoricul', () => {
  it('bare doar la ciclurile finalizate și plauzibile', () => {
    const rows = cycleRows([rec('2026-01-01'), ...rs]);
    expect(rows.map((r) => r.length)).toEqual([null, 30, 28, 304]);
    expect(rows[0].bar).toBeNull();
    expect(rows[1].bar).toEqual({ cycle: 1, period: 5 / 30 });
    expect(rows[3].bar).toBeNull();
    expect(cycleRows([])).toEqual([]);
  });
});
