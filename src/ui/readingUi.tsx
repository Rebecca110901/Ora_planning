/**
 * Piese pentru Reading Room: înregistrarea progresului, însemnări, formularul cărții,
 * inelul challenge-ului, stele, mini-grafice și rândul discret de pe Today.
 * Fără coperți sau imagini — tipografie, linii fine și ilustrațiile din readingArt.
 */
import { router } from 'expo-router';
import { BookOpen, Star } from 'lucide-react-native';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, type TextInput, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import {
  bookProgress, currentPage, dayDetail, logSession, parseTags, PRIORITY_LABEL, readingData, saveBook, saveThought, setStatus, STATUS_RO, THOUGHT_LABEL,
  type BookDraft, type ReadingData,
} from '@/domain/reading';
import { cleanOcrText } from '@/domain/ocrText';
import { toLocalDate } from '@/domain/time';
import type { Book, BookStatus, LocalDate, Thought, ThoughtType } from '@/domain/types';
import { Button, StatusNote, T } from './components';
import { pickImage } from './attachments';
import { ImageCropper, type CropBox } from './ImageCropper';
import { cropImage, ocrAvailable, recognizeText } from './ocr';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar } from './kit';
import { paper, QuoteMark } from './readingArt';
import { colors, fonts, hairline, lining, radius, space } from './theme';

export const READ_ACCENT = colors.warmGold;

export function useReadingData(): ReadingData {
  const books = useCollection('books');
  const sessions = useCollection('readingSessions');
  const thoughts = useCollection('thoughts');
  const collections = useCollection('bookCollections');
  const years = useCollection('readingYears');
  const settings = useCollection('readingSettings');
  return useMemo(() => {
    const m: Record<string, unknown[]> = { books, readingSessions: sessions, thoughts, bookCollections: collections, readingYears: years, readingSettings: settings };
    return readingData((k) => m[k] ?? []);
  }, [books, sessions, thoughts, collections, years, settings]);
}

export const num = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t.replace(',', '.')); return Number.isFinite(n) ? Math.round(n) : NaN; };
export const fmtInt = (n: number) => n.toLocaleString('ro-RO');
export function fmtMinutes(m: number) {
  if (!m) return '0 min';
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
}

/* ---------- Stele ---------- */

export function Stars({ value, onChange, size = 16 }: { value: number | null | undefined; onChange?: (v: number | null) => void; size?: number }) {
  const v = value ?? 0;
  const label = `${String(v).replace('.', ',')} din 5 stele`;
  return (
    <View style={{ flexDirection: 'row', gap: onChange ? 6 : 2 }} accessibilityRole={onChange ? 'adjustable' : 'text'} accessibilityLabel={`Rating ${label}`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const full = v >= n, half = !full && v >= n - 0.5;
        const icon = (
          <View style={{ width: size, height: size }}>
            <Star size={size} color={full ? READ_ACCENT : colors.divider} fill={full ? READ_ACCENT : 'transparent'} strokeWidth={1.4} />
            {half ? (
              <View style={{ position: 'absolute', left: 0, top: 0, width: size / 2, height: size, overflow: 'hidden' }}>
                <Star size={size} color={READ_ACCENT} fill={READ_ACCENT} strokeWidth={1.4} />
              </View>
            ) : null}
          </View>
        );
        // Atingere: stea întreagă → a doua atingere: jumătate → a treia: șterge.
        return onChange ? (
          <Pressable key={n} onPress={() => onChange(v === n ? n - 0.5 : v === n - 0.5 ? null : n)} accessibilityRole="button" accessibilityLabel={`${n} stele (atinge din nou pentru ${String(n - 0.5).replace('.', ',')})`} style={{ minWidth: 36, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}>{icon}</Pressable>
        ) : <View key={n}>{icon}</View>;
      })}
    </View>
  );
}

/* ---------- Inel subțire ---------- */

export function ThinRing({ fraction, size = 168, children }: { fraction: number | null; size?: number; children?: React.ReactNode }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.divider} strokeWidth={1.5} fill="none" />
        {fraction ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={READ_ACCENT} strokeWidth={2} fill="none" strokeDasharray={`${c * Math.min(1, fraction)} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} /> : null}
      </Svg>
      {children}
    </View>
  );
}

/* ---------- Mini-grafic cu bare ---------- */

export function MiniBars({ data, height = 72, format = (n: number) => String(n), color = READ_ACCENT }: { data: { label: string; value: number }[]; height?: number; format?: (n: number) => string; color?: string }) {
  const max = Math.max(1, ...data.map((x) => x.value));
  return (
    <View accessible accessibilityLabel={data.map((x) => `${x.label}: ${format(x.value)}`).join(', ')}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height, gap: 3 }}>
        {data.map((x, i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height }}>
            <View style={{ width: '62%', height: x.value ? Math.max(2, (x.value / max) * height) : 1, backgroundColor: x.value ? color : colors.divider, borderRadius: 1 }} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 3, marginTop: 4 }}>
        {data.map((x, i) => <T key={i} v="label" style={{ flex: 1, textAlign: 'center', fontSize: 10 }} numberOfLines={1}>{x.label}</T>)}
      </View>
    </View>
  );
}

/* ---------- Rânduri ---------- */

export function BookTitle({ b, size = 22, italic }: { b: Pick<Book, 'title' | 'author'>; size?: number; italic?: boolean }) {
  return (
    <View>
      <T style={{ fontFamily: italic ? fonts.serifItalic : fonts.serif, ...lining, fontSize: size, lineHeight: size * 1.18, color: colors.ink }}>{b.title}</T>
      {b.author ? <T v="label" style={{ marginTop: 2 }}>{b.author}</T> : null}
    </View>
  );
}

const PAPER: Record<ThoughtType, string> = { quote: paper.cream, idea: '#F3F4EB', reflection: '#FAF1ED', takeaway: '#F8F2E4' };

/** O însemnare ca o pagină de jurnal. `keep` = cartonașul bej „A thought to keep”. */
export function ThoughtItem({ t, d, keep, onPress, onFavorite }: { t: Thought; d: ReadingData; keep?: boolean; onPress?: () => void; onFavorite?: () => void }) {
  const book = t.bookId ? d.books.find((b) => b.id === t.bookId) : null;
  const author = t.author && t.author !== book?.title ? t.author : null;
  const meta = [author, t.page ? `p. ${t.page}` : null].filter(Boolean).join(' · ');
  const size = t.text.length > 320 ? 19 : keep ? 23 : 21;
  const body = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', minHeight: 26, marginBottom: space.sm }}>
        {t.type === 'quote' ? <QuoteMark size={keep ? 36 : 30} /> : <T v="meta" style={{ fontSize: 10, paddingTop: 4 }}>{THOUGHT_LABEL[t.type]}</T>}
        {onFavorite ? (
          <Pressable onPress={onFavorite} accessibilityRole="button" accessibilityLabel={t.favorite ? 'Scoate de la favorite' : 'Favorită'} style={{ width: 44, height: 44, margin: -12, alignItems: 'center', justifyContent: 'center' }}>
            <Star size={18} color={t.favorite ? READ_ACCENT : colors.faint} fill={t.favorite ? READ_ACCENT : 'transparent'} strokeWidth={1.4} />
          </Pressable>
        ) : null}
      </View>
      <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: size, lineHeight: size * 1.36, color: colors.ink }}>{t.text}</T>
      {book || meta ? (
        <View style={{ marginTop: space.lg }}>
          <View style={{ width: 26, height: 1, backgroundColor: READ_ACCENT, opacity: 0.7, marginBottom: space.sm }} />
          {book ? <T style={{ fontFamily: fonts.serif, ...lining, fontSize: 17, lineHeight: 21, color: colors.ink }}>{book.title}</T> : null}
          {meta ? <T v="label" style={{ marginTop: 2 }}>{meta}</T> : null}
        </View>
      ) : null}
      {!keep ? <T v="label" style={{ fontSize: 12, marginTop: book || meta ? 4 : space.md }}>{longDate(t.date)}{t.tags.length ? ` · ${t.tags.map((x) => `#${x}`).join(' ')}` : ''}</T> : null}
    </>
  );
  const box = [s.thought, { backgroundColor: keep ? paper.beige : PAPER[t.type], borderColor: keep ? paper.beige : paper.edge }];
  return onPress ? <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [box, pressed && { opacity: 0.75 }]}>{body}</Pressable> : <View style={box}>{body}</View>;
}

/* ---------- Log progress ---------- */

export function LogProgressSheet({ d, book, onClose, onDone }: { d: ReadingData; book?: Book | null; onClose: () => void; onDone?: (msg: string) => void }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const reading = d.books.filter((b) => b.status === 'reading');
  const [bookId, setBookId] = useState(book?.id ?? reading[0]?.id ?? null);
  const b = d.books.find((x) => x.id === bookId) ?? null;
  const [mode, setMode] = useState<'page' | 'pages'>('page');
  const [value, setValue] = useState('');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState<LocalDate | null>(today);
  const [err, setErr] = useState<string | null>(null);
  const [end, setEnd] = useState<Book | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const prog = b ? bookProgress(b, d.sessions) : null;
  const already = dayDetail(d, date ?? today);

  const save = async () => {
    if (!b) return setErr('Alege cartea.');
    const v = num(value), m = num(minutes);
    if (v == null || Number.isNaN(v)) return setErr(mode === 'page' ? 'Scrie pagina la care ai ajuns.' : 'Scrie câte pagini ai citit.');
    if (Number.isNaN(m as number)) return setErr('Timpul trebuie să fie un număr de minute.');
    try {
      const r = await logSession(store, d, b, { mode, value: v, minutes: m, date: date ?? today });
      onDone?.(`${b.title}: +${r.session.toPage - r.session.fromPage} pagini.`);
      if (r.reachedEnd && b.status !== 'finished') setEnd(b);
      else onClose();
    } catch (e) { setErr((e as Error).message); }
  };

  if (end) {
    return (
      <BottomSheet title="Ai ajuns la final" onClose={onClose} footer={
        <View style={{ gap: space.sm }}>
          <Button label="Marchează ca terminată" onPress={async () => { await setStatus(store, end, 'finished', date ?? today); if (rating) await saveBook(store, { ...stripBase(store.get('books', end.id)!), rating }, end.id); onDone?.(`„${end.title}” e terminată.`); onClose(); }} />
          <Button label="Nu încă" variant="ghost" onPress={onClose} />
        </View>
      }>
        <BookTitle b={end} />
        <T v="label" style={{ marginTop: space.md }}>Un rating, dacă vrei (opțional):</T>
        <Stars value={rating} onChange={setRating} size={22} />
      </BottomSheet>
    );
  }

  return (
    <BottomSheet title="Log progress" onClose={onClose} footer={<Button label="Salvează" onPress={save} />}>
      {!book && reading.length > 1 ? (
        <Field label="Cartea">
          <Chips>{reading.map((x) => <Chip key={x.id} small label={x.title} selected={bookId === x.id} onPress={() => setBookId(x.id)} />)}</Chips>
        </Field>
      ) : null}
      {b ? <View style={{ marginTop: space.sm }}><BookTitle b={b} size={20} />{prog ? <T v="label" style={{ marginTop: 4 }}>Acum la pagina {prog.page}{prog.total ? ` din ${prog.total}` : ''}</T> : null}</View>
        : <T v="label">Nicio carte în lectură. Adaugă una din Library.</T>}
      <Field label="Progres">
        <Chips>
          <Chip small label="Am ajuns la pagina" selected={mode === 'page'} onPress={() => setMode('page')} />
          <Chip small label="Am citit … pagini" selected={mode === 'pages'} onPress={() => setMode('pages')} />
        </Chips>
        <Input value={value} onChangeText={setValue} keyboardType="number-pad" placeholder={mode === 'page' ? 'ex. 128' : 'ex. 25'} accessibilityLabel={mode === 'page' ? 'Pagina la care ai ajuns' : 'Pagini citite'} style={{ marginTop: space.sm }} autoFocus />
      </Field>
      <Field label="Timp citit (opțional)"><Input value={minutes} onChangeText={setMinutes} keyboardType="number-pad" placeholder="minute" accessibilityLabel="Minute citite" /></Field>
      <Field label="Data"><DateField label="Data sesiunii" value={date} onChange={setDate} defaultDate={today} emptyLabel="Azi" /></Field>
      {already.pages ? <T v="label" style={{ marginTop: space.sm }}>În {date === today ? 'ziua de azi' : longDate(date ?? today)} ai înregistrat deja {already.pages} pagini. Noua sesiune se adaugă, nu le dublează.</T> : null}
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }}>{err}</T> : null}
    </BottomSheet>
  );
}

export function stripBase(b: Book): BookDraft {
  const { id: _i, createdAt: _c, updatedAt: _u, version: _v, deletedAt: _d, source: _s, isDemo: _x, ...rest } = b;
  return rest;
}

/* ---------- Save a thought ---------- */

export function ThoughtSheet({ d, thought, bookId, onClose, onSaved }: { d: ReadingData; thought?: Thought; bookId?: string | null; onClose: () => void; onSaved?: (msg: string) => void }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [text, setText] = useState(thought?.text ?? '');
  const [type, setType] = useState<ThoughtType>(thought?.type ?? 'quote');
  const [bid, setBid] = useState<string | null>(thought ? thought.bookId ?? null : bookId ?? null);
  const [page, setPage] = useState(thought?.page ? String(thought.page) : '');
  const [tags, setTags] = useState((thought?.tags ?? []).join(', '));
  const [fav, setFav] = useState(!!thought?.favorite);
  const [date, setDate] = useState<LocalDate | null>(thought?.date ?? today);
  const [author, setAuthor] = useState(thought?.author ?? '');
  const [showAllBooks, setShowAllBooks] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [crop, setCrop] = useState<CropBox>({ x: 0.06, y: 0.12, w: 0.88, h: 0.5 });
  const [ocr, setOcr] = useState<number | null>(null);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [pageTouched, setPageTouched] = useState(!!thought?.page);
  const textRef = useRef<ComponentRef<typeof TextInput>>(null);
  const reading = d.books.filter((b) => b.status === 'reading');
  // cartea se asociază automat: cea din care ai deschis, altfel singura carte în curs
  useEffect(() => {
    if (!thought && !bookId && reading.length === 1) setBid(reading[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // pagina: precompletată din progresul cărții, editabilă
  useEffect(() => {
    if (thought || pageTouched) return;
    const b = d.books.find((x) => x.id === bid);
    const cp = b ? currentPage(b, d.sessions) : 0;
    setPage(cp > 0 ? String(cp) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid]);

  const takePhoto = async (capture: boolean) => {
    setScanNote(null); setErr(null);
    try {
      const f = await pickImage(2400, capture);
      if (!f) return;
      setShot(f.dataUrl);
      setCrop({ x: 0.06, y: 0.12, w: 0.88, h: 0.5 });
    } catch (e) { setScanNote((e as Error).message); }
  };
  const extract = async () => {
    if (!shot) return;
    setOcr(0);
    try {
      const out = await recognizeText(await cropImage(shot, crop), (p) => setOcr(p));
      setText((cur) => (cur.trim() ? `${cur.trim()}\n\n${out}` : out));
      setType('quote');
      setShot(null);
      setScanNote('Textul e în câmp. Corectează-l, dacă e nevoie, apoi salvează.');
    } catch (e) { setScanNote((e as Error).message); }
    setOcr(null);
  };
  const paste = async () => {
    setScanNote(null);
    try {
      const clip = await (globalThis.navigator as Navigator | undefined)?.clipboard?.readText?.();
      if (clip && clip.trim()) { setText((cur) => (cur.trim() ? `${cur.trim()}\n\n${cleanOcrText(clip)}` : cleanOcrText(clip))); return; }
    } catch { /* fără permisiune: lipești din meniul tastaturii */ }
    textRef.current?.focus();
    setScanNote('Ține apăsat în câmpul de text și alege Lipire.');
  };
  const choices = showAllBooks ? [...d.books].sort((a, b) => a.title.localeCompare(b.title, 'ro')) : reading.concat(bid && !reading.some((b) => b.id === bid) ? d.books.filter((b) => b.id === bid) : []);
  const book = d.books.find((b) => b.id === bid);

  const save = async () => {
    const p = num(page);
    if (Number.isNaN(p as number)) return setErr('Pagina trebuie să fie un număr.');
    try {
      await saveThought(store, d, { text, type, bookId: bid, author: book ? book.author ?? null : author, page: p, date: date ?? today, tags: parseTags(tags), favorite: fav }, thought?.id);
      onSaved?.('Însemnarea a fost salvată.');
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };

  return (
    <BottomSheet title={thought ? 'Editează însemnarea' : 'Save a thought'} onClose={onClose} footer={<Button label="Salvează" onPress={save} />}>
      {shot ? (
        <View style={{ marginBottom: space.md }}>
          <T v="label" style={{ fontSize: 12, marginBottom: 6 }}>Încadrează doar pasajul. Lasă afară marginea paginii vecine și ilustrațiile.</T>
          <ImageCropper src={shot} box={crop} onChange={setCrop} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
            {ocr != null ? (
              <><ActivityIndicator color={colors.primary} /><T v="label" style={lining}>{ocr < 0.3 ? 'Pregătesc citirea…' : `Citesc textul… ${Math.round(ocr * 100)}%`}</T></>
            ) : (
              <><Button label="Extrage textul" onPress={extract} /><Button label="Renunță" variant="ghost" onPress={() => setShot(null)} /></>
            )}
          </View>
        </View>
      ) : !thought ? (
        <View style={s.sources}>
          {ocrAvailable ? <SourceLink label="Scan page" onPress={() => takePhoto(true)} /> : null}
          {ocrAvailable ? <T v="label" style={s.dot}>·</T> : null}
          {ocrAvailable ? <SourceLink label="Import photo" onPress={() => takePhoto(false)} /> : null}
          {ocrAvailable ? <T v="label" style={s.dot}>·</T> : null}
          <SourceLink label="Paste text" onPress={paste} />
        </View>
      ) : null}
      {scanNote ? <StatusNote>{scanNote}</StatusNote> : null}
      <Field label="Textul" error={err}><Input ref={textRef} value={text} onChangeText={setText} multiline placeholder="Un citat, o idee, ceva de păstrat…" autoFocus={!thought} style={{ fontFamily: fonts.serif, ...lining, fontSize: 18, minHeight: 110 }} /></Field>
      <Field label="Tip">
        <Chips>{(Object.keys(THOUGHT_LABEL) as ThoughtType[]).map((x) => <Chip key={x} small label={THOUGHT_LABEL[x]} selected={type === x} onPress={() => setType(x)} />)}</Chips>
      </Field>
      <Field label="Cartea (opțional)">
        <Chips>
          <Chip small label="Fără carte" selected={!bid} onPress={() => setBid(null)} />
          {choices.map((b) => <Chip key={b.id} small label={b.title} selected={bid === b.id} onPress={() => setBid(b.id)} />)}
          {!showAllBooks && d.books.length > choices.length ? <Chip small label="Altă carte…" selected={false} onPress={() => setShowAllBooks(true)} /> : null}
        </Chips>
      </Field>
      {book ? <T v="label" style={{ marginTop: space.sm }}>{book.author ? `Autor: ${book.author}` : 'Autorul nu e completat la carte.'}</T>
        : <Field label="Autor (opțional)"><Input value={author} onChangeText={setAuthor} /></Field>}
      <Field label="Pagina (opțional)" hint={book && !thought && !pageTouched && page ? 'Din progresul cărții · poți schimba' : undefined}><Input value={page} onChangeText={(v) => { setPage(v); setPageTouched(true); }} keyboardType="number-pad" /></Field>
      <Field label="Etichete" hint="Separate prin virgulă, ex. calm, curaj"><Input value={tags} onChangeText={setTags} autoCapitalize="none" /></Field>
      <Field label="Data"><DateField label="Data" value={date} onChange={setDate} defaultDate={today} emptyLabel="Azi" /></Field>
      <View style={[kitStyles.row, { borderBottomWidth: 0 }]}>
        <T v="body" style={{ flex: 1 }}>Favorită</T>
        <Switch value={fav} onValueChange={setFav} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Favorită" />
      </View>
    </BottomSheet>
  );
}

function SourceLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={6} style={({ pressed }) => [s.sourceBtn, pressed && { opacity: 0.55 }]}>
      <T style={s.sourceText}>{label}</T>
    </Pressable>
  );
}

/* ---------- Formularul cărții ---------- */

const EMPTY: BookDraft = { title: '', author: '', pages: null, genre: '', status: 'want' };

export function BookForm({ book, initialStatus, onClose, onSaved }: { book?: Book; initialStatus?: BookStatus; onClose: () => void; onSaved?: (id: string) => void }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [f, setF] = useState<BookDraft>(() => (book ? stripBase(book) : { ...EMPTY, status: initialStatus ?? 'want', ...(initialStatus === 'reading' ? { startedOn: today } : initialStatus === 'finished' ? { finishedOn: today } : {}) }));
  const [pages, setPages] = useState(book?.pages ? String(book.pages) : '');
  const [startPage, setStartPage] = useState(book?.startPage ? String(book.startPage) : '');
  const [price, setPrice] = useState(book?.priceMinor ? String(book.priceMinor / 100) : '');
  const [year, setYear] = useState(book?.plannedYear ? String(book.plannedYear) : '');
  const [more, setMore] = useState(!!book);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof BookDraft>(k: K, v: BookDraft[K]) => setF((x) => ({ ...x, [k]: v }));
  const st = f.status;

  const changeStatus = (s: BookStatus) => setF((x) => ({ ...x, status: s, startedOn: s === 'reading' && !x.startedOn ? today : x.startedOn, finishedOn: s === 'finished' ? x.finishedOn ?? today : s === 'dnf' ? x.finishedOn : null }));
  const save = async () => {
    const p = num(pages), sp = num(startPage), yr = num(year);
    const pr = price.trim() ? Number(price.replace(',', '.')) : null;
    if ([p, sp, yr].some((x) => Number.isNaN(x as number)) || (pr != null && !Number.isFinite(pr))) return setErr('Verifică câmpurile numerice.');
    try {
      const id = await saveBook(store, { ...f, pages: p, startPage: sp, plannedYear: yr, priceMinor: pr != null ? Math.round(pr * 100) : null }, book?.id);
      onSaved?.(id);
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };
  const yesNo = (label: string, k: 'wouldRecommend' | 'wouldReread' | 'impactful' | 'owned') => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm }}>
      <T v="body" style={{ flex: 1 }}>{label}</T>
      <Chips>
        <Chip small label="Da" selected={f[k] === true} onPress={() => set(k, f[k] === true ? null : true)} />
        <Chip small label="Nu" selected={f[k] === false} onPress={() => set(k, f[k] === false ? null : false)} />
      </Chips>
    </View>
  );

  return (
    <BottomSheet title={book ? 'Editează cartea' : 'Adaugă o carte'} onClose={onClose} footer={<Button label="Salvează" onPress={save} />}>
      <Field label="Titlu" error={err}><Input value={f.title} onChangeText={(v) => set('title', v)} autoFocus={!book} style={{ fontFamily: fonts.serif, ...lining, fontSize: 19 }} /></Field>
      <Field label="Autor"><Input value={f.author ?? ''} onChangeText={(v) => set('author', v)} /></Field>
      <Field label="Status">
        <Chips>{(Object.keys(STATUS_RO) as BookStatus[]).map((s2) => <Chip key={s2} small label={STATUS_RO[s2]} selected={st === s2} onPress={() => changeStatus(s2)} />)}</Chips>
      </Field>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}><Field label="Pagini"><Input value={pages} onChangeText={setPages} keyboardType="number-pad" placeholder="ex. 320" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Gen"><Input value={f.genre ?? ''} onChangeText={(v) => set('genre', v)} placeholder="ex. Roman" /></Field></View>
      </View>
      {st === 'finished' || st === 'dnf' ? (
        <>
          <Field label={st === 'finished' ? 'Terminată pe' : 'Lăsată pe'}><DateField label="Data finalizării" value={f.finishedOn ?? null} onChange={(v) => set('finishedOn', v)} defaultDate={today} emptyLabel="Fără dată" /></Field>
          {st === 'finished' ? <Field label="Rating"><Stars value={f.rating} onChange={(v) => set('rating', v)} size={22} /></Field> : null}
        </>
      ) : null}
      {st === 'reading' ? <Field label="Începută pe"><DateField label="Data începerii" value={f.startedOn ?? null} onChange={(v) => set('startedOn', v)} defaultDate={today} emptyLabel="Fără dată" /></Field> : null}

      {!more ? (
        <Pressable onPress={() => setMore(true)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: space.md }}><T v="label" style={{ color: colors.ink }}>Mai multe detalii (opțional) ›</T></Pressable>
      ) : (
        <>
          <View style={[kitStyles.row, { marginTop: space.lg }]}>
            <T v="body" style={{ flex: 1 }}>Favorită</T>
            <Switch value={!!f.favorite} onValueChange={(v) => set('favorite', v)} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Favorită" />
          </View>
          <View style={kitStyles.row}>
            <T v="body" style={{ flex: 1 }}>To buy</T>
            <Switch value={!!f.toBuy} onValueChange={(v) => set('toBuy', v)} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="De cumpărat" />
          </View>
          {st !== 'reading' && st !== 'want' ? <Field label="Începută pe"><DateField label="Data începerii" value={f.startedOn ?? null} onChange={(v) => set('startedOn', v)} defaultDate={today} emptyLabel="Fără dată" /></Field> : null}
          {st === 'reading' || st === 'on_hold' ? <Field label="Pagina de la care am început să notez" hint="Pentru cărți începute înainte de Ora. Nu se adaugă la paginile citite."><Input value={startPage} onChangeText={setStartPage} keyboardType="number-pad" /></Field> : null}
          {st === 'want' ? (
            <>
              <Field label="Prioritate">
                <Chips>{([1, 2, 3] as const).map((p) => <Chip key={p} small label={PRIORITY_LABEL[p]} selected={(f.priority ?? 2) === p} onPress={() => set('priority', p)} />)}</Chips>
              </Field>
              <Field label="Anul în care vreau să o citesc"><Input value={year} onChangeText={setYear} keyboardType="number-pad" placeholder={String(Number(today.slice(0, 4)))} /></Field>
              <Field label="De ce vreau să o citesc"><Input value={f.why ?? ''} onChangeText={(v) => set('why', v)} multiline /></Field>
              <Field label="Recomandată de"><Input value={f.recommendedBy ?? ''} onChangeText={(v) => set('recommendedBy', v)} /></Field>
              <Field label="Link de cumpărare"><Input value={f.buyLink ?? ''} onChangeText={(v) => set('buyLink', v)} autoCapitalize="none" keyboardType="url" /></Field>
              <Field label="Preț estimativ (lei)"><Input value={price} onChangeText={setPrice} keyboardType="decimal-pad" /></Field>
              {yesNo('O am deja', 'owned')}
            </>
          ) : null}
          {st === 'finished' ? (
            <>
              <Field label="O impresie scurtă (opțional)"><Input value={f.impression ?? ''} onChangeText={(v) => set('impression', v)} multiline style={{ fontFamily: fonts.serif, ...lining, fontSize: 17 }} /></Field>
              {yesNo('Aș recomanda-o', 'wouldRecommend')}
              {yesNo('Aș reciti-o', 'wouldReread')}
              {yesNo('M-a marcat', 'impactful')}
            </>
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}

/* ---------- Today ---------- */

export function ReadingTodayRow() {
  const profile = useProfile();
  const d = useReadingData();
  const [log, setLog] = useState(false);
  const reading = d.books.filter((b) => b.status === 'reading');
  if (!reading.length || d.settings?.showOnToday === false) return null;
  const today = toLocalDate(new Date(), profile.timezone);
  const b = reading[0];
  const p = bookProgress(b, d.sessions);
  const day = dayDetail(d, today);
  return (
    <View style={s.today}>
      <Pressable onPress={() => router.push('/reading')} style={{ flex: 1, flexDirection: 'row', gap: space.md, alignItems: 'center' }} accessibilityRole="button" accessibilityLabel={`Reading Room: ${b.title}`}>
        <BookOpen size={18} color={READ_ACCENT} strokeWidth={1.5} />
        <View style={{ flex: 1 }}>
          <T style={{ fontFamily: fonts.serif, ...lining, fontSize: 17, color: colors.ink }} numberOfLines={1}>{b.title}{reading.length > 1 ? <T v="label" style={{ fontSize: 12 }}>{`  +${reading.length - 1}`}</T> : null}</T>
          <T v="label" style={{ fontSize: 12, marginBottom: 5 }}>{day.pages ? `Azi: ${day.pages} pagini` : p.total ? `p. ${p.page} / ${p.total}` : `p. ${p.page}`}</T>
          <ProgressBar value={p.fraction} color={READ_ACCENT} height={3} />
        </View>
      </Pressable>
      <Pressable onPress={() => setLog(true)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', paddingLeft: space.sm }}>
        <T v="label" style={{ color: colors.ink, fontFamily: fonts.sansMedium }}>Log</T>
      </Pressable>
      {log ? <LogProgressSheet d={d} book={reading.length === 1 ? b : null} onClose={() => setLog(false)} /> : null}
    </View>
  );
}

/** Opțiunea discretă din Evening Review: arată ce ai înregistrat azi sau propune o notă. */
export function ReadingEveningNote() {
  const profile = useProfile();
  const d = useReadingData();
  const [log, setLog] = useState(false);
  const reading = d.books.filter((b) => b.status === 'reading');
  if (!reading.length) return null;
  const today = toLocalDate(new Date(), profile.timezone);
  const day = dayDetail(d, today);
  return (
    <>
      {day.pages ? (
        <T v="label" style={{ marginTop: 6 }}>Lectura de azi: {day.pages} pagini{day.minutes ? ` · ${fmtMinutes(day.minutes)}` : ''} ✓</T>
      ) : (
        <Pressable onPress={() => setLog(true)} accessibilityRole="button" style={{ marginTop: 6, minHeight: 36, justifyContent: 'center' }}>
          <T v="label" style={{ color: colors.ink }}>Ai citit azi? Notează, dacă vrei →</T>
        </Pressable>
      )}
      {log ? <LogProgressSheet d={d} book={reading.length === 1 ? reading[0] : null} onClose={() => setLog(false)} /> : null}
    </>
  );
}

const s = StyleSheet.create({
  sources: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: space.sm },
  sourceBtn: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 2 },
  sourceText: { fontFamily: fonts.serifItalic, fontSize: 17, color: colors.ink, textDecorationLine: 'underline', textDecorationColor: colors.divider },
  dot: { marginHorizontal: 10, color: colors.faint },
  thought: { padding: space.lg + 2, borderRadius: radius.md, borderWidth: hairline, marginTop: space.md },
  today: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md, borderTopWidth: hairline, borderTopColor: colors.divider },
});
