/** Formatare în română, cu fusul orar din profil. */
import type { LocalDate } from '@/domain/types';
import { localToInstant } from '@/domain/time';

const WEEKDAYS = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];
const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];

export function parts(date: LocalDate) {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d };
}

export function weekdayName(date: LocalDate) {
  const { y, m, d } = parts(date);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function longDate(date: LocalDate) {
  const { y, m, d } = parts(date);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function monthName(m: number) {
  return MONTHS[m - 1];
}

/** „30 noiembrie – 6 decembrie” */
export function rangeLabel(from: LocalDate, to: LocalDate) {
  const a = parts(from);
  const b = parts(to);
  const left = a.m === b.m ? `${a.d}` : `${a.d} ${MONTHS[a.m - 1]}`;
  return `${left} – ${b.d} ${MONTHS[b.m - 1]}`;
}

export function hhmm(instant: string, tz: string) {
  return new Intl.DateTimeFormat('ro-RO', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));
}

export function startOfWeek(date: LocalDate, weekStartsOn: 0 | 1): LocalDate {
  const { y, m, d } = parts(date);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const diff = (wd - weekStartsOn + 7) % 7;
  const t = new Date(Date.UTC(y, m - 1, d - diff));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

export { localToInstant };
