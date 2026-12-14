/**
 * Citat din fotografie: pozezi pagina (ideal cu pasajul subliniat sau marcat), Milo transcrie textul.
 * Textul doar completează câmpul din „Save a thought”; îl verifici și salvezi tu. Fotografia nu se păstrează.
 */
import type { Store } from '@/data/store';
import type { Conversation, Message, UserProfile } from '../types';
import { MiloError, monthSpend, type ModelClient } from './agent';

export const PAGE_QUOTE_PROMPT = `Fotografia arată o pagină dintr-o carte (sau un ecran de e-reader).
Transcrie exact pasajul de păstrat ca citat:
- dacă o parte e subliniată, marcată cu marker, încadrată sau arătată cu degetul, transcrie DOAR acea parte;
- altfel, transcrie paragraful complet cel mai clar din centrul imaginii.
Păstrează limba originală și diacriticele, reunește cuvintele despărțite în silabe la capăt de rând, fără ghilimele, fără comentarii. Nu inventa și nu corecta stilul autorului.
Răspunde DOAR cu JSON: {"text": "...", "page": număr sau null (numărul paginii, dacă se vede), "marked": true/false (dacă ai găsit un pasaj marcat)}`;

export interface PageQuote { text: string; page: number | null; marked: boolean }

export function parsePageQuote(raw: string): PageQuote {
  const m = /\{[\s\S]*\}/.exec(raw);
  if (!m) throw new MiloError('Nu am putut citi textul de pe pagină. Încearcă o fotografie mai clară.');
  let o: Record<string, unknown>;
  try { o = JSON.parse(m[0]); } catch { throw new MiloError('Nu am putut citi textul de pe pagină. Încearcă o fotografie mai clară.'); }
  const text = String(o.text ?? '')
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2') // despărțire în silabe la capăt de rând
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^["„“”«»]+|["„“”«»]+$/g, '')
    .trim();
  if (!text) throw new MiloError('Nu am găsit text pe fotografie.');
  const p = Number(o.page);
  return { text, page: Number.isInteger(p) && p > 0 ? p : null, marked: o.marked === true };
}

async function conversation(store: Store): Promise<Conversation> {
  const c = store.all('conversations').find((x) => x.context === 'inbox');
  if (c) return c;
  const conv: Conversation = { ...store.base('system'), title: 'Inbox', context: 'inbox', contextRefId: null };
  await store.commit({ actor: 'system', kind: 'chat.conversation', description: 'Inbox', ops: [{ type: 'put', collection: 'conversations', record: conv }], idempotencyKey: 'chat.inbox' });
  return store.all('conversations').find((x) => x.context === 'inbox')!;
}

export async function readPageQuote(store: Store, profile: UserProfile, client: ModelClient, dataUrl: string, now = new Date()): Promise<PageQuote> {
  if (store.all('permissions')[0]?.aiAccess?.reading === false) throw new MiloError('Milo nu are acces la Reading. Scrie citatul manual.');
  if (monthSpend(store.all('messages'), now, profile.timezone) >= profile.aiMonthlyBudgetUsd) throw new MiloError('Ai atins limita lunară pentru Milo. Scrie citatul manual.');
  const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
  if (!m) throw new MiloError('Imaginea nu e validă.');
  const res = await client.send({
    model: 'haiku', context: '', tools: [],
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }, { type: 'text', text: PAGE_QUOTE_PROMPT }] }],
  });
  const text = res.content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map((b) => b.text).join('\n');
  const conv = await conversation(store);
  const msg: Message = {
    ...store.base('milo'), conversationId: conv.id, role: 'milo', text: 'Citat citit din fotografie.', actionIds: [], links: [],
    usage: [{ model: 'haiku', input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, cacheRead: res.usage?.cache_read_input_tokens ?? 0, cacheWrite: res.usage?.cache_creation_input_tokens ?? 0 }],
  };
  await store.commit({ actor: 'milo', kind: 'chat.pageQuote', description: 'Citire citat (cost)', ops: [{ type: 'put', collection: 'messages', record: msg }] });
  return parsePageQuote(text);
}
