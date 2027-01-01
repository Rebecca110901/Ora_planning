/**
 * Ilustrațiile din Wellness. Registrul e assets/wellness/manifest.json; aici doar se citește, suplimentele nu se modifică.
 * Produs nou: PNG-ul în assets/wellness/illustrations și o intrare în `supplements` (`label` = numele exact al produsului).
 */
import manifest from '../../assets/wellness/manifest.json';
import type { Supplement } from './types';

export const SUPPLEMENT_ART: { key: string; label: string; image: string }[] = manifest.supplements;
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Numele exact normalizat (cu sau fără brandul trecut separat); altfel iconița generică. */
export function supplementArt(s: Pick<Supplement, 'name' | 'brand'>): string | null {
  const names = [norm(s.name), norm(`${s.brand ?? ''} ${s.name}`)];
  return SUPPLEMENT_ART.find((x) => names.includes(norm(x.label)))?.key ?? null;
}

/** Cât de plină e carafa: 0–1 din obiectiv; null fără obiectiv. */
export function waterLevel(total: number, goal: number): number | null {
  return goal > 0 ? Math.min(1, Math.max(0, total / goal)) : null;
}
