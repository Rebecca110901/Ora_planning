/**
 * Reflecții generate de Milo pe baza unui rezumat calculat (Insights, rapoarte).
 * Se generează doar la cerere, cu modelul economic; cheia include amprenta datelor,
 * deci un rezumat neschimbat nu se plătește de două ori.
 */
import type { Store } from '@/data/store';
import { hashString } from '../shopping';
import type { Message, UserProfile } from '../types';
import { monthSpend, type ModelClient } from './agent';
import { ritualConversation } from './rituals';

export const REFLECTION_RULES =
  'Folosește DOAR cifrele din rezumat; nu inventa date, cauze sau motive. Nu numi amânările „procrastinare” și nu judeca. Durata nemăsurată nu e eșec. Dacă datele sunt puține, spune-o simplu. Scrie în română, ca text simplu, fără liste și fără titluri.';

export function reflectionKey(prefix: string, summary: string) {
  return `${prefix}@${hashString(summary)}`;
}

/** Cea mai recentă reflecție pentru prefix (oricare amprentă) + dacă e la zi. */
export function latestReflection(messages: Message[], prefix: string, summary: string) {
  const all = messages.filter((m) => m.ritualKey?.startsWith(`${prefix}@`) && !m.error && !m.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return all[0] ? { message: all[0], fresh: all[0].ritualKey === reflectionKey(prefix, summary) } : null;
}

const inFlight = new Set<string>();

export async function generateReflection(store: Store, profile: UserProfile, client: ModelClient, opts: { prefix: string; summary: string; instruction: string; title: string }, now = new Date()): Promise<Message | null> {
  const key = reflectionKey(opts.prefix, opts.summary);
  const existing = store.all('messages').find((m) => m.ritualKey === key && !m.error && !m.deletedAt);
  if (existing) return existing;
  if (inFlight.has(key)) return null;
  if (monthSpend(store.all('messages'), now, profile.timezone) >= profile.aiMonthlyBudgetUsd) throw new Error('Bugetul lunar pentru AI e atins.');
  inFlight.add(key);
  try {
    const conv = await ritualConversation(store);
    const context = `Ești Milo. Utilizatorul se numește ${profile.displayName || 'utilizatorul'}.\nREZUMAT CALCULAT DE APLICAȚIE:\n${opts.summary}`;
    const res = await client.send({ model: 'haiku', context, messages: [{ role: 'user', content: `${opts.instruction} ${REFLECTION_RULES}` }], tools: [] });
    const text = res.content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (!text) return null;
    const msg: Message = {
      ...store.base('milo'), conversationId: conv.id, role: 'milo', text, actionIds: [], links: [], ritualKey: key,
      usage: [{ model: 'haiku', input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, cacheRead: res.usage?.cache_read_input_tokens ?? 0, cacheWrite: res.usage?.cache_creation_input_tokens ?? 0 }],
    };
    await store.commit({ actor: 'milo', kind: 'chat.reflection', description: opts.title, ops: [{ type: 'put', collection: 'messages', record: msg }], idempotencyKey: `reflection.${key}` });
    return msg;
  } finally {
    inFlight.delete(key);
  }
}
