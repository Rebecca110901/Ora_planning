/**
 * Reading Room — lecturi, bibliotecă, idei de păstrat, evoluție și challenge-ul anual.
 *
 * Reguli de calcul:
 * - progresul unei cărți vine din sesiuni (pagina maximă atinsă), plus pagina de start opțională;
 * - paginile, timpul și zilele active se numără DOAR din sesiunile înregistrate, în ziua în care
 *   au fost citite — cărțile adăugate retroactiv nu primesc un istoric inventat;
 * - o carte intră în challenge-ul anului în care a fost terminată (finishedOn), indiferent de început;
 * - Favorites și To buy sunt marcaje, nu statusuri.
 */
import type { Store } from '@/data/store';
import { addHabitFromReading } from './readingHabit';
import { addDays, weekday } from './time';
import type { Book, BookCollection, BookStatus, ID, LocalDate, LocalTime, ReadingSession, ReadingSettings, ReadingYear, Thought, ThoughtType } from './types';

export const STATUS_LABEL: Record<BookStatus, string> = { reading: 'Currently reading', want: 'Want to read', finished: 'Finished', on_hold: 'On hold', dnf: 'Did not finish' };
export const STATUS_RO: Record<BookStatus, string> = { reading: 'În lectură', want: 'De citit', finished: 'Terminată', on_hold: 'În pauză', dnf: 'Abandonată' };
export const THOUGHT_LABEL: Record<ThoughtType, string> = { quote: 'Quote', idea: 'Idea', reflection: 'Reflection', takeaway: 'Takeaway' };
export const PRIORITY_LABEL: Record<1 | 2 | 3, string> = { 1: 'Prioritate mare', 2: 'Prioritate normală', 3: 'Cândva' };

export interface ReadingData {
  books: Book[];
  sessions: ReadingSession[];
  thoughts: Thought[];
  collections: BookCollection[];
  years: ReadingYear[];
  settings: ReadingSettings | null;
}

type Get = <K extends 'books' | 'readingSessions' | 'thoughts' | 'bookCollections' | 'readingYears' | 'readingSettings'>(k: K) => unknown[];
const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

export function readingData(get: Get): ReadingData {
  return {
    books: live(get('books') as Book[]),
    sessions: live(get('readingSessions') as ReadingSession[]),
    thoughts: live(get('thoughts') as Thought[]),
    collections: live(get('bookCollections') as BookCollection[]),
    years: live(get('readingYears') as ReadingYear[]),
    settings: live(get('readingSettings') as ReadingSettings[])[0] ?? null,
  };
}

const sessionPages = (s: ReadingSession) => Math.max(0, s.toPage - s.fromPage);

/* ---------- Progresul unei cărți ---------- */

export function bookSessions(d: ReadingData, bookId: ID) {
  return d.sessions.filter((s) => s.bookId === bookId).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export function currentPage(b: Book, sessions: ReadingSession[]) {
  const mine = sessions.filter((s) => s.bookId === b.id);
  return Math.max(b.startPage ?? 0, ...mine.map((s) => s.toPage), 0);
}

export function bookProgress(b: Book, sessions: ReadingSession[]) {
  const page = b.status === 'finished' && b.pages ? b.pages : currentPage(b, sessions);
  const total = b.pages ?? null;
  const fraction = total ? Math.min(1, page / total) : null;
  return { page, total, fraction, percent: fraction == null ? null : Math.round(fraction * 100), remaining: total ? Math.max(0, total - page) : null };
}

/* ---------- Statistici ---------- */

export interface Period { from: LocalDate; to: LocalDate }

export function firstActivity(d: ReadingData): LocalDate | null {
  const dates = [...d.sessions.map((s) => s.date), ...d.books.flatMap((b) => [b.startedOn, b.finishedOn]).filter((x): x is string => !!x), ...d.thoughts.map((t) => t.date)].sort();
  return dates[0] ?? null;
}

export function finishedIn(d: ReadingData, p: Period) {
  return d.books.filter((b) => b.status === 'finished' && b.finishedOn && b.finishedOn >= p.from && b.finishedOn <= p.to)
    .sort((a, b) => a.finishedOn!.localeCompare(b.finishedOn!) || a.createdAt.localeCompare(b.createdAt));
}

export function stats(d: ReadingData, p: Period) {
  const finished = finishedIn(d, p);
  const sessions = d.sessions.filter((s) => s.date >= p.from && s.date <= p.to && d.books.some((b) => b.id === s.bookId));
  // Cărțile terminate fără nicio sesiune (adăugate retroactiv/importate): paginile lor se socotesc
  // la data finalizării. Nu se inventează zile active sau timp de lectură.
  const noSessions = finished.filter((b) => b.pages && !d.sessions.some((s) => s.bookId === b.id));
  const loggedPages = sessions.reduce((n, s) => n + sessionPages(s), 0);
  const pages = loggedPages + noSessions.reduce((n, b) => n + b.pages!, 0);
  const minutes = sessions.reduce((n, s) => n + (s.minutes ?? 0), 0);
  const days = new Set(sessions.map((s) => s.date));
  const pageDays = new Set(sessions.filter((s) => sessionPages(s) > 0).map((s) => s.date));
  const thoughts = d.thoughts.filter((t) => t.date >= p.from && t.date <= p.to);
  const rated = finished.filter((b) => b.rating);
  const genres = new Map<string, number>();
  for (const b of finished) if (b.genre?.trim()) genres.set(b.genre.trim(), (genres.get(b.genre.trim()) ?? 0) + 1);
  const longest = [...finished].filter((b) => b.pages).sort((a, b) => b.pages! - a.pages!)[0] ?? null;
  const byMonth = new Map<string, { finished: number; pages: number }>();
  for (const b of finished) { const k = b.finishedOn!.slice(0, 7); const v = byMonth.get(k) ?? { finished: 0, pages: 0 }; byMonth.set(k, { ...v, finished: v.finished + 1 }); }
  for (const s of sessions) { const k = s.date.slice(0, 7); const v = byMonth.get(k) ?? { finished: 0, pages: 0 }; byMonth.set(k, { ...v, pages: v.pages + sessionPages(s) }); }
  for (const b of noSessions) { const k = b.finishedOn!.slice(0, 7); const v = byMonth.get(k) ?? { finished: 0, pages: 0 }; byMonth.set(k, { ...v, pages: v.pages + b.pages! }); }
  const bestMonth = [...byMonth].filter(([, v]) => v.pages > 0).sort((a, b) => b[1].pages - a[1].pages)[0]?.[0] ?? null;
  return {
    finished, finishedCount: finished.length, pages, loggedPages, minutes, activeDays: days.size, thoughts: thoughts.length,
    avgRating: rated.length ? Math.round((rated.reduce((n, b) => n + b.rating!, 0) / rated.length) * 10) / 10 : null,
    /** Doar paginile din sesiuni, pe zilele distincte cu astfel de sesiuni. */
    avgPagesPerDay: pageDays.size ? Math.round(loggedPages / pageDays.size) : null,
    genres: [...genres].map(([genre, count]) => ({ genre, count })).sort((a, b) => b.count - a.count),
    longest, byMonth, bestMonth,
    favorite: favoriteOf(finished),
    /** Cărți terminate fără nicio sesiune (paginile lor sunt socotite la data finalizării). */
    finishedWithoutSessions: finished.filter((b) => !d.sessions.some((s) => s.bookId === b.id)).length,
  };
}

function favoriteOf(books: Book[]): Book | null {
  return books.filter((b) => b.favorite || b.rating).sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (b.rating ?? 0) - (a.rating ?? 0) || (b.finishedOn ?? '').localeCompare(a.finishedOn ?? ''))[0] ?? null;
}

export function pagesByDay(d: ReadingData, p: Period) {
  const m = new Map<LocalDate, number>();
  for (const s of d.sessions) if (s.date >= p.from && s.date <= p.to) m.set(s.date, (m.get(s.date) ?? 0) + sessionPages(s));
  return m;
}

export function dayDetail(d: ReadingData, date: LocalDate) {
  const ss = d.sessions.filter((s) => s.date === date);
  const books = [...new Set(ss.map((s) => s.bookId))].map((id) => {
    const mine = ss.filter((s) => s.bookId === id);
    return { book: d.books.find((b) => b.id === id) ?? null, pages: mine.reduce((n, s) => n + sessionPages(s), 0), minutes: mine.reduce((n, s) => n + (s.minutes ?? 0), 0) };
  }).filter((x) => x.book);
  return { books, pages: books.reduce((n, x) => n + x.pages, 0), minutes: books.reduce((n, x) => n + x.minutes, 0), thoughts: d.thoughts.filter((t) => t.date === date) };
}

/* ---------- Challenge ---------- */

export function yearRecord(d: ReadingData, year: number) {
  return d.years.find((y) => y.year === year) ?? null;
}

export function challengeProgress(d: ReadingData, year: number, today: LocalDate) {
  const y = yearRecord(d, year);
  const p = { from: `${year}-01-01`, to: `${year}-12-31` };
  const books = finishedIn(d, p).length;
  const pages = stats(d, p).pages;
  const goal = y?.booksGoal ?? null;
  const ty = Number(today.slice(0, 4));
  const monthsLeft = year < ty ? 0 : year > ty ? 12 : 12 - Number(today.slice(5, 7)) + 1;
  const remaining = goal ? Math.max(0, goal - books) : null;
  return {
    year, record: y, books, goal, pages, pagesGoal: y?.pagesGoal ?? null,
    fraction: goal ? Math.min(1, books / goal) : null,
    percent: goal ? Math.round((books / goal) * 100) : null,
    remaining,
    perMonth: remaining && monthsLeft ? Math.round((remaining / monthsLeft) * 10) / 10 : null,
    pagesFraction: y?.pagesGoal ? Math.min(1, pages / y.pagesGoal) : null,
  };
}

export async function saveYear(store: Store, d: ReadingData, year: number, changes: Partial<Pick<ReadingYear, 'booksGoal' | 'pagesGoal' | 'plannedBookIds' | 'favoriteBookId'>>) {
  if (changes.booksGoal != null && (!Number.isInteger(changes.booksGoal) || changes.booksGoal < 1 || changes.booksGoal > 1000)) throw new Error('Obiectivul de cărți trebuie să fie între 1 și 1000.');
  if (changes.pagesGoal != null && (!Number.isInteger(changes.pagesGoal) || changes.pagesGoal < 1)) throw new Error('Obiectivul de pagini trebuie să fie un număr pozitiv.');
  const cur = yearRecord(d, year);
  if (cur) {
    await store.commit({ actor: 'user', kind: 'reading.year', description: `A year of reading ${year} actualizat`, ops: [{ type: 'patch', collection: 'readingYears', id: cur.id, changes }] });
    return;
  }
  const rec: ReadingYear = { ...store.base('manual'), year, booksGoal: null, pagesGoal: null, plannedBookIds: [], favoriteBookId: null, ...changes };
  await store.commit({ actor: 'user', kind: 'reading.year', description: `A year of reading ${year}`, ops: [{ type: 'put', collection: 'readingYears', record: rec }], idempotencyKey: `reading.year.${year}.${rec.id}` });
}

/** Retrospectiva anului („A year between pages”). */
export function yearInBooks(d: ReadingData, year: number, today: LocalDate) {
  const p = { from: `${year}-01-01`, to: `${year}-12-31` };
  const st = stats(d, p);
  const y = yearRecord(d, year);
  const manualFav = y?.favoriteBookId ? d.books.find((b) => b.id === y.favoriteBookId) ?? null : null;
  const thoughts = d.thoughts.filter((t) => t.date >= p.from && t.date <= p.to);
  const picks = [...thoughts].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.date.localeCompare(a.date)).slice(0, 5);
  return { year, ...st, favorite: manualFav ?? st.favorite, favoriteIsManual: !!manualFav, challenge: challengeProgress(d, year, today), picks };
}

/* ---------- Thoughts ---------- */

/** Ideea zilei: aceeași toată ziua, prefer favoritele; se schimbă de la o zi la alta. */
export function thoughtOfTheDay(thoughts: Thought[], date: LocalDate): Thought | null {
  if (!thoughts.length) return null;
  const pool = thoughts.some((t) => t.favorite) && Number(date.slice(8)) % 3 !== 0 ? thoughts.filter((t) => t.favorite) : thoughts;
  let h = 0;
  for (const c of date) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return [...pool].sort((a, b) => a.id.localeCompare(b.id))[h % pool.length];
}

export function rediscover(thoughts: Thought[], exceptId?: ID | null, rnd = Math.random): Thought | null {
  const pool = thoughts.length > 1 ? thoughts.filter((t) => t.id !== exceptId) : thoughts;
  return pool.length ? pool[Math.floor(rnd() * pool.length)] : null;
}

export function parseTags(text: string) {
  return [...new Set(text.split(/[,#\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12);
}

export function filterThoughts(d: ReadingData, f: { q?: string; type?: ThoughtType | null; bookId?: ID | null; tag?: string | null; favorites?: boolean }) {
  const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = fold(f.q?.trim() ?? '');
  return d.thoughts.filter((t) => {
    if (f.type && t.type !== f.type) return false;
    if (f.bookId && t.bookId !== f.bookId) return false;
    if (f.tag && !t.tags.includes(f.tag)) return false;
    if (f.favorites && !t.favorite) return false;
    if (q) {
      const book = t.bookId ? d.books.find((b) => b.id === t.bookId) : null;
      if (!fold([t.text, t.author, book?.title, ...t.tags].filter(Boolean).join(' ')).includes(q)) return false;
    }
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export interface ThoughtDraft { text: string; type: ThoughtType; bookId?: ID | null; author?: string | null; page?: number | null; date: LocalDate; tags: string[]; favorite?: boolean }

export async function saveThought(store: Store, d: ReadingData, draft: ThoughtDraft, id?: ID) {
  const text = draft.text.trim();
  if (!text) throw new Error('Scrie ideea sau citatul.');
  if (draft.page != null && (!Number.isInteger(draft.page) || draft.page < 1)) throw new Error('Pagina trebuie să fie un număr pozitiv.');
  const book = draft.bookId ? d.books.find((b) => b.id === draft.bookId) : null;
  const clean = { ...draft, text, author: draft.author?.trim() || book?.author || null, bookId: book ? book.id : null };
  if (id) {
    await store.commit({ actor: 'user', kind: 'reading.thought', description: 'Însemnare modificată', ops: [{ type: 'patch', collection: 'thoughts', id, changes: clean }] });
    return id;
  }
  const rec: Thought = { ...store.base('manual'), ...clean };
  await store.commit({ actor: 'user', kind: 'reading.thought', description: `Însemnare salvată${book ? ` · ${book.title}` : ''}`, ops: [{ type: 'put', collection: 'thoughts', record: rec }] });
  return rec.id;
}

export function toggleThoughtFavorite(store: Store, t: Thought) {
  return store.commit({ actor: 'user', kind: 'reading.thought', description: t.favorite ? 'Scoasă de la favorite' : 'Însemnare favorită', ops: [{ type: 'patch', collection: 'thoughts', id: t.id, changes: { favorite: !t.favorite } }] });
}

export function deleteThought(store: Store, t: Thought) {
  return store.commit({ actor: 'user', kind: 'reading.thought', description: 'Însemnare ștearsă', ops: [{ type: 'delete', collection: 'thoughts', id: t.id }] });
}

/* ---------- Cărți ---------- */

export type BookDraft = Omit<Book, keyof import('./types').BaseEntity>;

export function validateBook(b: BookDraft): string | null {
  if (!b.title.trim()) return 'Titlul e obligatoriu.';
  if (b.pages != null && (!Number.isInteger(b.pages) || b.pages < 1 || b.pages > 20000)) return 'Numărul de pagini trebuie să fie între 1 și 20000.';
  if (b.rating != null && (!Number.isInteger(b.rating * 2) || b.rating < 0.5 || b.rating > 5)) return 'Ratingul e de la ½ la 5 stele (din jumătate în jumătate).';
  if (b.startedOn && b.finishedOn && b.finishedOn < b.startedOn) return 'Data finalizării e înaintea datei de început.';
  if (b.startPage != null && b.pages && b.startPage > b.pages) return 'Pagina de start depășește numărul de pagini.';
  if (b.status === 'finished' && !b.finishedOn) return 'Alege data finalizării (pentru challenge-ul anului potrivit).';
  return null;
}

export async function saveBook(store: Store, draft: BookDraft, id?: ID) {
  const err = validateBook(draft);
  if (err) throw new Error(err);
  const clean: BookDraft = { ...draft, title: draft.title.trim(), author: draft.author?.trim() || null, genre: draft.genre?.trim() || null };
  if (id) {
    await store.commit({ actor: 'user', kind: 'reading.book', description: `Carte modificată: ${clean.title}`, ops: [{ type: 'patch', collection: 'books', id, changes: clean }] });
    return id;
  }
  const rec: Book = { ...store.base('manual'), ...clean };
  await store.commit({ actor: 'user', kind: 'reading.book', description: `Carte adăugată: ${clean.title}`, ops: [{ type: 'put', collection: 'books', record: rec }] });
  return rec.id;
}

/** Schimbă statusul și completează datele lipsă (începutul / finalul) cu ziua de azi. */
export function setStatus(store: Store, b: Book, status: BookStatus, today: LocalDate) {
  const changes: Partial<Book> = { status };
  if (status === 'reading' && !b.startedOn) changes.startedOn = today;
  if (status === 'finished') changes.finishedOn = b.finishedOn ?? today;
  if (status !== 'finished') changes.finishedOn = status === 'dnf' ? b.finishedOn ?? null : null;
  return store.commit({ actor: 'user', kind: 'reading.book', description: `${b.title}: ${STATUS_RO[status]}`, ops: [{ type: 'patch', collection: 'books', id: b.id, changes }] });
}

export function toggleFlag(store: Store, b: Book, flag: 'favorite' | 'toBuy') {
  return store.commit({ actor: 'user', kind: 'reading.book', description: `${b.title}: ${flag === 'favorite' ? (b.favorite ? 'nu mai e favorită' : 'favorită') : b.toBuy ? 'scoasă din To buy' : 'adăugată la To buy'}`, ops: [{ type: 'patch', collection: 'books', id: b.id, changes: { [flag]: !b[flag] } }] });
}

/** Ștergere: dispar și sesiunile (statisticile se recalculează); ideile rămân, fără legătura cu cartea. */
export async function deleteBook(store: Store, d: ReadingData, b: Book) {
  const ops: import('@/data/store').Op[] = [{ type: 'delete', collection: 'books', id: b.id }];
  for (const s of d.sessions.filter((x) => x.bookId === b.id)) ops.push({ type: 'delete', collection: 'readingSessions', id: s.id });
  for (const t of d.thoughts.filter((x) => x.bookId === b.id)) ops.push({ type: 'patch', collection: 'thoughts', id: t.id, changes: { bookId: null, author: t.author ?? b.author ?? null } });
  for (const c of d.collections.filter((x) => x.bookIds.includes(b.id))) ops.push({ type: 'patch', collection: 'bookCollections', id: c.id, changes: { bookIds: c.bookIds.filter((x) => x !== b.id) } });
  for (const y of d.years.filter((x) => x.plannedBookIds.includes(b.id) || x.favoriteBookId === b.id)) ops.push({ type: 'patch', collection: 'readingYears', id: y.id, changes: { plannedBookIds: y.plannedBookIds.filter((x) => x !== b.id), favoriteBookId: y.favoriteBookId === b.id ? null : y.favoriteBookId } });
  await store.commit({ actor: 'user', kind: 'reading.book', description: `Carte ștearsă: ${b.title}`, ops });
}

export type LibraryFilter = 'all' | BookStatus | 'favorites' | 'to_buy' | { collection: ID };
export type LibrarySort = 'title' | 'author' | 'rating' | 'date' | 'genre' | 'priority';

export function library(d: ReadingData, filter: LibraryFilter, opts: { q?: string; genre?: string | null; sort?: LibrarySort } = {}) {
  const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = fold(opts.q?.trim() ?? '');
  const coll = typeof filter === 'object' ? d.collections.find((c) => c.id === filter.collection) : null;
  const list = d.books.filter((b) => {
    if (filter === 'favorites' && !b.favorite) return false;
    if (filter === 'to_buy' && !b.toBuy) return false;
    if (typeof filter === 'string' && filter !== 'all' && filter !== 'favorites' && filter !== 'to_buy' && b.status !== filter) return false;
    if (coll && !coll.bookIds.includes(b.id)) return false;
    if (opts.genre && (b.genre ?? '').trim() !== opts.genre) return false;
    if (q && !fold(`${b.title} ${b.author ?? ''} ${b.genre ?? ''}`).includes(q)) return false;
    return true;
  });
  const date = (b: Book) => b.finishedOn ?? b.startedOn ?? b.createdAt.slice(0, 10);
  const sorters: Record<LibrarySort, (a: Book, b: Book) => number> = {
    title: (a, b) => a.title.localeCompare(b.title, 'ro'),
    author: (a, b) => (a.author ?? '').localeCompare(b.author ?? '', 'ro') || a.title.localeCompare(b.title, 'ro'),
    rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title, 'ro'),
    date: (a, b) => date(b).localeCompare(date(a)),
    genre: (a, b) => (a.genre ?? '').localeCompare(b.genre ?? '', 'ro') || a.title.localeCompare(b.title, 'ro'),
    priority: (a, b) => (a.priority ?? 2) - (b.priority ?? 2) || (a.plannedYear ?? 9999) - (b.plannedYear ?? 9999) || a.title.localeCompare(b.title, 'ro'),
  };
  return list.sort(sorters[opts.sort ?? 'date']);
}

export function upNext(d: ReadingData, limit = 3) {
  return library(d, 'want', { sort: 'priority' }).slice(0, limit);
}

export function genres(d: ReadingData) {
  return [...new Set(d.books.map((b) => b.genre?.trim()).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b, 'ro'));
}

export async function saveCollection(store: Store, name: string, bookIds: ID[], id?: ID) {
  const n = name.trim();
  if (!n) throw new Error('Dă un nume colecției.');
  if (id) return store.commit({ actor: 'user', kind: 'reading.collection', description: `Colecție: ${n}`, ops: [{ type: 'patch', collection: 'bookCollections', id, changes: { name: n, bookIds } }] });
  const rec: BookCollection = { ...store.base('manual'), name: n, bookIds };
  return store.commit({ actor: 'user', kind: 'reading.collection', description: `Colecție nouă: ${n}`, ops: [{ type: 'put', collection: 'bookCollections', record: rec }] });
}

export function deleteCollection(store: Store, c: BookCollection) {
  return store.commit({ actor: 'user', kind: 'reading.collection', description: `Colecție ștearsă: ${c.name}`, ops: [{ type: 'delete', collection: 'bookCollections', id: c.id }] });
}

/* ---------- Sesiuni ---------- */

export interface SessionInput { mode: 'page' | 'pages'; value: number; minutes?: number | null; date: LocalDate }

export function sessionFromInput(b: Book, sessions: ReadingSession[], i: SessionInput) {
  if (!Number.isInteger(i.value) || i.value < 1) throw new Error(i.mode === 'page' ? 'Scrie pagina la care ai ajuns.' : 'Scrie câte pagini ai citit.');
  if (i.minutes != null && (!Number.isInteger(i.minutes) || i.minutes < 1 || i.minutes > 24 * 60)) throw new Error('Timpul trebuie să fie între 1 și 1440 de minute.');
  const from = currentPage(b, sessions);
  let to = i.mode === 'page' ? i.value : from + i.value;
  if (i.mode === 'page' && to <= from) throw new Error(`Ești deja la pagina ${from}. Pentru o corectură, editează sesiunea din istoric.`);
  if (b.pages && to > b.pages) to = b.pages;
  if (to <= from) throw new Error('Cartea e deja la final.');
  return { fromPage: from, toPage: to };
}

/** Înregistrează o sesiune; prima sesiune pornește lectura. Întoarce dacă s-a ajuns la final. */
export async function logSession(store: Store, d: ReadingData, b: Book, i: SessionInput) {
  const { fromPage, toPage } = sessionFromInput(b, d.sessions, i);
  const rec: ReadingSession = { ...store.base('manual'), bookId: b.id, date: i.date, fromPage, toPage, minutes: i.minutes ?? null };
  const ops: import('@/data/store').Op[] = [{ type: 'put', collection: 'readingSessions', record: rec }];
  if (b.status === 'want' || b.status === 'on_hold' || !b.startedOn) {
    ops.push({ type: 'patch', collection: 'books', id: b.id, changes: { status: b.status === 'finished' ? 'finished' : 'reading', startedOn: b.startedOn && b.startedOn <= i.date ? b.startedOn : i.date } });
  }
  await store.commit({ actor: 'user', kind: 'reading.session', description: `${b.title}: ${toPage - fromPage} pagini`, ops });
  await addHabitFromReading(store, d.settings, i.date, toPage - fromPage, i.minutes ?? null);
  return { session: rec, reachedEnd: !!b.pages && toPage >= b.pages };
}

export async function updateSession(store: Store, s: ReadingSession, changes: { fromPage: number; toPage: number; minutes?: number | null; date: LocalDate }) {
  if (!Number.isInteger(changes.fromPage) || !Number.isInteger(changes.toPage) || changes.fromPage < 0 || changes.toPage <= changes.fromPage) throw new Error('Pagina de final trebuie să fie după pagina de început.');
  if (changes.minutes != null && (!Number.isInteger(changes.minutes) || changes.minutes < 1)) throw new Error('Timpul trebuie să fie un număr pozitiv de minute.');
  await store.commit({ actor: 'user', kind: 'reading.session', description: 'Sesiune de lectură corectată', ops: [{ type: 'patch', collection: 'readingSessions', id: s.id, changes: { ...changes, minutes: changes.minutes ?? null } }] });
}

export function deleteSession(store: Store, s: ReadingSession) {
  return store.commit({ actor: 'user', kind: 'reading.session', description: 'Sesiune de lectură ștearsă', ops: [{ type: 'delete', collection: 'readingSessions', id: s.id }] });
}

/* ---------- Setări, memento-uri, rezumat ---------- */

export async function saveSettings(store: Store, d: ReadingData, changes: Partial<Pick<ReadingSettings, 'reminder' | 'showOnToday' | 'habitId' | 'dailyGoal'>>) {
  if (d.settings) return store.commit({ actor: 'user', kind: 'reading.settings', description: 'Setări Reading Room', ops: [{ type: 'patch', collection: 'readingSettings', id: d.settings.id, changes }] });
  const rec: ReadingSettings = { ...store.base('manual'), reminder: { time: null, weekdays: [] }, showOnToday: true, habitId: null, ...changes };
  return store.commit({ actor: 'user', kind: 'reading.settings', description: 'Setări Reading Room', ops: [{ type: 'put', collection: 'readingSettings', record: rec }] });
}

/** Memento blând, doar în zilele alese și doar dacă nu ai citit deja în ziua aceea. */
export function readingReminderItems(d: ReadingData, dates: LocalDate[]) {
  const r = d.settings?.reminder;
  const out: { key: string; date: LocalDate; time: LocalTime; title: string; body: string; url: string }[] = [];
  if (!r?.time) return out;
  const reading = d.books.find((b) => b.status === 'reading');
  for (const date of dates) {
    if (r.weekdays.length && !r.weekdays.includes(weekday(date))) continue;
    if (d.sessions.some((s) => s.date === date)) continue;
    out.push({ key: `reading:${date}:${r.time}`, date, time: r.time, title: 'Reading Room', body: reading ? `Câteva pagini din „${reading.title}”, dacă ai chef.` : 'Un moment pentru o carte, dacă ai chef.', url: '/reading' });
  }
  return out;
}

export function readingSummaryLine(d: ReadingData, date: LocalDate) {
  const now = d.books.filter((b) => b.status === 'reading');
  if (!now.length) return '';
  const today = dayDetail(d, date);
  return `LECTURĂ (doar dacă e relevant): citește ${now.map((b) => `„${b.title}”`).join(', ')}${today.pages ? `; azi ${today.pages} pagini` : ''}.`;
}

export const yearPeriod = (y: number): Period => ({ from: `${y}-01-01`, to: `${y}-12-31` });
export function monthPeriod(ym: string): Period {
  const [y, m] = ym.split('-').map(Number);
  return { from: `${ym}-01`, to: addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1) };
}

/* ---------- Import din JSON ---------- */

/** Cheie de comparare: fără diacritice (ş/ș, ţ/ț), fără spații multiple și semne. */
export function bookKey(title: string, author?: string | null) {
  const f = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return `${f(title)}|${f(author ?? '')}`;
}

const STATUS_MAP: Record<string, BookStatus> = {
  read: 'finished', finished: 'finished', done: 'finished', completed: 'finished', citita: 'finished', terminata: 'finished',
  reading: 'reading', 'currently-reading': 'reading', currently_reading: 'reading', 'in progress': 'reading', current: 'reading',
  'to-read': 'want', to_read: 'want', tbr: 'want', want: 'want', 'want to read': 'want', 'want-to-read': 'want', planned: 'want',
  'on hold': 'on_hold', on_hold: 'on_hold', paused: 'on_hold', dnf: 'dnf', 'did not finish': 'dnf', abandoned: 'dnf',
};

const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x);
const pick = (o: Record<string, unknown>, ...keys: string[]) => { for (const k of keys) if (o[k] != null && o[k] !== '') return o[k]; return null; };

export interface ImportPreview {
  add: BookDraft[];
  duplicates: { title: string; author: string | null }[];
  invalid: number;
  counts: Record<BookStatus, number>;
}

/** Transformă un fișier JSON (listă de cărți) în cărți Ora; fără sesiuni inventate. */
export function previewImport(d: ReadingData, json: unknown, today: LocalDate): ImportPreview {
  const list = Array.isArray(json) ? json : json && typeof json === 'object' && Array.isArray((json as { books?: unknown }).books) ? (json as { books: unknown[] }).books : null;
  if (!list) throw new Error('Fișierul nu conține o listă de cărți.');
  const seen = new Set<string>();
  const isbns = new Set(d.books.map((b) => b.isbn).filter(Boolean) as string[]);
  for (const b of d.books) seen.add(bookKey(b.title, b.author));
  const out: ImportPreview = { add: [], duplicates: [], invalid: 0, counts: { reading: 0, want: 0, finished: 0, on_hold: 0, dnf: 0 } };
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') { out.invalid++; continue; }
    const o = raw as Record<string, unknown>;
    const title = String(pick(o, 'title', 'Title', 'titlu') ?? '').replace(/\s+/g, ' ').trim();
    if (!title) { out.invalid++; continue; }
    const author = String(pick(o, 'author', 'Author', 'autor') ?? '').replace(/\s+/g, ' ').trim() || null;
    const isbn = String(pick(o, 'isbn', 'ISBN', 'isbn13', 'ISBN13') ?? '').replace(/[^0-9Xx]/g, '') || null;
    const key = bookKey(title, author);
    if (seen.has(key) || (isbn && isbns.has(isbn))) { out.duplicates.push({ title, author }); continue; }
    seen.add(key);
    if (isbn) isbns.add(isbn);
    const st = String(pick(o, 'status', 'shelf', 'Exclusive Shelf') ?? '').trim().toLowerCase();
    let status: BookStatus = STATUS_MAP[st] ?? 'want';
    const pagesN = Number(pick(o, 'pages', 'pageCount', 'Number of Pages', 'numberOfPages'));
    const pages = Number.isFinite(pagesN) && pagesN >= 1 ? Math.round(pagesN) : null;
    const ratingN = Number(pick(o, 'rating', 'My Rating', 'stars'));
    const rating = Number.isFinite(ratingN) && ratingN > 0 ? Math.min(5, Math.max(0.5, Math.round(ratingN * 2) / 2)) : null;
    let startedOn = isDate(pick(o, 'dateStarted', 'startedOn', 'started', 'Date Started')) ? String(pick(o, 'dateStarted', 'startedOn', 'started', 'Date Started')).slice(0, 10) : null;
    let finishedOn = isDate(pick(o, 'dateFinished', 'finishedOn', 'finished', 'Date Read')) ? String(pick(o, 'dateFinished', 'finishedOn', 'finished', 'Date Read')).slice(0, 10) : null;
    if (status === 'finished' && !finishedOn) finishedOn = startedOn ?? today;
    if (startedOn && finishedOn && finishedOn < startedOn) startedOn = null;
    if (status !== 'finished' && status !== 'dnf') finishedOn = null;
    const cp = Number(pick(o, 'currentPage', 'progress', 'page'));
    const startPage = status !== 'finished' && Number.isFinite(cp) && cp > 0 ? Math.min(Math.round(cp), pages ?? Math.round(cp)) : null;
    if (status === 'reading' && !startedOn) startedOn = today;
    out.add.push({ title, author, pages, status, rating, startedOn, finishedOn, startPage, isbn, favorite: false, toBuy: false });
    out.counts[status]++;
  }
  return out;
}

export async function importBooks(store: Store, drafts: BookDraft[]) {
  const ops: import('@/data/store').Op[] = drafts.filter((x) => !validateBook(x)).map((x) => ({ type: 'put' as const, collection: 'books' as const, record: { ...store.base('import'), ...x } as Book }));
  if (!ops.length) return 0;
  await store.commit({ actor: 'user', kind: 'reading.import', description: `Import: ${ops.length} ${ops.length === 1 ? 'carte' : 'cărți'}`, ops });
  return ops.length;
}
