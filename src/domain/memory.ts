/**
 * Memoria lui Milo (spec cap. 16): structurată, cu proveniență, statut (declarat/observat/dedus),
 * expirare pentru faptele temporare, înlocuire pentru preferințele schimbate și control total
 * al utilizatoarei. Datele sensibile se salvează doar cu acord explicit.
 */
import type { Actor, Store } from '@/data/store';
import type { ID, Instant, MemoryItem } from './types';

export type MemoryKind = MemoryItem['kind'];
export type MemoryBasis = MemoryItem['basis'];

export const KIND_LABELS: Record<MemoryKind, string> = {
  permanent: 'Despre mine și preferințe',
  dynamic: 'Program și situația actuală',
  temporary: 'Temporar',
  learned: 'Tipare observate',
};

export const BASIS_LABELS: Record<MemoryBasis, string> = {
  declared: 'mi-ai spus',
  observed: 'am observat',
  inferred: 'am dedus',
};

/** Amintiri active: activate, neexpirate, neînlocuite, neșterse. */
export function activeMemories(items: MemoryItem[], now: Date): MemoryItem[] {
  return items
    .filter((m) => !m.deletedAt && m.enabled && !m.supersededById && (!m.expiresAt || Date.parse(m.expiresAt) > now.getTime()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export interface RememberInput {
  content: string;
  kind: MemoryKind;
  basis?: MemoryBasis;
  provenance: string;
  confidence?: number | null;
  expiresAt?: Instant | null;
  sensitive?: boolean;
  replacesId?: ID | null;
}

export function validateMemory(i: RememberInput) {
  const c = i.content.trim();
  if (!c) throw new Error('Conținutul amintirii lipsește.');
  if (c.length > 400) throw new Error('Amintirea e prea lungă (max. 400 caractere) — păstrează doar esențialul.');
  if (!['permanent', 'dynamic', 'temporary', 'learned'].includes(i.kind)) throw new Error('Tip de memorie invalid.');
  if (i.kind === 'temporary' && !i.expiresAt) throw new Error('O informație temporară are nevoie de o dată de expirare.');
  return c;
}

export async function remember(store: Store, i: RememberInput, actor: Actor = 'user') {
  const content = validateMemory(i);
  const basis: MemoryBasis = i.basis ?? 'declared';
  const item: MemoryItem = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    content,
    kind: i.kind,
    provenance: i.provenance,
    basis,
    confidence: basis === 'inferred' ? Math.max(0, Math.min(1, i.confidence ?? 0.5)) : null,
    expiresAt: i.expiresAt ?? null,
    sensitive: !!i.sensitive,
    enabled: true,
    supersededById: null,
  };
  const ops: Parameters<Store['commit']>[0]['ops'] = [{ type: 'put', collection: 'memory', record: item }];
  if (i.replacesId) {
    const old = store.get('memory', i.replacesId);
    if (!old) throw new Error('Amintirea de înlocuit nu există.');
    ops.push({ type: 'patch', collection: 'memory', id: old.id, changes: { supersededById: item.id } });
  }
  const entry = await store.commit({ actor, kind: 'memory.add', description: `Reținut: ${content.slice(0, 60)}`, ops });
  return { item, actionId: entry.id };
}

export async function updateMemory(store: Store, m: MemoryItem, changes: Partial<Pick<MemoryItem, 'content' | 'enabled'>>, actor: Actor = 'user') {
  const ch: Partial<MemoryItem> = { ...changes };
  if (ch.content !== undefined) {
    ch.content = validateMemory({ ...m, content: ch.content, provenance: m.provenance });
    // corecția utilizatoarei are prioritate: devine informație declarată
    ch.basis = 'declared';
    ch.confidence = null;
    ch.provenance = 'corectat de tine';
  }
  return store.commit({ actor, kind: 'memory.update', description: 'Amintire modificată', ops: [{ type: 'patch', collection: 'memory', id: m.id, changes: ch, expectedVersion: m.version }] });
}

/**
 * „Uită asta”: șterge amintirea și taie istoricul conversației trimis lui Milo până în acest moment,
 * ca informația să nu fie regenerată din mesajele vechi. Mesajele rămân vizibile pentru tine.
 */
export async function forget(store: Store, m: MemoryItem, actor: Actor = 'user', now = new Date()) {
  const ops: Parameters<Store['commit']>[0]['ops'] = [{ type: 'delete', collection: 'memory', id: m.id, hard: true }];
  const cut = store.tick(now);
  for (const c of store.all('conversations')) {
    ops.push({ type: 'patch', collection: 'conversations', id: c.id, changes: { historyFrom: cut } });
  }
  return store.commit({ actor, kind: 'memory.forget', description: 'O amintire a fost ștearsă', ops });
}

/** Rezumatul memoriei pentru contextul lui Milo (doar ce e activ). */
/**
 * Pregătire pentru Milo Memory 2.0: nu trimitem toată memoria la fiecare mesaj.
 * Până la 20 de elemente active → toate (cum era). Peste → regulile și preferințele permanente
 * + elementele care au cuvinte în comun cu cererea, cel mult `max`.
 */
export function selectMemories(items: MemoryItem[], text: string, now: Date, max = 20): MemoryItem[] {
  const act = activeMemories(items, now);
  if (act.length <= max) return act;
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = new Set(fold(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 5)));
  const score = (m: MemoryItem) => {
    const ws = fold(m.content).split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 5));
    const overlap = ws.filter((w) => words.has(w)).length;
    return overlap * 3 + (m.kind === 'permanent' ? 2 : 0) + (m.section === 'rules' || m.section === 'style' || m.section === 'profile' ? 3 : 0) + (m.basis === 'declared' ? 1 : 0);
  };
  return [...act].sort((a, b) => score(b) - score(a) || b.createdAt.localeCompare(a.createdAt)).slice(0, max)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function memoryContext(items: MemoryItem[], now: Date): string {
  const act = activeMemories(items, now);
  if (!act.length) return 'MEMORIE: nimic reținut încă.';
  const line = (m: MemoryItem) =>
    `  [${m.id}] (${m.kind}, ${m.basis}${m.basis === 'inferred' ? `, încredere ${Math.round((m.confidence ?? 0.5) * 100)}%` : ''}${m.expiresAt ? `, expiră ${m.expiresAt.slice(0, 10)}` : ''}) ${m.content}`;
  return ['MEMORIE (ce știi despre utilizatoare; inferențele nu sunt fapte):', ...act.map(line)].join('\n');
}
