/**
 * „Organizează cu AI”: Milo citește elementele deschise din Inbox și propune destinații.
 * Nu creează nimic — doar salvează propunerile; utilizatoarea bifează ce vrea.
 */
import type { Store } from '@/data/store';
import { openItems, organizeRequest, parseOrganizeResponse, saveProposals } from '../inbox';
import type { Conversation, Message, UserProfile } from '../types';
import { MiloError, monthSpend, type ModelClient } from './agent';
import { buildContext } from './tools';

async function inboxConversation(store: Store): Promise<Conversation> {
  const c = store.all('conversations').find((x) => x.context === 'inbox');
  if (c) return c;
  const conv: Conversation = { ...store.base('system'), title: 'Inbox', context: 'inbox', contextRefId: null };
  await store.commit({ actor: 'system', kind: 'chat.conversation', description: 'Inbox', ops: [{ type: 'put', collection: 'conversations', record: conv }], idempotencyKey: 'chat.inbox' });
  return store.all('conversations').find((x) => x.context === 'inbox')!;
}

export async function organizeWithAI(store: Store, profile: UserProfile, client: ModelClient, now = new Date()) {
  if (store.all('permissions')[0]?.aiAccess.inbox === false) throw new MiloError('Milo nu are acces la Inbox (Setări › permisiuni).');
  const items = openItems(store.all('inbox')).slice(0, 25);
  if (!items.length) throw new MiloError('Inbox-ul e gol.');
  if (monthSpend(store.all('messages'), now, profile.timezone) >= profile.aiMonthlyBudgetUsd) {
    throw new MiloError(`Ai atins limita lunară de ${profile.aiMonthlyBudgetUsd} USD pentru Milo. O poți mări din Setări.`);
  }
  const res = await client.send({ model: 'sonnet', context: buildContext(store, profile, now), messages: [{ role: 'user', content: organizeRequest(items) }], tools: [] });
  const text = res.content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map((b) => b.text).join('\n');
  // costul se înregistrează chiar dacă răspunsul e invalid
  const conv = await inboxConversation(store);
  const msg: Message = {
    ...store.base('milo'), conversationId: conv.id, role: 'milo', text: `Propuneri pentru ${items.length} elemente din Inbox.`, actionIds: [], links: [],
    usage: [{ model: 'sonnet', input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, cacheRead: res.usage?.cache_read_input_tokens ?? 0, cacheWrite: res.usage?.cache_creation_input_tokens ?? 0 }],
  };
  await store.commit({ actor: 'milo', kind: 'chat.inbox', description: 'Organizare Inbox (cost)', ops: [{ type: 'put', collection: 'messages', record: msg }] });
  const proposals = parseOrganizeResponse(text, new Set(items.map((i) => i.id)));
  await saveProposals(store, proposals);
  return proposals;
}
