/**
 * Notițe (spec cap. 12): spațiu de păstrare — NU se transformă automat în sarcini și nu generează alerte.
 * Formatare simplă în text: „# ” titlu, „- ” listă, „**text**” îngroșat. Checklist separat, structurat.
 */
import { newId } from '@/data/ids';
import type { Actor, Store } from '@/data/store';
import type { Attachment, ChecklistItem, ID, Note } from './types';

export const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;

export function normalizeTag(t: string) {
  return t.trim().replace(/^#/, '').replace(/\s+/g, '-').toLowerCase().slice(0, 30);
}

export function noteTitle(n: Pick<Note, 'title' | 'body'>) {
  if (n.title.trim()) return n.title.trim();
  const first = n.body.split('\n').map((l) => l.replace(/^#+\s*|^-\s*|\*\*/g, '').trim()).find(Boolean);
  return first ? first.slice(0, 60) : 'Notiță fără titlu';
}

export function snippet(body: string, max = 120) {
  const flat = body.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/^-\s*/gm, '• ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

export interface NoteDraft {
  title?: string;
  body?: string;
  tags?: string[];
  projectId?: ID | null;
  goalId?: ID | null;
  checklist?: ChecklistItem[];
}

export async function createNote(store: Store, d: NoteDraft = {}, actor: Actor = 'user') {
  const n: Note = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'),
    title: (d.title ?? '').trim().slice(0, 160), body: d.body ?? '', tags: [...new Set((d.tags ?? []).map(normalizeTag).filter(Boolean))],
    pinned: false, archived: false, projectId: d.projectId ?? null, goalId: d.goalId ?? null, checklist: d.checklist ?? [], attachments: [],
  };
  await store.commit({ actor, kind: 'note.create', description: `Notiță: ${noteTitle(n)}`, ops: [{ type: 'put', collection: 'notes', record: n }] });
  return n;
}

export async function updateNote(store: Store, n: Note, changes: Partial<Note>, actor: Actor = 'user', description = `Notiță modificată: ${noteTitle({ ...n, ...changes })}`) {
  if (changes.title !== undefined && changes.title.length > 160) throw new Error('Titlul e prea lung.');
  if (changes.tags) changes = { ...changes, tags: [...new Set(changes.tags.map(normalizeTag).filter(Boolean))] };
  // fără expectedVersion: editorul salvează des și ultima scriere e cea dorită
  return store.commit({ actor, kind: 'note.update', description, ops: [{ type: 'patch', collection: 'notes', id: n.id, changes }] });
}

export async function deleteNote(store: Store, n: Note) {
  return store.commit({ actor: 'user', kind: 'note.delete', description: `Notiță ștearsă: ${noteTitle(n)}`, ops: [{ type: 'delete', collection: 'notes', id: n.id }] });
}

export async function addAttachment(store: Store, n: Note, a: Omit<Attachment, 'id' | 'createdAt'>) {
  if (a.size > MAX_ATTACHMENT_BYTES) throw new Error('Fișierul e prea mare (max. 6 MB).');
  if (!/^data:/.test(a.dataUrl)) throw new Error('Atașament invalid.');
  const item: Attachment = { ...a, id: newId(), createdAt: store.tick() };
  return updateNote(store, n, { attachments: [...(n.attachments ?? []), item] }, 'user', `Atașament: ${a.name}`);
}

export async function removeAttachment(store: Store, n: Note, id: ID) {
  return updateNote(store, n, { attachments: (n.attachments ?? []).filter((x) => x.id !== id) }, 'user', 'Atașament șters');
}

/** Exportă notița ca text Markdown (fără atașamente binare). */
export function noteToMarkdown(n: Note, extra?: { project?: string; goal?: string }) {
  const lines = [`# ${noteTitle(n)}`, ''];
  if (n.tags.length) lines.push(n.tags.map((t) => `#${t}`).join(' '), '');
  if (extra?.project) lines.push(`Proiect: ${extra.project}`);
  if (extra?.goal) lines.push(`Obiectiv: ${extra.goal}`);
  if (extra?.project || extra?.goal) lines.push('');
  if (n.body.trim()) lines.push(n.body.trim(), '');
  if (n.checklist?.length) lines.push(...n.checklist.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}`), '');
  if (n.attachments?.length) lines.push('Atașamente: ' + n.attachments.map((a) => a.name).join(', '));
  return lines.join('\n').trim() + '\n';
}

/** Împarte textul în blocuri pentru afișare formatată. */
export type Block = { kind: 'h' | 'li' | 'p'; spans: { text: string; bold: boolean }[] };

export function parseBody(body: string): Block[] {
  return body.split('\n').filter((l, i, arr) => l.trim() || (i > 0 && arr[i - 1].trim())).map((line) => {
    let kind: Block['kind'] = 'p';
    let text = line;
    if (/^#{1,3}\s/.test(line)) { kind = 'h'; text = line.replace(/^#{1,3}\s/, ''); }
    else if (/^[-*•]\s/.test(line)) { kind = 'li'; text = line.replace(/^[-*•]\s/, ''); }
    const spans = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p) => (p.startsWith('**') && p.endsWith('**') ? { text: p.slice(2, -2), bold: true } : { text: p, bold: false }));
    return { kind, spans: spans.length ? spans : [{ text: '', bold: false }] };
  });
}
