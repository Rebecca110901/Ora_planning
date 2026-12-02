/**
 * Căutare globală (spec cap. 12): lexicală, fără diacritice, în datele autorizate.
 * Fiecare rezultat își spune sursa și duce la înregistrare. Datele sensibile (ciclu, amintiri sensibile)
 * nu apar; atașamentele binare nu sunt scanate. Nu se inventează răspunsuri — doar potriviri reale.
 */
import type { Store } from '@/data/store';
import { noteTitle } from './notes';
import { toLocalDate } from './time';
import type { ID } from './types';

export type SearchSource = 'task' | 'note' | 'project' | 'goal' | 'habit' | 'routine' | 'inbox' | 'conversation' | 'memory' | 'shopping' | 'book' | 'thought';

export const SOURCE_LABEL: Record<SearchSource, string> = {
  task: 'Planner', note: 'Notițe', project: 'Proiecte', goal: 'Obiective', habit: 'Obiceiuri', routine: 'Rutine',
  inbox: 'Inbox', conversation: 'Conversații cu Milo', memory: 'Ce știe Milo', shopping: 'Shopping', book: 'Reading Room', thought: 'Thoughts',
};

export interface SearchResult {
  source: SearchSource;
  id: ID;
  title: string;
  snippet: string;
  date?: string;
  /** ruta în aplicație */
  href: string;
  score: number;
}

export function fold(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ș|ş/g, 's').replace(/ț|ţ/g, 't').toLowerCase();
}

function terms(q: string) {
  return fold(q).split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}-]/gu, '')).filter((t) => t.length >= 2);
}

function around(text: string, ts: string[], max = 110) {
  const f = fold(text);
  const i = Math.min(...ts.map((t) => f.indexOf(t)).filter((x) => x >= 0));
  if (!Number.isFinite(i)) return text.slice(0, max);
  const start = Math.max(0, i - 35);
  const s = text.slice(start, start + max).replace(/\s+/g, ' ').trim();
  return (start > 0 ? '…' : '') + s + (start + max < text.length ? '…' : '');
}

type Access = Partial<Record<'projects' | 'goals' | 'habits' | 'notes' | 'inbox' | 'shopping', boolean>>;

export function searchAll(store: Store, query: string, opts: { tz: string; access?: Access; limit?: number } = { tz: 'UTC' }): SearchResult[] {
  const ts = terms(query);
  if (!ts.length) return [];
  const allow = (k: keyof Access) => opts.access?.[k] !== false;
  const out: SearchResult[] = [];
  const consider = (r: Omit<SearchResult, 'score' | 'snippet'>, title: string, body: string) => {
    const ft = fold(title);
    const fb = fold(body);
    if (!ts.every((t) => ft.includes(t) || fb.includes(t))) return;
    const score = ts.reduce((s, t) => s + (ft.includes(t) ? 3 : 0) + (ft.startsWith(t) ? 2 : 0) + (fb.includes(t) ? 1 : 0), 0);
    const same = !body.trim() || fold(body.trim()) === ft.trim();
    out.push({ ...r, title, snippet: same ? '' : !ts.every((t) => ft.includes(t)) ? around(body, ts) : around(body, ts, 80), score });
  };

  for (const t of store.all('tasks')) {
    if (t.deletedAt) continue;
    const d = t.start ? toLocalDate(t.start, opts.tz) : t.allDayDate ?? undefined;
    consider({ source: 'task', id: t.id, title: t.title, date: d, href: `/?task=${encodeURIComponent(t.id)}` }, t.title, t.description ?? '');
  }
  for (const r of store.all('recurrences')) {
    if (r.deletedAt) continue;
    consider({ source: 'task', id: r.id, title: r.template.title, href: '/planner' }, r.template.title, r.template.description ?? '');
  }
  if (allow('notes')) for (const n of store.all('notes')) {
    if (n.deletedAt) continue;
    const body = [n.body.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/^[-*]\s+/gm, '• '), (n.checklist ?? []).map((c) => c.text).join(' '), n.tags.map((t) => '#' + t).join(' '), (n.attachments ?? []).map((a) => a.name).join(' ')].join('\n');
    consider({ source: 'note', id: n.id, title: noteTitle(n), date: n.updatedAt.slice(0, 10), href: `/notes/${n.id}` }, noteTitle(n), body);
  }
  if (allow('projects')) {
    for (const p of store.all('projects')) {
      if (p.deletedAt) continue;
      const body = [p.purpose, p.description, p.risks, ...(p.resources ?? []).map((r) => `${r.title} ${r.url ?? ''} ${r.text ?? ''}`)].filter(Boolean).join('\n');
      consider({ source: 'project', id: p.id, title: p.title, href: `/projects/${p.id}` }, p.title, body);
    }
    for (const m of store.all('milestones')) {
      if (m.deletedAt) continue;
      const p = store.get('projects', m.projectId);
      if (!p || p.deletedAt) continue;
      consider({ source: 'project', id: m.id, title: `${p.title} › ${m.title}`, href: `/projects/${p.id}` }, `${p.title} › ${m.title}`, '');
    }
  }
  if (allow('goals')) for (const g of store.all('goals')) {
    if (g.deletedAt) continue;
    const body = [g.description, g.reflection, g.statusNote, ...(g.checkpoints ?? []).map((c) => c.title), ...(g.reviews ?? []).map((r) => `${r.intention} ${r.result}`)].filter(Boolean).join('\n');
    consider({ source: 'goal', id: g.id, title: g.title, href: `/goals/${g.id}` }, g.title, body);
  }
  if (allow('habits')) {
    for (const h of store.all('habits')) if (!h.deletedAt) consider({ source: 'habit', id: h.id, title: h.title, href: `/habits/${h.id}` }, h.title, h.description ?? '');
    for (const r of store.all('routines')) if (!r.deletedAt) consider({ source: 'routine', id: r.id, title: r.title, href: '/habits' }, r.title, r.steps.map((s) => s.title).join(', '));
  }
  if (allow('inbox')) for (const i of store.all('inbox')) {
    if (i.deletedAt || i.status !== 'open') continue;
    consider({ source: 'inbox', id: i.id, title: i.text.slice(0, 80), date: i.createdAt.slice(0, 10), href: '/inbox' }, i.text.slice(0, 80), i.text);
  }
  if (allow('shopping')) for (const s of store.all('shoppingItems')) {
    if (s.deletedAt || s.checked) continue;
    consider({ source: 'shopping', id: s.id, title: s.name, href: '/shopping' }, s.name, s.note ?? '');
  }
  for (const b of store.all('books')) {
    if (b.deletedAt) continue;
    consider({ source: 'book', id: b.id, title: b.author ? `${b.title} — ${b.author}` : b.title, href: `/reading/book/${b.id}` }, `${b.title} ${b.author ?? ''}`, [b.genre, b.impression, b.why].filter(Boolean).join('\n'));
  }
  for (const t of store.all('thoughts')) {
    if (t.deletedAt) continue;
    const b = t.bookId ? store.get('books', t.bookId) : undefined;
    consider({ source: 'thought', id: t.id, title: t.text.slice(0, 80), date: t.date, href: '/reading?tab=thoughts' }, t.text.slice(0, 80), [t.text, b?.title, t.author, t.tags.map((x) => '#' + x).join(' ')].filter(Boolean).join('\n'));
  }
  for (const m of store.all('messages')) {
    if (m.deletedAt || !m.text || m.error) continue;
    const conv = store.get('conversations', m.conversationId);
    if (!conv || conv.context === 'inbox') continue;
    consider({ source: 'conversation', id: m.id, title: m.role === 'milo' ? 'Milo' : 'Tu', date: toLocalDate(m.createdAt, opts.tz), href: '/milo' }, '', m.text);
  }
  for (const m of store.all('memory')) {
    if (m.deletedAt || m.sensitive || !m.enabled || m.supersededById) continue;
    consider({ source: 'memory', id: m.id, title: m.content.slice(0, 80), href: '/memory' }, m.content.slice(0, 80), '');
  }

  return out.sort((a, b) => b.score - a.score || (b.date ?? '').localeCompare(a.date ?? '')).slice(0, opts.limit ?? 60);
}
