/**
 * Reading Room. — Not just what I read, but what stays with me.
 * Reading · Library · Thoughts · Journey
 */
import { router, useLocalSearchParams } from 'expo-router';
import { Bookmark, Plus, Shuffle } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import {
  importBooks, previewImport, type ImportPreview,
  bookProgress, deleteCollection, deleteThought, filterThoughts, genres, library, rediscover, saveCollection, stats, STATUS_LABEL,
  thoughtOfTheDay, THOUGHT_LABEL, toggleThoughtFavorite, upNext, yearPeriod, type LibraryFilter, type LibrarySort,
} from '@/domain/reading';
import { toLocalDate } from '@/domain/time';
import type { Book, BookCollection, Thought, ThoughtType } from '@/domain/types';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { HabitForm } from '@/ui/habitsUi';
import { longDate } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, Field, Input, kitStyles, ProgressBar, Tabs } from '@/ui/kit';
import { BookArt, paper, SpineMini } from '@/ui/readingArt';
import { JourneyTab } from '@/ui/readingJourney';
import { BookForm, BookTitle, fmtInt, LogProgressSheet, READ_ACCENT, Stars, ThoughtItem, ThoughtSheet, useReadingData } from '@/ui/readingUi';
import { useTaskSheet } from '@/ui/TaskSheet';
import { pickFile } from '@/ui/attachments';
import { colors, fonts, hairline, lining, radius, space } from '@/ui/theme';

type TabId = 'reading' | 'library' | 'thoughts' | 'journey';

export default function ReadingRoom() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<TabId>((['library', 'thoughts', 'journey'].includes(params.tab ?? '') ? params.tab : 'reading') as TabId);
  return (
    <Screen>
      <BackButton fallback="/life" />
      <EditorialHeader title="Reading Room." compact />
      <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 18, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>Not just what I read, but what stays with me.</T>
      <Tabs value={tab} onChange={(v) => setTab(v as TabId)} options={[{ value: 'reading', label: 'Reading' }, { value: 'library', label: 'Library' }, { value: 'thoughts', label: 'Thoughts' }, { value: 'journey', label: 'Journey' }]} />
      {tab === 'reading' ? <ReadingTab onTab={setTab} /> : tab === 'library' ? <LibraryTab /> : tab === 'thoughts' ? <ThoughtsTab /> : <JourneyTab />}
    </Screen>
  );
}

/* ---------- Reading ---------- */

function ReadingTab({ onTab }: { onTab: (t: TabId) => void }) {
  const profile = useProfile();
  const d = useReadingData();
  const today = toLocalDate(new Date(), profile.timezone);
  const year = Number(today.slice(0, 4));
  const st = stats(d, yearPeriod(year));
  const reading = d.books.filter((b) => b.status === 'reading').sort((a, b) => (b.startedOn ?? '').localeCompare(a.startedOn ?? ''));
  const next = upNext(d, 3);
  const [keep, setKeep] = useState<string | null>(null);
  // cartonașul păstrează citate; fără niciun citat, rămân celelalte însemnări
  const quotes = d.thoughts.filter((t) => t.type === 'quote');
  const pool = quotes.length ? quotes : d.thoughts;
  const shown = d.thoughts.find((t) => t.id === keep) ?? thoughtOfTheDay(pool, today);
  const [log, setLog] = useState<Book | null>(null);
  const [thought, setThought] = useState<Book | null | 'free'>(null);
  const [add, setAdd] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <View>
      <T v="meta" style={{ marginBottom: space.lg }}>{year} · {st.finishedCount} {st.finishedCount === 1 ? 'carte terminată' : 'cărți terminate'} · {fmtInt(st.pages)} pagini · {st.thoughts} {st.thoughts === 1 ? 'idee' : 'idei'}</T>

      <T style={s.section}>Currently reading</T>
      {reading.length ? reading.map((b) => {
        const p = bookProgress(b, d.sessions);
        return (
          <View key={b.id} style={s.reading}>
            <Pressable onPress={() => router.push({ pathname: '/reading/book/[id]', params: { id: b.id } })} accessibilityRole="button">
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 1, justifyContent: 'center' }}>
                  <BookTitle b={b} size={b.title.length > 45 ? 19 : 23} italic />
                  {b.startedOn ? <T v="label" style={{ fontSize: 12 }}>din {longDate(b.startedOn)}</T> : null}
                </View>
                <BookArt b={b} size={68} />
              </View>
              <View style={{ marginTop: space.md }}><ProgressBar value={p.fraction} color={colors.sage} height={4} label={`Progres ${b.title}`} /></View>
              {p.total ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, marginTop: 6 }}>
                  <T v="label" style={{ color: colors.ink, flexShrink: 1 }}>p. {p.page} / {p.total}<T v="label"> · {p.remaining} rămase</T></T>
                  <T v="label" style={{ color: colors.ink, fontFamily: fonts.sansMedium }}>{p.percent}%</T>
                </View>
              ) : <T v="label" style={{ marginTop: space.sm }}>p. {p.page} · adaugă numărul de pagini pentru procent</T>}
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space.lg, marginTop: 6 }}>
              <Pressable onPress={() => setLog(b)} accessibilityRole="button" style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center' }, pressed && { opacity: 0.75 }]}><View style={s.pill}><T v="label" style={{ color: colors.onPrimary, fontFamily: fonts.sansSemi }}>Log progress</T></View></Pressable>
              <Pressable onPress={() => setThought(b)} accessibilityRole="button" style={[s.link, { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }]}><Bookmark size={16} color={colors.ink} strokeWidth={1.5} /><T v="label" style={s.linkText}>Save a thought</T></Pressable>
            </View>
          </View>
        );
      }) : (
        <View style={s.reading}>
          <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 22, color: colors.ink }}>Nicio carte deschisă acum.</T>
          <T v="label" style={{ marginTop: 4 }}>Alege una din Up next sau adaug-o în Library.</T>
          <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Încep o carte" variant="ghost" onPress={() => setAdd(true)} /></View>
        </View>
      )}

      <T style={[s.section, { marginTop: space.xl }]}>Up next</T>
      {next.length ? next.map((b) => (
        <Pressable key={b.id} onPress={() => router.push({ pathname: '/reading/book/[id]', params: { id: b.id } })} accessibilityRole="button" style={[s.row, s.withSpine, { paddingVertical: 6 }]}>
          <SpineMini b={b} height={36} />
          <View style={{ flex: 1 }}><BookTitle b={b} size={17} italic /></View>
        </Pressable>
      )) : <T v="label">Nimic pe listă. <T v="label" style={{ color: colors.ink }} onPress={() => onTab('library')}>Adaugă în Library ›</T></T>}

      <T style={[s.section, { marginTop: space.xl }]}>A thought to keep</T>
      {shown ? (
        <>
          <ThoughtItem t={shown} d={d} keep />
          {pool.length > 1 ? (
            <Pressable onPress={() => setKeep(rediscover(pool, shown.id)?.id ?? null)} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center' }]}>
              <Shuffle size={14} color={colors.muted} strokeWidth={1.5} /><T v="label">Alt gând</T>
            </Pressable>
          ) : null}
        </>
      ) : (
        <View>
          <T v="label">Ideile și citatele pe care le salvezi vor reveni aici, din când în când.</T>
          <Pressable onPress={() => setThought('free')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Save a thought</T></Pressable>
        </View>
      )}
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {log ? <LogProgressSheet d={d} book={log} onClose={() => setLog(null)} onDone={setMsg} /> : null}
      {thought ? <ThoughtSheet d={d} bookId={thought === 'free' ? null : thought.id} onClose={() => setThought(null)} onSaved={setMsg} /> : null}
      {add ? <BookForm initialStatus="reading" onClose={() => setAdd(false)} /> : null}
    </View>
  );
}

/* ---------- Library ---------- */

const FILTERS: { value: Exclude<LibraryFilter, { collection: string }>; label: string }[] = [
  { value: 'all', label: 'All books' }, { value: 'reading', label: 'Currently reading' }, { value: 'want', label: 'Want to read' },
  { value: 'finished', label: 'Finished' }, { value: 'on_hold', label: 'On hold' }, { value: 'dnf', label: 'Did not finish' },
  { value: 'favorites', label: 'Favorites' }, { value: 'to_buy', label: 'To buy' },
];
const SORTS: { value: LibrarySort; label: string }[] = [
  { value: 'date', label: 'Dată' }, { value: 'title', label: 'Titlu' }, { value: 'author', label: 'Autor' }, { value: 'rating', label: 'Rating' }, { value: 'genre', label: 'Gen' }, { value: 'priority', label: 'Prioritate' },
];

function LibraryTab() {
  const store = useStore();
  const d = useReadingData();
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<LibrarySort>('date');
  const [genre, setGenre] = useState<string | null>(null);
  const [add, setAdd] = useState(false);
  const [coll, setColl] = useState<BookCollection | 'new' | null>(null);
  const [showOpts, setShowOpts] = useState(false);
  const [importing, setImporting] = useState(false);
  const list = library(d, filter, { q, genre, sort });
  const gs = genres(d);
  const activeColl = typeof filter === 'object' ? d.collections.find((c) => c.id === filter.collection) : null;
  const isSel = (v: LibraryFilter) => (typeof v === 'object' ? typeof filter === 'object' && filter.collection === v.collection : filter === v);

  return (
    <View>
      <Input value={q} onChangeText={setQ} placeholder="Caută titlu, autor sau gen" accessibilityLabel="Caută în bibliotecă" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.md, flexGrow: 0 }} contentContainerStyle={{ gap: space.sm }}>
        {FILTERS.map((f) => <Chip key={String(f.value)} small label={f.label} selected={isSel(f.value)} onPress={() => setFilter(f.value)} />)}
        {d.collections.map((c) => <Chip key={c.id} small label={`◦ ${c.name}`} selected={isSel({ collection: c.id })} onPress={() => setFilter({ collection: c.id })} />)}
        <Chip small label="+ Colecție" selected={false} onPress={() => setColl('new')} />
      </ScrollView>
      <Pressable onPress={() => setShowOpts((x) => !x)} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center', marginTop: space.sm }}>
        <T v="label">Sortare: {SORTS.find((x) => x.value === sort)?.label}{genre ? ` · ${genre}` : ''} {showOpts ? '▴' : '▾'}</T>
      </Pressable>
      {showOpts ? (
        <View style={{ marginBottom: space.sm }}>
          <Chips>{SORTS.map((x) => <Chip key={x.value} small label={x.label} selected={sort === x.value} onPress={() => setSort(x.value)} />)}</Chips>
          {gs.length ? <View style={{ marginTop: space.sm }}><Chips><Chip small label="Toate genurile" selected={!genre} onPress={() => setGenre(null)} />{gs.map((g) => <Chip key={g} small label={g} selected={genre === g} onPress={() => setGenre(g)} />)}</Chips></View> : null}
        </View>
      ) : null}
      {activeColl ? (
        <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.sm }}>
          <Pressable onPress={() => setColl(activeColl)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Editează colecția</T></Pressable>
          <Pressable onPress={async () => { await deleteCollection(store, activeColl); setFilter('all'); }} accessibilityRole="button" style={s.link}><T v="label" style={{ color: colors.warning }}>Șterge colecția</T></Pressable>
        </View>
      ) : null}

      <View style={{ marginTop: space.md }}>
        {list.map((b) => {
          const p = b.status === 'reading' || b.status === 'on_hold' ? bookProgress(b, d.sessions) : null;
          return (
            <Pressable key={b.id} onPress={() => router.push({ pathname: '/reading/book/[id]', params: { id: b.id } })} accessibilityRole="button" style={[s.row, s.withSpine, { paddingVertical: space.sm }]}>
              <SpineMini b={b} height={46} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
                  <View style={{ flex: 1 }}><BookTitle b={b} size={18} italic /></View>
                  {b.favorite ? <T style={{ color: READ_ACCENT }} accessibilityLabel="Favorită">★</T> : null}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: space.md, flexWrap: 'wrap' }}>
                  <T v="label" style={{ fontSize: 12 }}>{[STATUS_LABEL[b.status], b.genre, b.status === 'finished' && b.finishedOn ? longDate(b.finishedOn) : null, b.toBuy ? 'to buy' : null].filter(Boolean).join(' · ')}</T>
                  {b.rating ? <Stars value={b.rating} size={11} /> : null}
                </View>
                {p?.total && p.page ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 2 }}>
                    <View style={{ flex: 1 }}><ProgressBar value={p.fraction} color={colors.sage} height={3} label={`Progres ${b.title}`} /></View>
                    <T v="label" style={{ fontSize: 12 }}>{p.percent}%</T>
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
        {!list.length ? (
          <View style={{ paddingVertical: space.xl }}>
            <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 20, color: colors.muted }}>{d.books.length ? 'Nicio carte aici.' : 'Biblioteca ta începe cu o carte.'}</T>
            <T v="label" style={{ marginTop: 4 }}>{d.books.length ? 'Încearcă alt filtru sau altă căutare.' : 'Adaugă ce citești, ce ai citit sau ce vrei să citești — doar titlul e obligatoriu.'}</T>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xl, marginTop: space.lg }}>
        <Pressable onPress={() => setAdd(true)} accessibilityRole="button" style={[s.link, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
          <Plus size={16} color={colors.ink} strokeWidth={1.5} /><T v="body">Adaugă o carte</T>
        </Pressable>
        <Pressable onPress={() => setImporting(true)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>Importă cărți</T></Pressable>
      </View>
      {importing ? <ImportSheet onClose={() => setImporting(false)} /> : null}

      {add ? <BookForm initialStatus={typeof filter === 'string' && ['reading', 'want', 'finished', 'on_hold', 'dnf'].includes(filter) ? (filter as Book['status']) : 'want'} onClose={() => setAdd(false)} /> : null}
      {coll ? <CollectionSheet coll={coll === 'new' ? null : coll} books={d.books} onClose={() => setColl(null)} onSave={(name, ids) => saveCollection(store, name, ids, coll === 'new' ? undefined : coll.id)} /> : null}
    </View>
  );
}

function ImportSheet({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const d = useReadingData();
  const today = toLocalDate(new Date(), profile.timezone);
  const [text, setText] = useState('');
  const [prev, setPrev] = useState<ImportPreview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const read = (raw: string) => {
    setErr(null); setPrev(null);
    try { setPrev(previewImport(d, JSON.parse(raw), today)); } catch (e) { setErr(e instanceof SyntaxError ? 'Fișierul nu e un JSON valid.' : (e as Error).message); }
  };
  const choose = async () => {
    try {
      const f = await pickFile('application/json,.json,text/plain');
      if (!f) return;
      const b64 = f.dataUrl.split(',')[1] ?? '';
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      read(new TextDecoder('utf-8').decode(bytes));
    } catch (e) { setErr((e as Error).message); }
  };
  if (done != null) {
    return (
      <BottomSheet title="Import gata" onClose={onClose} footer={<Button label="Închide" onPress={onClose} />}>
        <T style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.ink }}>{done} {done === 1 ? 'carte adăugată' : 'cărți adăugate'} în bibliotecă.</T>
        <T v="label" style={{ marginTop: space.sm }}>Journey și A year of reading s-au actualizat după datele de finalizare.</T>
      </BottomSheet>
    );
  }
  return (
    <BottomSheet title="Importă cărți" onClose={onClose} footer={prev?.add.length ? <Button label={`Importă ${prev.add.length} ${prev.add.length === 1 ? 'carte' : 'cărți'}`} onPress={async () => { try { setDone(await importBooks(store, prev.add)); } catch (e) { setErr((e as Error).message); } }} /> : undefined}>
      <T v="label">Alege un fișier JSON cu cărțile tale (titlu, autor, pagini, status, rating, date). Cărțile deja existente nu se dublează.</T>
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Alege fișierul" variant="ghost" onPress={choose} /></View>
      <Field label="Sau lipește conținutul"><Input value={text} onChangeText={(v) => { setText(v); if (v.trim().startsWith('[') || v.trim().startsWith('{')) read(v); }} multiline placeholder='[ { "title": … } ]' style={{ minHeight: 90, fontSize: 13 }} autoCapitalize="none" /></Field>
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }}>{err}</T> : null}
      {prev ? (
        <View style={{ marginTop: space.lg }}>
          <T v="meta">Ce se adaugă</T>
          {(['finished', 'reading', 'want', 'on_hold', 'dnf'] as const).filter((k) => prev.counts[k]).map((k) => (
            <T key={k} v="body" style={{ marginTop: 4 }}>{STATUS_LABEL[k]}: {prev.counts[k]}</T>
          ))}
          {prev.duplicates.length ? <T v="label" style={{ marginTop: space.sm }}>Sărite (există deja): {prev.duplicates.map((x) => x.title).join(', ')}</T> : null}
          {prev.invalid ? <T v="label" style={{ marginTop: 4 }}>{prev.invalid} intrări fără titlu, ignorate.</T> : null}
          {!prev.add.length ? <T v="label" style={{ marginTop: space.sm }}>Nimic nou de adăugat.</T> : null}
          <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Nu se inventează sesiuni: progresul cărților începute se păstrează ca pagina la care ai ajuns, iar paginile cărților terminate se socotesc la data finalizării.</T>
        </View>
      ) : null}
    </BottomSheet>
  );
}

function CollectionSheet({ coll, books, onClose, onSave }: { coll: BookCollection | null; books: Book[]; onClose: () => void; onSave: (name: string, ids: string[]) => Promise<unknown> }) {
  const [name, setName] = useState(coll?.name ?? '');
  const [ids, setIds] = useState<string[]>(coll?.bookIds ?? []);
  const [err, setErr] = useState<string | null>(null);
  return (
    <BottomSheet title={coll ? 'Editează colecția' : 'Colecție nouă'} onClose={onClose} footer={<Button label="Salvează" onPress={async () => { try { await onSave(name, ids); onClose(); } catch (e) { setErr((e as Error).message); } }} />}>
      <Field label="Nume" error={err}><Input value={name} onChangeText={setName} placeholder="ex. Cărți de vacanță" autoFocus={!coll} /></Field>
      <T v="meta" style={{ marginTop: space.lg, marginBottom: space.sm }}>Cărți</T>
      {[...books].sort((a, b) => a.title.localeCompare(b.title, 'ro')).map((b) => {
        const on = ids.includes(b.id);
        return (
          <Pressable key={b.id} onPress={() => setIds((x) => (on ? x.filter((y) => y !== b.id) : [...x, b.id]))} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={kitStyles.row}>
            <T style={{ width: 20, color: on ? READ_ACCENT : colors.faint }}>{on ? '✓' : '○'}</T>
            <View style={{ flex: 1 }}><BookTitle b={b} size={16} /></View>
          </Pressable>
        );
      })}
      {!books.length ? <T v="label">Adaugă întâi câteva cărți.</T> : null}
    </BottomSheet>
  );
}

/* ---------- Thoughts ---------- */

function ThoughtsTab() {
  const store = useStore();
  const profile = useProfile();
  const d = useReadingData();
  const { open: openTask } = useTaskSheet();
  const today = toLocalDate(new Date(), profile.timezone);
  const [q, setQ] = useState('');
  const [type, setType] = useState<ThoughtType | null>(null);
  const [fav, setFav] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [bookId, setBookId] = useState<string | null>(null);
  const [edit, setEdit] = useState<Thought | 'new' | null>(null);
  const [act, setAct] = useState<Thought | null>(null);
  const [habit, setHabit] = useState<Thought | null>(null);
  const [found, setFound] = useState<Thought | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const list = filterThoughts(d, { q, type, favorites: fav, tag, bookId });
  const tags = [...new Set(d.thoughts.flatMap((t) => t.tags))].sort();
  const withThoughts = d.books.filter((b) => d.thoughts.some((t) => t.bookId === b.id));

  return (
    <View>
      <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 18, color: colors.muted, marginBottom: space.lg }}>Words, ideas and little things worth remembering.</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xl, marginBottom: space.md }}>
        <Pressable onPress={() => setEdit('new')} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center' }]}><Plus size={15} color={colors.ink} strokeWidth={1.5} /><T v="label" style={s.linkText}>Save a thought</T></Pressable>
        {d.thoughts.length ? <Pressable onPress={() => setFound(rediscover(d.thoughts, found?.id))} accessibilityRole="button" style={[s.link, { flexDirection: 'row', gap: 6, alignItems: 'center' }]}><Shuffle size={14} color={colors.ink} strokeWidth={1.5} /><T v="label" style={s.linkText}>Rediscover a thought</T></Pressable> : null}
      </View>
      {found ? (
        <View style={{ marginBottom: space.md }}>
          <ThoughtItem t={found} d={d} keep onPress={() => setAct(found)} />
          <Pressable onPress={() => setFound(null)} accessibilityRole="button" style={s.link}><T v="label">Închide</T></Pressable>
        </View>
      ) : null}
      {d.thoughts.length ? (
        <>
          <Input value={q} onChangeText={setQ} placeholder="Caută în însemnări" accessibilityLabel="Caută în însemnări" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.md, flexGrow: 0 }} contentContainerStyle={{ gap: space.sm }}>
            <Chip small label="Toate" selected={!type && !fav} onPress={() => { setType(null); setFav(false); }} />
            {(Object.keys(THOUGHT_LABEL) as ThoughtType[]).map((x) => <Chip key={x} small label={`${THOUGHT_LABEL[x]}s`} selected={type === x} onPress={() => setType(type === x ? null : x)} />)}
            <Chip small label="Favorites" selected={fav} onPress={() => setFav((x) => !x)} />
          </ScrollView>
          {withThoughts.length || tags.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.sm, flexGrow: 0 }} contentContainerStyle={{ gap: space.sm }}>
              {withThoughts.map((b) => <Chip key={b.id} small label={b.title} selected={bookId === b.id} onPress={() => setBookId(bookId === b.id ? null : b.id)} />)}
              {tags.map((x) => <Chip key={x} small label={`#${x}`} selected={tag === x} onPress={() => setTag(tag === x ? null : x)} />)}
            </ScrollView>
          ) : null}
        </>
      ) : null}
      <View style={{ marginTop: space.sm }}>
        {list.map((t) => <ThoughtItem key={t.id} t={t} d={d} onPress={() => setAct(t)} onFavorite={() => toggleThoughtFavorite(store, t)} />)}
        {!d.thoughts.length ? (
          <View style={{ paddingVertical: space.xl }}>
            <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 20, color: colors.muted }}>Un loc pentru rândurile care rămân cu tine.</T>
            <T v="label" style={{ marginTop: 4 }}>Un citat, o idee, un gând — din cărți sau din viață. Doar textul e obligatoriu.</T>
          </View>
        ) : !list.length ? <T v="label" style={{ marginTop: space.md }}>Nicio însemnare pentru filtrul ales.</T> : null}
      </View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {edit ? <ThoughtSheet d={d} thought={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onSaved={setMsg} /> : null}
      {act ? (
        <BottomSheet title="Însemnare" onClose={() => setAct(null)}>
          <ThoughtItem t={act} d={d} />
          <T v="meta" style={{ marginTop: space.lg, marginBottom: space.xs }}>Ideas into action</T>
          <T v="label">Doar dacă vrei: o transformi în ceva de făcut în Ora.</T>
          <View style={kitStyles.actions}>
            <Button label="Fă din ea o activitate" variant="ghost" onPress={() => { const t = act; setAct(null); openTask({ date: today, title: t.text.slice(0, 80), description: t.text.length > 80 ? t.text : undefined }); }} />
            <Button label="Fă din ea un obicei" variant="ghost" onPress={() => { setHabit(act); setAct(null); }} />
          </View>
          <View style={kitStyles.actions}>
            <Button label="Editează" variant="ghost" onPress={() => { setEdit(act); setAct(null); }} />
            <Button label="Șterge" variant="danger" onPress={async () => { await deleteThought(store, act); setAct(null); setMsg('Însemnarea a fost ștearsă.'); }} />
          </View>
        </BottomSheet>
      ) : null}
      {habit ? <HabitForm initialTitle={habit.text.slice(0, 80)} initialDescription={habit.text.length > 80 ? habit.text : undefined} onClose={() => setHabit(null)} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  section: { fontFamily: fonts.serifItalic, ...lining, fontSize: 22, lineHeight: 27, color: colors.ink, marginBottom: 6 },
  reading: { backgroundColor: paper.sage, borderRadius: radius.lg, paddingHorizontal: 14, paddingTop: 14, paddingBottom: space.sm, marginBottom: space.sm },
  pill: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: space.lg, height: 36, justifyContent: 'center' },
  withSpine: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  row: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  link: { minHeight: 40, justifyContent: 'center' },
  linkText: { color: colors.ink, fontFamily: fonts.sansMedium },
});
