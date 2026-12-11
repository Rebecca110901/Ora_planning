/**
 * Bucla agentului (spec cap. 15, 20): ascultă → context minim → model → instrumente validate
 * → propuneri care așteaptă confirmare → răspuns bazat pe rezultatele reale.
 */
import type { Store } from '@/data/store';
import { newId } from '@/data/ids';
import { addDays, toLocalDate, toLocalTime } from '../time';
import type { ActionProposal, Conversation, ID, Message, UsageRecord, UserProfile } from '../types';
import { applyCommits, dryStore } from './dryRun';
import { ritualKey } from './rituals';
import { escalated, extraModules, route as pickRoute, type Route } from './router';
import { buildRoutedContext, runTool, toolsFor } from './tools';
import { ESCALATE_TOOL, READ_TOOLS } from './toolNames';

export type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
  | { type: string; [k: string]: unknown };

export interface ApiTurn {
  role: 'user' | 'assistant';
  content: string | Block[];
}

export interface ModelResponse {
  content: Block[];
  stop_reason: string;
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
}

export interface ModelRequest {
  model: 'sonnet' | 'haiku';
  /** partea de context care poate fi pusă în cache */
  context: string;
  /** partea care se schimbă des (ora) — după cache */
  contextVolatile?: string;
  effort?: 'low' | 'medium';
  messages: ApiTurn[];
  tools: unknown[];
}

export interface ModelClient {
  send(req: ModelRequest): Promise<ModelResponse>;
}

export class MiloError extends Error {}

/* ---------- Cost ---------- */

/** USD per milion de tokeni (platform.claude.com/docs/en/about-claude/pricing). */
const PRICES = {
  sonnet: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  haiku: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export function usageCost(u: UsageRecord): number {
  const p = PRICES[u.model];
  return (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite) / 1_000_000;
}

export function monthSpend(messages: Message[], now: Date, tz: string): number {
  const month = toLocalDate(now, tz).slice(0, 7);
  return messages
    .filter((m) => m.usage && toLocalDate(m.createdAt, tz).slice(0, 7) === month)
    .reduce((s, m) => s + m.usage!.reduce((a, u) => a + usageCost(u), 0), 0);
}

/* ---------- Conversații ---------- */

export async function ensureMainConversation(store: Store): Promise<Conversation> {
  const existing = store.all('conversations').find((c) => c.context === 'main');
  if (existing) return existing;
  const c: Conversation = { ...store.base('system'), title: 'Milo', context: 'main', contextRefId: null };
  await store.commit({ actor: 'system', kind: 'chat.conversation', description: 'Conversație nouă', ops: [{ type: 'put', collection: 'conversations', record: c }], idempotencyKey: 'chat.main' });
  return store.all('conversations').find((x) => x.context === 'main')!;
}

export function conversationMessages(store: Store, conversationId: ID): Message[] {
  return store.all('messages').filter((m) => m.conversationId === conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

const THINKING_TYPES = new Set(['thinking', 'redacted_thinking']);

/**
 * Blocurile de „gândire” sunt legate criptografic de contextul exact în care au fost produse.
 * Contextul (agenda) se schimbă între mesaje, deci în istoric le eliminăm; restul turei rămâne.
 */
function stripThinking(turn: ApiTurn): ApiTurn {
  if (turn.role !== 'assistant' || typeof turn.content === 'string') return turn;
  const content = turn.content.filter((b) => !THINKING_TYPES.has(b.type));
  return { role: 'assistant', content: content.length ? content : [{ type: 'text', text: '…' }] };
}

/** Istoricul trimis modelului: ultimele perechi complete, cu turele de instrumente păstrate. */
export function buildHistory(messages: Message[], maxPairs = 6): ApiTurn[] {
  const pairs: ApiTurn[][] = [];
  for (let i = 0; i < messages.length - 1; i++) {
    const u = messages[i];
    const m = messages[i + 1];
    if (u.role !== 'user' || m.role !== 'milo' || m.error || !m.apiTurns?.length) continue;
    pairs.push([{ role: 'user', content: u.text }, ...(m.apiTurns as ApiTurn[]).map(stripThinking)]);
    i++;
  }
  return pairs.slice(-maxPairs).flat();
}

/** O conversație nouă începe după o pauză de peste 3 ore sau într-o zi nouă. */
export const SESSION_GAP_MS = 3 * 3600_000;

/**
 * Începutul conversației curente: mesajele de dinainte (de ieri, de azi-dimineață după o pauză lungă)
 * nu mai sunt trimise lui Milo ca „aceeași discuție”. Mesajele automate (briefing, bon, inbox) nu contează.
 */
export function sessionStart(messages: Message[], now: Date, tz: string): string | null {
  const chat = messages.filter((m) => !m.ritualKey && (m.role === 'user' || m.apiTurns?.length || m.error));
  const last = chat[chat.length - 1];
  if (!last) return null;
  const nowIso = now.toISOString();
  const gap = (a: string, b: string) => Date.parse(b) - Date.parse(a);
  const sameDay = (a: string, b: string) => toLocalDate(new Date(a), tz) === toLocalDate(new Date(b), tz);
  if (gap(last.createdAt, nowIso) > SESSION_GAP_MS || (gap(last.createdAt, nowIso) > 0 && !sameDay(last.createdAt, nowIso))) return nowIso;
  let start = last.createdAt;
  for (let i = chat.length - 2; i >= 0; i--) {
    const a = chat[i].createdAt;
    if (gap(a, start) > SESSION_GAP_MS || !sameDay(a, start)) break;
    start = a;
  }
  return start;
}

/** O notă pentru Milo despre ce a fost înainte, ca să nu confunde discuțiile. */
function sessionNote(messages: Message[], from: string | null, now: Date, tz: string) {
  const earlier = messages.filter((m) => m.role === 'user' && (!from || m.createdAt < from));
  const last = earlier[earlier.length - 1];
  if (!last) return '';
  const d = toLocalDate(new Date(last.createdAt), tz);
  const today = toLocalDate(now, tz);
  const when = d === today ? `azi la ${toLocalTime(new Date(last.createdAt), tz)}` : d === addDays(today, -1) ? 'ieri' : `pe ${d}`;
  return `CONVERSAȚIE: aceasta e o conversație NOUĂ${from ? ` (începută la ${toLocalTime(new Date(from), tz)})` : ''}. Ultima discuție anterioară a fost ${when} și s-a încheiat; nu o continua și nu presupune că utilizatoarea se referă la ea, decât dacă o pomenește explicit. Ce trebuia ținut minte de atunci e în MEMORIE sau în date (planner, liste).`;
}

const MAX_STEPS = 6;

export async function runTurn(opts: {
  store: Store;
  profile: UserProfile;
  client: ModelClient;
  conversationId: ID;
  text: string;
  now?: Date;
}): Promise<Message> {
  const { store, profile, client, conversationId } = opts;
  const now = opts.now ?? new Date();
  const text = opts.text.trim();
  if (!text) throw new MiloError('Mesaj gol.');

  const spent = monthSpend(store.all('messages'), now, profile.timezone);
  if (spent >= profile.aiMonthlyBudgetUsd) {
    throw new MiloError(`Ai atins limita lunară pentru Milo (${profile.aiMonthlyBudgetUsd} USD). Funcțiile manuale merg în continuare; limita se resetează la începutul lunii.`);
  }

  const conv = store.get('conversations', conversationId);
  const all = conversationMessages(store, conversationId);
  const auto = sessionStart(all, now, profile.timezone);
  const from = [auto, conv?.historyFrom ?? null].filter((x): x is string => !!x).sort().pop() ?? null;
  const history = buildHistory(all.filter((m) => !from || m.createdAt >= from));
  const note0 = history.length ? '' : sessionNote(all, from, now, profile.timezone);
  // Ce i-a spus Milo azi în briefing / Evening Review (ca să poată discuta despre el).
  const ritualToday = store.all('messages').filter((m) => !m.deletedAt && !m.error && (m.ritualKey === ritualKey('morning', now, profile.timezone) || m.ritualKey === ritualKey('evening', now, profile.timezone))).map((m) => `${m.ritualKey!.startsWith('morning') ? 'Morning briefing' : 'Evening Review'} de azi (scris de tine): „${m.text}”`).join('\n');
  const note = [note0, ritualToday].filter(Boolean).join('\n');
  const userMsg: Message = { ...store.base('manual'), conversationId, role: 'user', text, actionIds: [], links: [] };
  await store.commit({ actor: 'user', kind: 'chat.message', description: 'Mesaj către Milo', ops: [{ type: 'put', collection: 'messages', record: userMsg }] });

  const access = store.all('permissions')[0]?.aiAccess as Partial<Record<string, boolean>> | undefined;
  const prevMilo = [...all].reverse().find((m) => m.role === 'milo' && !m.ritualKey && m.route && (!from || m.createdAt >= from));
  let r: Route = pickRoute({ text, previous: prevMilo?.route ? { tier: prevMilo.route.tier, intent: prevMilo.route.intent as Route['intent'], groups: prevMilo.route.groups as Route['groups'] } : null, access });
  r = { ...r, modules: [...new Set([...r.modules, ...extraModules(text)])] };
  let escalatedTurn = false;

  let turns: ApiTurn[] = [];
  let proposals: ActionProposal[] = [];
  const actionIds: ID[] = [];
  const usage: UsageRecord[] = [];
  let finalText = '';
  let error: string | null = null;

  try {
    // Previzualizare: modificările se pregătesc pe o copie; nimic nu se salvează fără confirmarea ei.
    let dry = dryStore(store);
    let messages: ApiTurn[] = [...history, { role: 'user', content: text }];
    // Contextul rămâne IDENTIC pe toată durata unui răspuns (cerință a blocurilor de gândire și a cache-ului).
    let ctx = buildRoutedContext(store, profile, now, r, text);
    if (note) ctx = { ...ctx, stable: `${ctx.stable}\n${note}` };
    for (let step = 0; step < r.maxSteps; step++) {
      const res = await client.send({ model: r.tier, context: ctx.stable, contextVolatile: ctx.volatile, effort: r.effort, messages, tools: toolsFor(r.groups, r.tier === 'haiku') });
      usage.push({
        model: r.tier,
        input: res.usage?.input_tokens ?? 0,
        output: res.usage?.output_tokens ?? 0,
        cacheRead: res.usage?.cache_read_input_tokens ?? 0,
        cacheWrite: res.usage?.cache_creation_input_tokens ?? 0,
      });
      const uses = res.content.filter((b): b is { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> } => b.type === 'tool_use');

      // Escaladare: Haiku predă cererea lui Sonnet (o singură dată), cu tot setul de instrumente permis.
      if (r.tier === 'haiku' && !escalatedTurn && uses.some((u) => u.name === ESCALATE_TOOL)) {
        escalatedTurn = true;
        r = escalated(r, access);
        ctx = buildRoutedContext(store, profile, now, r, text);
        if (note) ctx = { ...ctx, stable: `${ctx.stable}\n${note}` };
        dry = dryStore(store);
        turns = []; proposals = []; finalText = '';
        messages = [...history, { role: 'user', content: text }];
        step = -1;
        continue;
      }

      const assistant: ApiTurn = { role: 'assistant', content: res.content };
      turns.push(assistant);
      messages = [...messages, assistant];
      const texts = res.content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map((b) => b.text);
      if (texts.length) finalText = texts.join('\n').trim();
      if (res.stop_reason !== 'tool_use' || uses.length === 0) break;

      const results: Block[] = [];
      for (const u of uses) {
        let content: string;
        let isError = false;
        if (u.name === ESCALATE_TOOL) {
          content = JSON.stringify({ ok: false, error: 'Escaladarea nu e disponibilă acum; răspunde cu ce ai.' });
        } else if (READ_TOOLS.has(u.name)) {
          const out = await runTool(u.name, u.input ?? {}, { store: dry.store, profile, now }, false);
          if (out.status === 'done') content = JSON.stringify({ ok: true, result: out.result });
          else { content = JSON.stringify({ ok: false, error: out.status === 'error' ? out.message : out.summary }); isError = out.status === 'error'; }
        } else {
          // Orice modificare → propunere: rulează pe copie (validare reală + rezumat), se aplică doar la confirmare.
          // Întâi ca o cerere obișnuită (ca să aflăm avertismentele: suprapuneri, activități fixe), apoi, dacă e nevoie, confirmată.
          let out = await runTool(u.name, u.input ?? {}, { store: dry.store, profile, now }, false);
          let warning: string | null = null;
          if (out.status === 'needs_confirmation') {
            warning = out.reason ?? null;
            const first = out.summary;
            const out2 = await runTool(u.name, u.input ?? {}, { store: dry.store, profile, now }, true);
            out = out2.status === 'done' ? { ...out2, summary: first || out2.summary } : out2;
          }
          const commits = dry.take();
          if (out.status === 'error') { content = JSON.stringify({ ok: false, error: out.message }); isError = true; }
          else {
            const summary = out.summary || u.name;
            proposals.push({ id: newId(), tool: u.name, input: u.input ?? {}, summary, status: 'pending', commits: commits.length ? commits as ActionProposal['commits'] : null });
            content = JSON.stringify({ ok: true, proposed: true, proposal: summary, warning: warning ?? undefined, preview: out.status === 'done' ? out.result : undefined, note: 'PROPUNERE — NU e încă făcută. Ea o vede pe un card și o confirmă cu o atingere. Descrie scurt ce propui (și avertismentul, dacă există), nu spune că s-a făcut. Id-urile noi din previzualizare sunt provizorii.' });
          }
        }
        results.push({ type: 'tool_result', tool_use_id: u.id, content, is_error: isError || undefined });
      }
      const toolTurn: ApiTurn = { role: 'user', content: results };
      turns.push(toolTurn);
      messages = [...messages, toolTurn];
      if (step === r.maxSteps - 1) finalText = finalText || (proposals.length ? 'Ți-am pregătit propunerea de mai jos.' : 'Am făcut ce am putut în pașii disponibili; spune-mi ce mai ajustăm.');
    }
    // Ultima tură trimisă modelului trebuie să fie a asistentului, ca istoricul să rămână valid.
    if (turns.length && turns[turns.length - 1].role === 'user') {
      turns.push({ role: 'assistant', content: [{ type: 'text', text: finalText || 'Gata.' }] });
    }
    if (!finalText) finalText = proposals.length ? 'Ți-am pregătit o propunere — confirmă dacă e în regulă.' : 'Gata.';
  } catch (e) {
    const msg = (e as Error).message || 'Milo nu a putut răspunde.';
    error = proposals.length ? `Am pregătit ${proposals.length} ${proposals.length === 1 ? 'propunere' : 'propuneri'} (le vezi mai jos), dar apoi a apărut o eroare: ${msg}` : msg;
  }

  const miloMsg: Message = {
    ...store.base('milo'), conversationId, role: 'milo',
    text: error ? '' : finalText, error, actionIds, links: [], proposals,
    apiTurns: error ? undefined : turns, usage,
    route: { tier: r.tier, intent: r.intent, groups: r.groups, escalated: escalatedTurn || undefined },
  };
  await store.commit({ actor: 'milo', kind: 'chat.message', description: 'Răspuns Milo', ops: [{ type: 'put', collection: 'messages', record: miloMsg }] });
  return miloMsg;
}

/** Confirmarea/refuzul unei propuneri. Execuția trece din nou prin validare. */
export async function resolveProposal(store: Store, profile: UserProfile, messageId: ID, proposalId: ID, accept: boolean, now = new Date()) {
  const m = store.get('messages', messageId);
  const p = m?.proposals?.find((x) => x.id === proposalId);
  if (!m || !p) throw new MiloError('Propunerea nu mai există.');
  if (p.status !== 'pending') throw new MiloError('Propunerea a fost deja rezolvată.');
  let updated: ActionProposal;
  let actionId: string | undefined;
  if (!accept) updated = { ...p, status: 'rejected' };
  else if (p.commits?.length) {
    try {
      const ids = await applyCommits(store, p.commits);
      actionId = ids[ids.length - 1];
      updated = { ...p, status: 'confirmed', actionId: actionId ?? null, actionIds: ids };
    } catch (e) {
      updated = { ...p, status: 'failed', error: (e as Error).message };
    }
  } else {
    const out = await runTool(p.tool, p.input, { store, profile, now }, true);
    if (out.status === 'done') {
      actionId = out.actionId;
      updated = { ...p, status: 'confirmed', actionId: actionId ?? null };
    } else {
      updated = { ...p, status: 'failed', error: out.status === 'error' ? out.message : 'Necesită din nou confirmare.' };
    }
  }
  const latest = store.get('messages', messageId)!;
  await store.commit({
    actor: 'user', kind: 'chat.proposal', description: accept ? 'Propunere confirmată' : 'Propunere refuzată',
    ops: [{ type: 'patch', collection: 'messages', id: messageId, changes: { proposals: latest.proposals!.map((x) => (x.id === proposalId ? updated : x)) } }],
  });
  return { proposal: updated, actionId };
}

/** „Confirmă tot”: aplică propunerile în ordinea în care au fost pregătite. */
export async function resolveAll(store: Store, profile: UserProfile, messageId: ID, accept: boolean, now = new Date()) {
  const m = store.get('messages', messageId);
  const pend = (m?.proposals ?? []).filter((p) => p.status === 'pending');
  const out = [];
  for (const p of pend) out.push(await resolveProposal(store, profile, messageId, p.id, accept, now));
  return out;
}

/** „Conversație nouă”: Milo nu mai primește mesajele de până acum ca discuție curentă (rămân vizibile). */
export async function startNewConversation(store: Store, conversationId: ID, now = new Date()) {
  await store.commit({ actor: 'user', kind: 'chat.new', description: 'Conversație nouă cu Milo', ops: [{ type: 'patch', collection: 'conversations', id: conversationId, changes: { historyFrom: now.toISOString() } }] });
}
