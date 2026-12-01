/** Cere serverului să citească o rețetă dintr-un link public. */
import type { ImportedRecipe } from '@/domain/kitchen';
import { getAccessCode } from './secret';

const BASE = process.env.EXPO_PUBLIC_API_BASE ?? '';

export async function importRecipe(url: string): Promise<{ ok: boolean; reason?: string; recipe?: ImportedRecipe }> {
  const code = getAccessCode();
  if (!code) return { ok: false, reason: 'Conectează-l pe Milo (codul de acces) ca să poți importa din linkuri.' };
  try {
    const r = await fetch(`${BASE}/api/recipe/import`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ora-code': code }, body: JSON.stringify({ url }) });
    const j = (await r.json().catch(() => null)) as { ok?: boolean; reason?: string; message?: string; recipe?: ImportedRecipe } | null;
    if (!r.ok) return { ok: false, reason: j?.message ?? `Eroare ${r.status}.` };
    return { ok: !!j?.ok, reason: j?.reason, recipe: j?.recipe };
  } catch {
    return { ok: false, reason: 'Fără conexiune. Am păstrat linkul — încearcă mai târziu.' };
  }
}
