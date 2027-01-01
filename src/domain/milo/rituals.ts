/**
 * Ritualuri (spec cap. 17): Morning Briefing (07:00) și Evening Review (22:00), generate de Milo
 * o singură dată pe zi, din datele reale, cu modelul economic. Fără AI → rezumat determinist.
 */
import type { Store } from '@/data/store';
import { toLocalDate, toLocalTime } from '../time';
import type { Conversation, Message, Ritual, UserProfile } from '../types';
import { monthSpend, type ModelClient } from './agent';
import { buildRoutedContext } from './tools';

export type RitualKind = 'morning' | 'evening';

export function dueRitual(rituals: Ritual[], now: Date, tz: string): RitualKind | null {
  const t = toLocalTime(now, tz);
  const morning = rituals.find((r) => r.kind === 'morning' && !r.deletedAt);
  const evening = rituals.find((r) => r.kind === 'evening' && !r.deletedAt);
  if (evening?.enabled && evening.time && t >= evening.time) return 'evening';
  if (morning?.enabled && morning.time && t >= morning.time) return 'morning';
  return null;
}

export function ritualKey(kind: RitualKind, now: Date, tz: string) {
  // versiunea textului: schimbată ca briefing-ul de azi să se regenereze după o modificare a formatului
  return `${kind}:${toLocalDate(now, tz)}#3`;
}

export function findRitual(messages: Message[], key: string) {
  return messages.find((m) => m.ritualKey === key && !m.error && !m.deletedAt);
}

const PROMPTS: Record<RitualKind, string> = {
  morning:
    'Scrie Morning Briefing-ul de azi: 1–2 propoziții scurte, maximum 30 de cuvinte, ca text simplu (fără liste, fără titluri). NU enumera activitățile și NU scrie ore. Spune doar esențialul: cum arată ziua în ansamblu (lejeră, plină, echilibrată; ține cont de tipul zilei din paranteze — lucrătoare, weekend, sărbătoare, concediu) și, dacă există, un singur lucru important de reținut (un termen, o suprapunere). Folosește doar PROGRAM AZI din context (nu alte zile) și memoria; nu inventa nimic. Elementele Wellness (suplimente, Evening Review) puse peste program nu sunt suprapuneri. Poți începe cu „Neața!”.',
  evening:
    'Scrie Evening Review-ul de azi: 1–2 propoziții scurte, maximum 35 de cuvinte, ca text simplu (fără liste, fără titluri, fără ore). NU enumera activitățile. Spune doar esențialul: cum a fost ziua în ansamblu și, dacă a rămas ceva important nefinalizat, o singură sugestie blândă pentru mâine (doar propui, nu muți nimic). Fără vinovăție; statusul necunoscut nu înseamnă eșec. Skin Ritual doar în câteva cuvinte, dacă e cazul. Folosește doar datele din context; mâine e doar pentru sugestia blândă.',
};

export async function ritualConversation(store: Store): Promise<Conversation> {
  const c = store.all('conversations').find((x) => x.context === 'ritual');
  if (c) return c;
  const conv: Conversation = { ...store.base('system'), title: 'Ritualuri', context: 'ritual', contextRefId: null };
  await store.commit({ actor: 'system', kind: 'chat.conversation', description: 'Ritualuri', ops: [{ type: 'put', collection: 'conversations', record: conv }], idempotencyKey: 'chat.ritual' });
  return store.all('conversations').find((x) => x.context === 'ritual')!;
}

const inFlight = new Set<string>();

/** Generează ritualul o singură dată pe zi; returnează mesajul existent dacă e deja făcut. */
export async function generateRitual(store: Store, profile: UserProfile, client: ModelClient, kind: RitualKind, now = new Date()): Promise<Message | null> {
  const key = ritualKey(kind, now, profile.timezone);
  const existing = findRitual(store.all('messages'), key);
  if (existing) return existing;
  if (inFlight.has(key)) return null;
  if (monthSpend(store.all('messages'), now, profile.timezone) >= profile.aiMonthlyBudgetUsd) return null;
  inFlight.add(key);
  try {
    const conv = await ritualConversation(store);
    // Doar ziua de azi (seara: azi + mâine), ca briefing-ul să nu amestece activitățile altor zile.
    const ctx = buildRoutedContext(store, profile, now, { days: kind === 'morning' ? 1 : 2, modules: ['projects', 'goals', 'habits', 'wellness', 'skin'], groups: [] });
    const res = await client.send({ model: 'haiku', context: ctx.stable, contextVolatile: ctx.volatile, effort: 'low', messages: [{ role: 'user', content: PROMPTS[kind] }], tools: [] });
    const text = res.content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (!text) return null;
    const msg: Message = {
      ...store.base('milo'), conversationId: conv.id, role: 'milo', text, actionIds: [], links: [], ritualKey: key,
      usage: [{ model: 'haiku', input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, cacheRead: res.usage?.cache_read_input_tokens ?? 0, cacheWrite: res.usage?.cache_creation_input_tokens ?? 0 }],
    };
    await store.commit({ actor: 'milo', kind: 'chat.ritual', description: kind === 'morning' ? 'Morning Briefing' : 'Evening Review', ops: [{ type: 'put', collection: 'messages', record: msg }], idempotencyKey: `ritual.${key}` });
    return findRitual(store.all('messages'), key) ?? msg;
  } finally {
    inFlight.delete(key);
  }
}
