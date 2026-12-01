/**
 * Clientul care vorbește cu funcția serverless /api/milo. Cheia AI nu ajunge niciodată aici.
 */
import { MiloError, type ModelClient, type ModelResponse } from '@/domain/milo/agent';
import { getAccessCode, setAccessCode } from './secret';

const BASE = process.env.EXPO_PUBLIC_API_BASE ?? '';

async function post(body: unknown, code: string): Promise<Response> {
  try {
    return await fetch(`${BASE}/api/milo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ora-code': code },
      body: JSON.stringify(body),
    });
  } catch {
    throw new MiloError('Nu am conexiune la internet. Încearcă din nou când ești online — funcțiile manuale merg în continuare.');
  }
}

async function message(r: Response) {
  const j = (await r.json().catch(() => null)) as { message?: string; detail?: string } | null;
  if (!j) return r.status === 504 ? 'Serverul a răspuns prea greu (timeout). Încearcă din nou.' : `Eroare ${r.status}.`;
  return j.detail ? `${j.message} [${j.detail}]` : (j.message ?? `Eroare ${r.status}.`);
}

export const miloClient: ModelClient = {
  async send(req) {
    const code = getAccessCode();
    if (!code) throw new MiloError('Milo nu e conectat. Introdu codul de acces.');
    const r = await post(req, code);
    if (r.status === 401) {
      setAccessCode(null);
      throw new MiloError('Codul de acces nu mai e valid. Introdu-l din nou.');
    }
    if (!r.ok) throw new MiloError(await message(r));
    return (await r.json()) as ModelResponse;
  },
};

/** Verifică un cod de acces fără a consuma tokeni (serverul răspunde 400 pentru o cerere goală autorizată). */
export async function verifyAccessCode(code: string): Promise<'ok' | 'wrong' | 'not_configured' | 'error'> {
  const r = await post({ messages: [] }, code.trim()).catch(() => null);
  if (!r) return 'error';
  if (r.status === 400) return 'ok';
  if (r.status === 401) return 'wrong';
  if (r.status === 503) return 'not_configured';
  return 'error';
}
