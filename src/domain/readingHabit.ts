/**
 * Legătura opțională lectură → obicei: obiceiul ales în setările Reading Room sau cel numit „Citit / Lectură / Reading”.
 * Bifare simplă/frecvență: se bifează ziua (o singură dată); durată: se adaugă minutele;
 * cantitate: se adaugă paginile. Nimic nu se dublează la a doua sesiune din aceeași zi pentru bifare.
 */
import type { Store } from '@/data/store';
import { ritualOf } from './dailyRituals';
import { addToHabit, logFor, toggleHabit } from './habits';
import type { LocalDate, ReadingSettings } from './types';

export async function addHabitFromReading(store: Store, settings: ReadingSettings | null, date: LocalDate, pages: number, minutes: number | null) {
  const h = store.all('habits').find((x) => ritualOf(x, settings) === 'reading');
  if (!h || h.archived) return;
  try {
    if (h.type === 'check' || h.type === 'frequency') {
      const cur = logFor(store.all('habitLogs'), h.id, date);
      if (!cur || cur.value <= 0) await toggleHabit(store, h, date);
    } else if (h.type === 'duration' && minutes) await addToHabit(store, h, date, minutes);
    else if (h.type === 'quantity' && pages > 0) await addToHabit(store, h, date, pages);
  } catch {
    /* obiceiul e un bonus; sesiunea de lectură rămâne salvată */
  }
}
