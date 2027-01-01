import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { ensureDefaults } from '@/data/defaults';
import { Store } from '@/data/store';
import { createHabit, logFor } from './habits';
import {
  bookProgress, challengeProgress, dayDetail, deleteBook, deleteSession, filterThoughts, importBooks, library, previewImport, logSession, monthPeriod, parseTags,
  readingData, readingReminderItems, rediscover, saveBook, saveCollection, saveSettings, saveThought, saveYear, setStatus, stats,
  thoughtOfTheDay, toggleFlag, updateSession, upNext, yearInBooks, yearPeriod, type BookDraft,
} from './reading';
import { packShelf, spineLook } from './readingShelf';

let store: Store;
const d = () => readingData((k) => store.all(k));
const book = (id: string) => store.get('books', id)!;
const draft = (x: Partial<BookDraft>): BookDraft => ({ title: 'Carte', status: 'want', ...x });

beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureDefaults(store);
});

describe('cărți', () => {
  it('doar titlul e obligatoriu; validări de bun-simț', async () => {
    await expect(saveBook(store, draft({ title: '  ' }))).rejects.toThrow(/Titlul/);
    await expect(saveBook(store, draft({ rating: 6 }))).rejects.toThrow(/5 stele/);
    await expect(saveBook(store, draft({ startedOn: '2026-05-02', finishedOn: '2026-05-01', status: 'finished' }))).rejects.toThrow(/înaintea/);
    await expect(saveBook(store, draft({ status: 'finished' }))).rejects.toThrow(/data finalizării/);
    const id = await saveBook(store, draft({ title: ' Stoner ', author: 'John Williams' }));
    expect(book(id)).toMatchObject({ title: 'Stoner', status: 'want' });
  });

  it('Favorites și To buy sunt marcaje, nu statusuri', async () => {
    const id = await saveBook(store, draft({ title: 'A', status: 'reading', startedOn: '2026-11-01' }));
    await toggleFlag(store, book(id), 'favorite');
    await toggleFlag(store, book(id), 'toBuy');
    expect(library(d(), 'reading').map((b) => b.title)).toEqual(['A']);
    expect(library(d(), 'favorites').map((b) => b.title)).toEqual(['A']);
    expect(library(d(), 'to_buy').map((b) => b.title)).toEqual(['A']);
  });

  it('căutare, filtrare pe gen, sortare și colecții', async () => {
    await saveBook(store, draft({ title: 'Înțelepciunea', author: 'Zeno', genre: 'Eseu', rating: 3, status: 'finished', finishedOn: '2026-03-01' }));
    await saveBook(store, draft({ title: 'Babel', author: 'Kuang', genre: 'Fantasy', rating: 5, status: 'finished', finishedOn: '2026-06-01' }));
    const c = await saveBook(store, draft({ title: 'Circe', author: 'Miller', genre: 'Fantasy', priority: 1 }));
    expect(library(d(), 'all', { q: 'intelepciunea' }).map((b) => b.title)).toEqual(['Înțelepciunea']);
    expect(library(d(), 'all', { genre: 'Fantasy', sort: 'title' }).map((b) => b.title)).toEqual(['Babel', 'Circe']);
    expect(library(d(), 'all', { sort: 'rating' })[0].title).toBe('Babel');
    expect(library(d(), 'all', { sort: 'author' }).map((b) => b.author)).toEqual(['Kuang', 'Miller', 'Zeno']);
    await saveCollection(store, 'Mituri', [c]);
    const coll = store.all('bookCollections')[0];
    expect(library(d(), { collection: coll.id }).map((b) => b.title)).toEqual(['Circe']);
    expect(upNext(d()).map((b) => b.title)).toEqual(['Circe']);
  });
});

describe('sesiuni și progres', () => {
  it('pagina atinsă sau pagini citite; progres calculat; pornirea automată a lecturii', async () => {
    const id = await saveBook(store, draft({ title: 'Lungă', pages: 400 }));
    await logSession(store, d(), book(id), { mode: 'page', value: 50, date: '2026-12-01', minutes: 30 });
    expect(book(id)).toMatchObject({ status: 'reading', startedOn: '2026-12-01' });
    await logSession(store, d(), book(id), { mode: 'pages', value: 30, date: '2026-12-02' });
    expect(bookProgress(book(id), d().sessions)).toMatchObject({ page: 80, total: 400, percent: 20, remaining: 320 });
    await expect(logSession(store, d(), book(id), { mode: 'page', value: 60, date: '2026-12-02' })).rejects.toThrow(/deja la pagina 80/);
    const end = await logSession(store, d(), book(id), { mode: 'pages', value: 999, date: '2026-12-03' });
    expect(end.reachedEnd).toBe(true);
    expect(bookProgress(book(id), d().sessions).page).toBe(400);
  });

  it('corectarea și ștergerea unei sesiuni recalculează statisticile', async () => {
    const id = await saveBook(store, draft({ title: 'X', pages: 200, status: 'reading', startedOn: '2026-12-01' }));
    await logSession(store, d(), book(id), { mode: 'page', value: 40, date: '2026-12-01' });
    await logSession(store, d(), book(id), { mode: 'page', value: 90, date: '2026-12-02', minutes: 45 });
    const p = { from: '2026-12-01', to: '2026-12-31' };
    expect(stats(d(), p)).toMatchObject({ pages: 90, minutes: 45, activeDays: 2 });
    const s2 = d().sessions.find((s) => s.toPage === 90)!;
    await updateSession(store, s2, { fromPage: 40, toPage: 70, minutes: 20, date: '2026-12-02' });
    expect(stats(d(), p)).toMatchObject({ pages: 70, minutes: 20 });
    await expect(updateSession(store, s2, { fromPage: 70, toPage: 70, date: '2026-12-02' })).rejects.toThrow(/după/);
    await deleteSession(store, d().sessions.find((s) => s.toPage === 70)!);
    expect(stats(d(), p)).toMatchObject({ pages: 40, activeDays: 1 });
    expect(bookProgress(book(id), d().sessions).page).toBe(40);
  });

  it('o carte începută înainte de Ora: pagina de start nu inventează pagini citite', async () => {
    const id = await saveBook(store, draft({ title: 'Mijloc', pages: 300, status: 'reading', startedOn: '2026-10-01', startPage: 120 }));
    expect(bookProgress(book(id), d().sessions).page).toBe(120);
    expect(stats(d(), { from: '2026-01-01', to: '2026-12-31' }).pages).toBe(0);
    await logSession(store, d(), book(id), { mode: 'page', value: 150, date: '2026-12-02' });
    expect(stats(d(), { from: '2026-01-01', to: '2026-12-31' }).pages).toBe(30);
  });

  it('paginile se numără în luna în care au fost citite; cartea în anul în care a fost terminată', async () => {
    const id = await saveBook(store, draft({ title: 'Peste an', pages: 300, status: 'reading', startedOn: '2025-12-20' }));
    await logSession(store, d(), book(id), { mode: 'page', value: 100, date: '2025-12-28' });
    await logSession(store, d(), book(id), { mode: 'page', value: 300, date: '2026-01-04' });
    await setStatus(store, book(id), 'finished', '2026-01-04');
    expect(stats(d(), yearPeriod(2025))).toMatchObject({ pages: 100, finishedCount: 0 });
    expect(stats(d(), yearPeriod(2026))).toMatchObject({ pages: 200, finishedCount: 1 });
    expect(stats(d(), monthPeriod('2026-01')).pages).toBe(200);
    expect(monthPeriod('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('ștergerea unei cărți: sesiunile dispar din statistici, ideile rămân', async () => {
    const id = await saveBook(store, draft({ title: 'De șters', author: 'Autor', pages: 100, status: 'reading', startedOn: '2026-12-01' }));
    await logSession(store, d(), book(id), { mode: 'page', value: 20, date: '2026-12-01' });
    await saveThought(store, d(), { text: 'Rămâne', type: 'idea', bookId: id, date: '2026-12-01', tags: [] });
    await deleteBook(store, d(), book(id));
    expect(stats(d(), { from: '2026-12-01', to: '2026-12-31' }).pages).toBe(0);
    expect(store.all('thoughts')[0]).toMatchObject({ text: 'Rămâne', bookId: null, author: 'Autor' });
  });

  it('obiceiul legat se bifează o singură dată pe zi', async () => {
    const h = await createHabit(store, { title: 'Citit', type: 'check', color: 'sea', icon: 'book', frequency: { kind: 'daily' } }, '2026-12-01');
    await saveSettings(store, d(), { habitId: h.id });
    const id = await saveBook(store, draft({ title: 'Y', pages: 100 }));
    await logSession(store, d(), book(id), { mode: 'pages', value: 10, date: '2026-12-02' });
    await logSession(store, d(), book(id), { mode: 'pages', value: 10, date: '2026-12-02' });
    expect(logFor(store.all('habitLogs'), h.id, '2026-12-02')?.value).toBe(1);
  });
});

describe('Thoughts', () => {
  it('doar textul e obligatoriu; autorul se preia din carte; căutare și filtre', async () => {
    await expect(saveThought(store, d(), { text: ' ', type: 'idea', date: '2026-12-01', tags: [] })).rejects.toThrow(/Scrie/);
    const id = await saveBook(store, draft({ title: 'Meditații', author: 'Marcus Aurelius' }));
    await saveThought(store, d(), { text: 'Ce stă în calea acțiunii devine acțiunea.', type: 'quote', bookId: id, page: 42, date: '2026-12-01', tags: parseTags('stoicism, #calm') });
    await saveThought(store, d(), { text: 'Gând liber despre răbdare', type: 'reflection', date: '2026-12-02', tags: ['calm'], favorite: true });
    expect(store.all('thoughts').find((t) => t.bookId)?.author).toBe('Marcus Aurelius');
    expect(filterThoughts(d(), { q: 'actiunii' })).toHaveLength(1);
    expect(filterThoughts(d(), { q: 'meditatii' })).toHaveLength(1);
    expect(filterThoughts(d(), { tag: 'calm' })).toHaveLength(2);
    expect(filterThoughts(d(), { type: 'quote' })).toHaveLength(1);
    expect(filterThoughts(d(), { favorites: true }).map((t) => t.type)).toEqual(['reflection']);
    expect(filterThoughts(d(), { bookId: id })).toHaveLength(1);
    const a = thoughtOfTheDay(d().thoughts, '2026-12-02');
    expect(thoughtOfTheDay(d().thoughts, '2026-12-02')).toBe(a);
    expect(rediscover(d().thoughts, a!.id, () => 0)!.id).not.toBe(a!.id);
  });
});

describe('Journey și challenge', () => {
  it('challenge: progres, rămase, media lunară; se poate depăși', async () => {
    await saveYear(store, d(), 2026, { booksGoal: 12, pagesGoal: 3000 });
    await expect(saveYear(store, d(), 2026, { booksGoal: 0 })).rejects.toThrow(/între 1/);
    for (let i = 1; i <= 4; i++) await saveBook(store, draft({ title: `B${i}`, status: 'finished', finishedOn: `2026-0${i}-10`, pages: 100 * i }));
    let c = challengeProgress(d(), 2026, '2026-12-03');
    expect(c).toMatchObject({ books: 4, goal: 12, percent: 33, remaining: 8, perMonth: 8 });
    expect(challengeProgress(d(), 2026, '2026-07-01').perMonth).toBe(1.3);
    expect(store.all('readingYears')).toHaveLength(1);
    for (let i = 5; i <= 14; i++) await saveBook(store, draft({ title: `C${i}`, status: 'finished', finishedOn: '2026-11-11' }));
    c = challengeProgress(d(), 2026, '2026-12-03');
    expect(c).toMatchObject({ books: 14, remaining: 0, percent: 117, fraction: 1 });
  });

  it('statistici fără sesiuni inventate pentru cărți retroactive; calendarul unei zile', async () => {
    await saveBook(store, draft({ title: 'Retro', genre: 'Roman', pages: 500, rating: 4, status: 'finished', finishedOn: '2026-02-01' }));
    const id = await saveBook(store, draft({ title: 'Acum', genre: 'Roman', pages: 200, status: 'reading', startedOn: '2026-12-01' }));
    await logSession(store, d(), book(id), { mode: 'page', value: 25, date: '2026-12-02', minutes: 20 });
    await saveThought(store, d(), { text: 'O idee', type: 'idea', date: '2026-12-02', tags: [] });
    const s = stats(d(), yearPeriod(2026));
    expect(s).toMatchObject({ finishedCount: 1, pages: 525, minutes: 20, activeDays: 1, thoughts: 1, avgRating: 4, finishedWithoutSessions: 1 });
    expect(s.genres).toEqual([{ genre: 'Roman', count: 1 }]);
    expect(s.longest?.title).toBe('Retro');
    // media: doar paginile din sesiuni (25), nu și cele 500 ale cărții adăugate retroactiv
    expect(s).toMatchObject({ loggedPages: 25, avgPagesPerDay: 25 });
    expect(stats(d(), monthPeriod('2026-02'))).toMatchObject({ pages: 500, loggedPages: 0, avgPagesPerDay: null });
    const day = dayDetail(d(), '2026-12-02');
    expect(day).toMatchObject({ pages: 25, minutes: 20 });
    expect(day.books[0].book?.title).toBe('Acum');
    expect(day.thoughts).toHaveLength(1);
  });

  it('retrospectiva: cartea favorită aleasă manual are prioritate', async () => {
    const a = await saveBook(store, draft({ title: 'Nota 5', rating: 5, status: 'finished', finishedOn: '2026-05-01' }));
    const b = await saveBook(store, draft({ title: 'Preferata mea', rating: 3, status: 'finished', finishedOn: '2026-06-01' }));
    expect(yearInBooks(d(), 2026, '2026-12-31').favorite?.id).toBe(a);
    await saveYear(store, d(), 2026, { favoriteBookId: b });
    const y = yearInBooks(d(), 2026, '2026-12-31');
    expect(y.favorite?.id).toBe(b);
    expect(y.favoriteIsManual).toBe(true);
    expect(y.finished.map((x) => x.title)).toEqual(['Nota 5', 'Preferata mea']);
  });

  it('memento-uri complet opționale; nu apar în zilele în care ai citit', async () => {
    expect(readingReminderItems(d(), ['2026-12-02'])).toEqual([]);
    await saveSettings(store, d(), { reminder: { time: '21:00', weekdays: [] } });
    expect(readingReminderItems(d(), ['2026-12-02'])).toHaveLength(1);
    const id = await saveBook(store, draft({ title: 'Z', pages: 50 }));
    await logSession(store, d(), book(id), { mode: 'pages', value: 5, date: '2026-12-02' });
    expect(readingReminderItems(d(), ['2026-12-02', '2026-12-03']).map((x) => x.date)).toEqual(['2026-12-03']);
    expect(readingReminderItems(d(), ['2026-12-03'])[0].body).not.toMatch(/trebuie|ratat/);
  });
});

describe('import JSON', () => {
  const sample = [
    { title: 'Arta de a dărui timp', author: 'Veronique Aïache', pages: 137, currentPage: 137, status: 'read', rating: 3.5, dateStarted: '2026-10-27', dateFinished: '2026-10-31', isbn: '9786068977928' },
    { title: 'Glasul pădurii', author: 'Liz    Moore', pages: 576, currentPage: 576, status: 'read', rating: 4.0, dateStarted: '2026-03-16', dateFinished: '2026-03-16', isbn: null },
    { title: 'Invitaţie la vals', author: 'Mihail Drumeş', pages: 284, currentPage: 284, status: 'read', rating: 5.0, dateStarted: '2026-05-26', dateFinished: '2026-06-07', isbn: null },
    { title: 'Marfil', author: 'Mercedes Ron', pages: 416, currentPage: 0, status: 'reading', rating: null, dateStarted: '2026-11-01', dateFinished: null, isbn: '9786303058078' },
    { title: 'Marfil', author: 'Mercedes  Ron', status: 'reading' },
    { author: 'Fără titlu' },
  ];

  it('mapează statusurile, păstrează jumătățile de stea, evită duplicatele, nu inventează sesiuni', async () => {
    await saveBook(store, draft({ title: 'Invitație la vals', author: 'Mihail Drumeș', status: 'want' }));
    const p = previewImport(d(), sample, '2026-12-03');
    expect(p.counts).toMatchObject({ finished: 2, reading: 1, want: 0 });
    expect(p.duplicates.map((x) => x.title)).toEqual(['Invitaţie la vals', 'Marfil']);
    expect(p.invalid).toBe(1);
    expect(await importBooks(store, p.add)).toBe(3);
    const arta = store.all('books').find((b) => b.title === 'Arta de a dărui timp')!;
    expect(arta).toMatchObject({ rating: 3.5, status: 'finished', startedOn: '2026-10-27', finishedOn: '2026-10-31', pages: 137, isbn: '9786068977928', source: 'import' });
    expect(store.all('books').find((b) => b.title === 'Glasul pădurii')!.author).toBe('Liz Moore');
    const marfil = store.all('books').find((b) => b.title === 'Marfil')!;
    expect(marfil).toMatchObject({ status: 'reading', startedOn: '2026-11-01', finishedOn: null, startPage: null });
    expect(store.all('readingSessions')).toHaveLength(0);
    const st = stats(d(), yearPeriod(2026));
    expect(st).toMatchObject({ finishedCount: 2, pages: 713, activeDays: 0, minutes: 0, avgRating: 3.8 });
    expect(challengeProgress(d(), 2026, '2026-12-03').books).toBe(2);
    // al doilea import al aceluiași fișier nu adaugă nimic
    expect(previewImport(d(), sample, '2026-12-03').add).toHaveLength(0);
    await expect(saveBook(store, draft({ title: 'X', rating: 4.3 }))).rejects.toThrow(/jumătate/);
    expect(() => previewImport(d(), { foo: 1 }, '2026-12-03')).toThrow(/listă/);
  });
});

describe('calcule și raft', () => {
  it('media pe zi: zile distincte cu sesiuni; totalul nu numără de două ori', async () => {
    await saveBook(store, draft({ title: 'Importată', pages: 600, status: 'finished', finishedOn: '2026-03-02' }));
    const id = await saveBook(store, draft({ title: 'Cu sesiuni', pages: 100, status: 'reading', startedOn: '2026-03-01' }));
    await logSession(store, d(), book(id), { mode: 'page', value: 20, date: '2026-03-01' });
    await logSession(store, d(), book(id), { mode: 'page', value: 40, date: '2026-03-01' });
    await logSession(store, d(), book(id), { mode: 'page', value: 100, date: '2026-03-05' });
    await setStatus(store, book(id), 'finished', '2026-03-05');
    expect(stats(d(), yearPeriod(2026))).toMatchObject({ pages: 700, loggedPages: 100, activeDays: 2, avgPagesPerDay: 50, favorite: null });
  });

  it('cotorul rămâne la fel după editare; rândurile păstrează toate cărțile, în ordine', async () => {
    const id = await saveBook(store, draft({ title: 'A', pages: 300 }));
    const look = spineLook(book(id));
    await saveBook(store, { ...draft({ title: 'Alt titlu', pages: 300, rating: 4 }) }, id);
    expect(spineLook(book(id))).toEqual(look);
    const items = Array.from({ length: 57 }, (_, i) => ({ id: `b${i}`, ...spineLook({ id: `b${i}`, pages: i % 3 ? 100 + i * 20 : null }) }));
    const rows = packShelf(items, 290, 3);
    expect(rows.flat()).toEqual(items);
    for (const r of rows) expect(r.reduce((n, x) => n + x.width + 3, -3)).toBeLessThanOrEqual(290);
    expect(new Set(items.map((x) => x.tone)).size).toBe(8);
    expect(packShelf([], 290, 3)).toEqual([]);
  });
});
