import { describe, expect, it } from 'vitest';
import { addDays, dayRange, daysInMonth, formatDuration, freeGaps, localToInstant, toLocalDate, toLocalTime, totalMinutes, weekday } from './time';
import { dayIndicators } from './today';
import type { ScheduleBlock, Task } from './types';

const TZ = 'Europe/Bucharest';

describe('fus orar și DST', () => {
  it('convertește corect ora locală în UTC (iarna, UTC+2)', () => {
    expect(localToInstant('2026-12-01', '22:00', TZ).toISOString()).toBe('2026-12-01T20:00:00.000Z');
  });
  it('vara (UTC+3)', () => {
    expect(localToInstant('2026-07-01', '07:00', TZ).toISOString()).toBe('2026-07-01T04:00:00.000Z');
  });
  it('ziua schimbării orei în martie are 23 de ore, în octombrie 25', () => {
    const [a, b] = dayRange('2026-03-29', TZ);
    expect((b.getTime() - a.getTime()) / 3600000).toBe(23);
    const [c, d] = dayRange('2026-10-25', TZ);
    expect((d.getTime() - c.getTime()) / 3600000).toBe(25);
  });
  it('ora inexistentă (03:30 în 29 martie) este mutată după salt', () => {
    expect(toLocalTime(localToInstant('2026-03-29', '03:30', TZ), TZ)).toBe('04:30');
  });
  it('data locală după miezul nopții nu „alunecă” în ziua anterioară', () => {
    expect(toLocalDate('2026-12-01T22:30:00.000Z', TZ)).toBe('2026-12-02');
  });
  it('luni de 28/29/30/31 de zile și treceri de an', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 11)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekday('2026-12-01')).toBe(2); // marți
  });
});

describe('intervale', () => {
  const h = (x: number) => x * 3600000;
  it('reuniunea nu dublează suprapunerile', () => {
    expect(totalMinutes([{ start: h(9), end: h(11) }, { start: h(10), end: h(12) }, { start: h(14), end: h(15) }])).toBe(240);
  });
  it('golurile libere', () => {
    expect(freeGaps({ start: h(8), end: h(12) }, [{ start: h(9), end: h(10) }])).toEqual([
      { start: h(8), end: h(9) },
      { start: h(10), end: h(12) },
    ]);
  });
  it('formatare durată', () => {
    expect(formatDuration(255)).toBe('4h 15');
    expect(formatDuration(30)).toBe('30 min');
    expect(formatDuration(120)).toBe('2h');
  });
});

describe('indicatorii zilei', () => {
  const base = { id: '', createdAt: '', updatedAt: '', version: 1, source: 'manual' as const };
  const t = (id: string, from: string, to: string, extra: Partial<Task> = {}): Task => ({
    ...base, id, kind: 'task', title: id, status: 'planned', isPriority: false, priority: 'none', fixed: false, postponeCount: 0,
    start: localToInstant('2026-12-01', from, TZ).toISOString(), end: localToInstant('2026-12-01', to, TZ).toISOString(), ...extra,
  });
  const profile = { timezone: TZ, dayStart: '07:00', dayEnd: '23:00' };

  it('calculează priorități, timp planificat (reuniune) și timp liber', () => {
    const tasks = [
      t('a', '09:00', '11:00', { isPriority: true, status: 'done' }),
      t('b', '10:00', '12:00', { isPriority: true }),
      t('c', '14:00', '14:30'),
      t('anulat', '15:00', '16:00', { status: 'cancelled' }),
    ];
    const breaks: ScheduleBlock[] = [{ ...base, id: 'p', kind: 'break', start: localToInstant('2026-12-01', '12:30', TZ).toISOString(), end: localToInstant('2026-12-01', '13:00', TZ).toISOString(), taskIds: [], locked: true }];
    const r = dayIndicators(tasks, breaks, '2026-12-01', profile);
    expect(r.prioritiesDone).toBe(1);
    expect(r.prioritiesTotal).toBe(2);
    expect(r.plannedMinutes).toBe(210); // 09–12 + 30 min, fără dublare
    expect(r.protectedBreakMinutes).toBe(30);
    expect(r.freeMinutes).toBe(16 * 60 - 210 - 30);
  });

  it('o zi fără date: zero planificat, toată fereastra liberă', () => {
    const r = dayIndicators([], [], '2026-12-01', profile);
    expect(r.plannedMinutes).toBe(0);
    expect(r.freeMinutes).toBe(16 * 60);
    expect(r.prioritiesTotal).toBe(0);
  });
});
