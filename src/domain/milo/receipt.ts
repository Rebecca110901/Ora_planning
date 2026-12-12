/**
 * Citirea unui bon cu AI: fotografia e trimisă modelului (cu acordul dat în etapa 4), care propune
 * comerciantul, data, totalul și produsele. Nimic nu se înregistrează până nu confirmi.
 */
import type { Store } from '@/data/store';
import { parseReceiptResponse, RECEIPT_PROMPT, type ReceiptProposal } from '../shopping';
import type { Conversation, Message, UserProfile } from '../types';
import { MiloError, monthSpend, type ModelClient } from './agent';

async function conversation(store: Store): Promise<Conversation> {
  const c = store.all('conversations').find((x) => x.context === 'inbox');
  if (c) return c;
  const conv: Conversation = { ...store.base('system'), title: 'Inbox', context: 'inbox', contextRefId: null };
  await store.commit({ actor: 'system', kind: 'chat.conversation', description: 'Inbox', ops: [{ type: 'put', collection: 'conversations', record: conv }], idempotencyKey: 'chat.inbox' });
  return store.all('conversations').find((x) => x.context === 'inbox')!;
}

export async function readReceipt(store: Store, profile: UserProfile, client: ModelClient, dataUrl: string, now = new Date(), purpose: 'finance' | 'inventory' = 'finance'): Promise<ReceiptProposal> {
  const access = store.all('permissions')[0]?.aiAccess;
  if (purpose === 'finance' && access?.finance === false) throw new MiloError('Milo nu are acces la finanțe. Introdu totalul manual.');
  if (purpose === 'inventory' && access?.kitchen === false) throw new MiloError('Milo nu are acces la bucătărie. Adaugă produsele manual.');
  if (monthSpend(store.all('messages'), now, profile.timezone) >= profile.aiMonthlyBudgetUsd) throw new MiloError('Ai atins limita lunară pentru Milo. Introdu totalul manual.');
  const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
  if (!m) throw new MiloError('Imaginea nu e validă.');
  const res = await client.send({
    model: 'sonnet', context: `Data de azi: ${now.toISOString().slice(0, 10)}.`, tools: [],
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }, { type: 'text', text: RECEIPT_PROMPT }] }],
  });
  const text = res.content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map((b) => b.text).join('\n');
  const conv = await conversation(store);
  const msg: Message = {
    ...store.base('milo'), conversationId: conv.id, role: 'milo', text: 'Bon citit.', actionIds: [], links: [],
    usage: [{ model: 'sonnet', input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, cacheRead: res.usage?.cache_read_input_tokens ?? 0, cacheWrite: res.usage?.cache_creation_input_tokens ?? 0 }],
  };
  await store.commit({ actor: 'milo', kind: 'chat.receipt', description: 'Citire bon (cost)', ops: [{ type: 'put', collection: 'messages', record: msg }] });
  return parseReceiptResponse(text);
}
