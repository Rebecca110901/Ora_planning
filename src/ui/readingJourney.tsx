/**
 * Journey — My reading journey: statistici pe lună/an/tot, grafice discrete, Reading Calendar,
 * istoricul sesiunilor, A year of reading (challenge) și setările discrete ale Reading Room.
 */
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { linkHabit, ritualOf } from '@/domain/dailyRituals';
import {
  challengeProgress, dayDetail, deleteSession, finishedIn, firstActivity, monthPeriod, pagesByDay, saveSettings, saveYear, stats, updateSession, yearPeriod, yearRecord,
  type Period, type ReadingData,
} from '@/domain/reading';
import { daysInMonth, toLocalDate, weekday } from '@/domain/time';
import type { Book, LocalDate, ReadingSession } from '@/domain/types';
import { Button, StatusNote, T } from './components';
import { longDate, monthName } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar } from './kit';
import { TimeField } from './pickers';
import { booksCount, Bookshelf, paper, SpineMini } from './readingArt';
import { BookTitle, fmtInt, fmtMinutes, MiniBars, num, READ_ACCENT, Stars, ThinRing, useReadingData } from './readingUi';
import { colors, fonts, hairline, lining, radius, space } from './theme';

type Kind = 'month' | 'year' | 'all';
const WD = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

export function JourneyTab() {
  const profile = useProfile();
  const d = useReadingData();
  const today = toLocalDate(new Date(), profile.timezone);
  const [kind, setKind] = useState<Kind>('year');
  const [ym, setYm] = useState(today.slice(0, 7));
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const first = firstActivity(d) ?? today;
  const period: Period = kind === 'month' ? monthPeriod(ym) : kind === 'year' ? yearPeriod(year) : { from: first < today ? first : today, to: today };
  const st = stats(d, period);
  const cYear = kind === 'year' ? year : kind === 'month' ? Number(ym.slice(0, 4)) : Number(today.slice(0, 4));
  const lastYear = kind === 'year' && !st.finishedCount ? finishedIn(d, yearPeriod(year - 1)).length : 0;
  const picked = kind === 'year' ? yearRecord(d, year)?.favoriteBookId : null;
  const favorite = (picked ? d.books.find((b) => b.id === picked) : null) ?? st.favorite;
  const shift = (dir: -1 | 1) => {
    if (kind === 'month') { const [y, m] = ym.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1 + dir, 1)); setYm(dt.toISOString().slice(0, 7)); }
    else if (kind === 'year') setYear((x) => x + dir);
  };
  const label = kind === 'month' ? `${monthName(Number(ym.slice(5)))} ${ym.slice(0, 4)}` : kind === 'year' ? String(year) : 'Toată activitatea';
  const [cy, cm] = (kind === 'month' ? ym : kind === 'year' && year !== Number(today.slice(0, 4)) ? `${year}-12` : today.slice(0, 7)).split('-').map(Number);

  return (
    <View>
      <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 18, color: colors.muted, marginBottom: space.lg }}>My reading journey.</T>
      <Chips>
        <Chip small label="Lună" selected={kind === 'month'} onPress={() => setKind('month')} />
        <Chip small label="An" selected={kind === 'year'} onPress={() => setKind('year')} />
        <Chip small label="Tot" selected={kind === 'all'} onPress={() => setKind('all')} />
      </Chips>
      <View style={s.nav}>
        {kind !== 'all' ? <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Perioada anterioară" style={kitStyles.iconBtn}><ChevronLeft size={20} color={colors.muted} strokeWidth={1.5} /></Pressable> : <View style={kitStyles.iconBtn} />}
        <T style={{ flex: 1, textAlign: 'center', fontFamily: fonts.serif, ...lining, fontSize: 21, color: colors.ink }}>{label}</T>
        {kind !== 'all' ? <Pressable onPress={() => shift(1)} accessibilityRole="button" accessibilityLabel="Perioada următoare" style={kitStyles.iconBtn}><ChevronRight size={20} color={colors.muted} strokeWidth={1.5} /></Pressable> : <View style={kitStyles.iconBtn} />}
      </View>

      <T style={[s.h, { marginTop: space.md }]}>Reading bookshelf</T>
      <Bookshelf key={`${period.from}:${period.to}`} books={st.finished} onOpen={openBook}>
        <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 20, lineHeight: 26, color: colors.ink }}>Raftul așteaptă prima carte terminată.</T>
        {kind === 'year' && lastYear ? (
          <Pressable onPress={() => setYear(year - 1)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>{year - 1}: {booksCount(lastYear)} pe raft ›</T></Pressable>
        ) : null}
      </Bookshelf>

      <ChallengeCard d={d} year={cYear} today={today} />

      <T style={s.h}>Reading statistics</T>
      <View style={s.grid}>
        <Tile tone={paper.sage} value={String(st.finishedCount)} label="Cărți terminate" />
        <Tile tone={paper.beige} value={fmtInt(st.pages)} label="Pagini citite" note={st.loggedPages !== st.pages ? `${fmtInt(st.loggedPages)} în sesiuni` : undefined} />
        <Tile tone={paper.rose} value={String(st.activeDays)} label="Zile cu lectură" />
        <Tile tone={paper.gold} value={st.minutes ? fmtMinutes(st.minutes) : '—'} label="Timp de lectură" />
        <Tile tone={paper.gold} value={st.avgRating != null ? String(st.avgRating).replace('.', ',') : '—'} star={st.avgRating != null} label="Rating mediu" />
        <Tile tone={paper.rose} value={st.avgPagesPerDay != null ? fmtInt(st.avgPagesPerDay) : '—'} label="Pagini / zi de lectură" />
        <Tile tone={paper.beige} value={String(st.thoughts)} label="Idei salvate" />
        <Tile tone={paper.sage} value={st.genres[0]?.genre ?? '—'} label="Gen preferat" />
      </View>
      {st.finishedWithoutSessions ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>{st.finishedWithoutSessions} {st.finishedWithoutSessions === 1 ? 'carte terminată nu are' : 'cărți terminate nu au'} sesiuni înregistrate — paginile lor sunt socotite la data finalizării (fără timp sau zile de lectură).</T> : null}
      {favorite || st.longest ? (
        <View style={s.editorial}>
          {favorite ? <Highlight label="Cartea favorită" b={favorite} /> : null}
          {favorite && st.longest ? <View style={{ height: hairline, backgroundColor: paper.edge }} /> : null}
          {st.longest ? <Highlight label="Cea mai lungă carte" b={st.longest} pages /> : null}
        </View>
      ) : null}

      {kind !== 'month' ? (
        <>
          <T style={s.h}>Cărți terminate pe luni</T>
          <MiniBars data={monthsOf(kind === 'year' ? year : Number(today.slice(0, 4))).map((m) => ({ label: monthName(Number(m.slice(5))).slice(0, 1).toUpperCase(), value: stats(d, monthPeriod(m)).finishedCount }))} />
        </>
      ) : null}
      <T style={s.h}>Pagini citite</T>
      {kind === 'month' ? (
        <MiniBars data={daysOf(ym).map((x) => ({ label: Number(x.slice(8)) % 5 === 1 ? String(Number(x.slice(8))) : '', value: pagesByDay(d, { from: x, to: x }).get(x) ?? 0 }))} height={56} />
      ) : (
        <MiniBars data={monthsOf(kind === 'year' ? year : Number(today.slice(0, 4))).map((m) => ({ label: monthName(Number(m.slice(5))).slice(0, 1).toUpperCase(), value: stats(d, monthPeriod(m)).pages }))} format={fmtInt} />
      )}
      {st.genres.length ? (
        <>
          <T style={s.h}>Genuri</T>
          {st.genres.slice(0, 6).map((g) => (
            <View key={g.genre} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: 6 }}>
              <T v="label" style={{ width: 110, color: colors.ink }} numberOfLines={1}>{g.genre}</T>
              <View style={{ flex: 1 }}><ProgressBar value={g.count / st.genres[0].count} color={READ_ACCENT} height={3} /></View>
              <T v="label" style={{ width: 24, textAlign: 'right' }}>{g.count}</T>
            </View>
          ))}
        </>
      ) : null}

      <T style={s.h}>Reading Calendar</T>
      <Calendar d={d} year={cy} month={cm} today={today} weekStartsOn={profile.weekStartsOn} />

      <Sessions d={d} period={period} />
      <YearOfReading d={d} year={cYear} />
      <Settings d={d} />
    </View>
  );
}

function monthsOf(y: number) { return Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`); }
function daysOf(ym: string) { const [y, m] = ym.split('-').map(Number); return Array.from({ length: daysInMonth(y, m) }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`); }

const openBook = (b: Pick<Book, 'id'>) => router.push({ pathname: '/reading/book/[id]', params: { id: b.id } });

function Tile({ value, label, tone, note, star }: { star?: boolean; value: string; label: string; tone: string; note?: string }) {
  return (
    <View style={[s.tile, { backgroundColor: tone }]} accessible accessibilityLabel={`${label}: ${value}${note ? `, ${note}` : ''}`}>
      <T style={{ fontFamily: fonts.serif, ...lining, fontSize: value.length > 9 ? 21 : 29, lineHeight: value.length > 9 ? 24 : 34, color: colors.ink }} numberOfLines={2}>{value}{star ? <T style={{ fontSize: 17, color: READ_ACCENT }}> ★</T> : null}</T>
      <View>
        <T v="label" style={{ fontSize: 13, lineHeight: 17 }}>{label}</T>
        {note ? <T v="label" style={{ fontSize: 11, lineHeight: 15 }}>{note}</T> : null}
      </View>
    </View>
  );
}

function Highlight({ label, b, pages }: { label: string; b: Book; pages?: boolean }) {
  return (
    <Pressable onPress={() => openBook(b)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: space.lg }}>
      <SpineMini b={b} height={70} />
      <View style={{ flex: 1 }}>
        <T v="meta" style={{ fontSize: 10, marginBottom: 4 }}>{label}</T>
        <BookTitle b={b} size={23} italic />
        {pages ? <T v="label" style={{ marginTop: 2 }}>{fmtInt(b.pages!)} pagini</T> : b.rating ? <View style={{ marginTop: 6 }}><Stars value={b.rating} size={12} /></View> : null}
      </View>
    </Pressable>
  );
}

/* ---------- Calendar ---------- */

function Calendar({ d, year, month, today, weekStartsOn }: { d: ReadingData; year: number; month: number; today: LocalDate; weekStartsOn: 0 | 1 }) {
  const [ym, setYm] = useState(`${year}-${String(month).padStart(2, '0')}`);
  const [sel, setSel] = useState<LocalDate | null>(null);
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const n = daysInMonth(y, m);
  const pages = pagesByDay(d, monthPeriod(ym));
  const thoughtDays = new Set(d.thoughts.filter((t) => t.date.startsWith(ym)).map((t) => t.date));
  const lead = (weekday(first) - weekStartsOn + 7) % 7;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const names = weekStartsOn === 1 ? [...WD.slice(1), WD[0]] : WD;
  const move = (dir: number) => { const dt = new Date(Date.UTC(y, m - 1 + dir, 1)); setYm(dt.toISOString().slice(0, 7)); };
  const det = sel ? dayDetail(d, sel) : null;
  return (
    <View>
      <View style={s.nav}>
        <Pressable onPress={() => move(-1)} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><ChevronLeft size={18} color={colors.muted} strokeWidth={1.5} /></Pressable>
        <T v="body" style={{ flex: 1, textAlign: 'center' }}>{monthName(m)} {y}</T>
        <Pressable onPress={() => move(1)} accessibilityRole="button" accessibilityLabel="Luna următoare" style={kitStyles.iconBtn}><ChevronRight size={18} color={colors.muted} strokeWidth={1.5} /></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>{names.map((x, i) => <T key={i} v="meta" style={{ flex: 1, textAlign: 'center', fontSize: 10 }}>{x}</T>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((c, i) => {
            const p = c ? pages.get(c) ?? 0 : 0;
            const has = p > 0 || (c ? thoughtDays.has(c) : false);
            return (
              <Pressable key={i} disabled={!c} onPress={() => c && setSel(c)} style={s.calCell} accessibilityRole="button" accessibilityLabel={c ? `${Number(c.slice(8))}: ${p ? `${p} pagini` : 'fără lectură'}` : undefined}>
                {c ? (
                  <View style={[s.calDot, p ? { backgroundColor: READ_ACCENT } : null, c === today && { borderWidth: 1.2, borderColor: colors.ink }]}>
                    <T v="label" style={{ fontSize: 12, color: p ? colors.onPrimary : c > today ? colors.faint : colors.ink }}>{Number(c.slice(8))}</T>
                  </View>
                ) : null}
                {c && !p && has ? <View style={s.tdot} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      {sel && det ? (
        <BottomSheet title={longDate(sel)} onClose={() => setSel(null)}>
          {det.books.length ? det.books.map((x) => (
            <View key={x.book!.id} style={kitStyles.row}>
              <View style={{ flex: 1 }}><BookTitle b={x.book!} size={17} /></View>
              <T v="label">{x.pages} p.{x.minutes ? ` · ${fmtMinutes(x.minutes)}` : ''}</T>
            </View>
          )) : <T v="label">Nicio sesiune de lectură în această zi.</T>}
          {det.books.length > 1 ? <T v="label" style={{ marginTop: space.sm }}>Total: {det.pages} pagini{det.minutes ? ` · ${fmtMinutes(det.minutes)}` : ''}</T> : null}
          {det.thoughts.length ? (
            <>
              <T v="meta" style={{ marginTop: space.lg }}>Idei salvate</T>
              {det.thoughts.map((t) => <T key={t.id} style={{ fontFamily: fonts.serif, ...lining, fontSize: 17, color: colors.ink, marginTop: space.sm }}>{t.type === 'quote' ? `„${t.text}”` : t.text}</T>)}
            </>
          ) : null}
        </BottomSheet>
      ) : null}
    </View>
  );
}

/* ---------- Istoricul sesiunilor ---------- */

function Sessions({ d, period }: { d: ReadingData; period: Period }) {
  const store = useStore();
  const [edit, setEdit] = useState<ReadingSession | null>(null);
  const [limit, setLimit] = useState(12);
  const list = d.sessions.filter((x) => x.date >= period.from && x.date <= period.to).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  return (
    <View>
      <T style={s.h}>Sesiuni</T>
      {list.slice(0, limit).map((x) => {
        const b = d.books.find((bk) => bk.id === x.bookId);
        return (
          <Pressable key={x.id} onPress={() => setEdit(x)} accessibilityRole="button" style={kitStyles.row}>
            <T v="label" style={{ width: 70, fontSize: 12 }}>{longDate(x.date).replace(/ \d{4}$/, '')}</T>
            <T style={{ flex: 1, fontFamily: fonts.serif, ...lining, fontSize: 16, color: colors.ink }} numberOfLines={1}>{b?.title ?? '—'}</T>
            <T v="label">{x.toPage - x.fromPage} p.{x.minutes ? ` · ${x.minutes} min` : ''}</T>
          </Pressable>
        );
      })}
      {!list.length ? <T v="label">Nicio sesiune în această perioadă. Folosește „Log progress” din Reading.</T> : null}
      {list.length > limit ? <Pressable onPress={() => setLimit((n) => n + 20)} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>Mai multe ›</T></Pressable> : null}
      {edit ? <SessionSheet s0={edit} onClose={() => setEdit(null)} onSave={(c) => updateSession(store, edit, c)} onDelete={() => deleteSession(store, edit)} /> : null}
    </View>
  );
}

function SessionSheet({ s0, onClose, onSave, onDelete }: { s0: ReadingSession; onClose: () => void; onSave: (c: { fromPage: number; toPage: number; minutes: number | null; date: LocalDate }) => Promise<void>; onDelete: () => Promise<unknown> }) {
  const [from, setFrom] = useState(String(s0.fromPage));
  const [to, setTo] = useState(String(s0.toPage));
  const [min, setMin] = useState(s0.minutes ? String(s0.minutes) : '');
  const [date, setDate] = useState<LocalDate | null>(s0.date);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const f = num(from), t = num(to), m = num(min);
    if (f == null || t == null || Number.isNaN(f) || Number.isNaN(t) || Number.isNaN(m as number)) return setErr('Verifică paginile și minutele.');
    try { await onSave({ fromPage: f, toPage: t, minutes: m, date: date ?? s0.date }); onClose(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <BottomSheet title="Corectează sesiunea" onClose={onClose} footer={
      <View style={{ gap: space.sm }}>
        <Button label="Salvează" onPress={save} />
        <Button label="Șterge sesiunea" variant="danger" onPress={async () => { await onDelete(); onClose(); }} />
      </View>
    }>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}><Field label="De la pagina"><Input value={from} onChangeText={setFrom} keyboardType="number-pad" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Până la pagina"><Input value={to} onChangeText={setTo} keyboardType="number-pad" /></Field></View>
      </View>
      <Field label="Minute (opțional)"><Input value={min} onChangeText={setMin} keyboardType="number-pad" /></Field>
      <Field label="Data"><DateField label="Data" value={date} onChange={setDate} defaultDate={s0.date} emptyLabel="—" /></Field>
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }}>{err}</T> : null}
      <T v="label" style={{ marginTop: space.sm, fontSize: 12 }}>Statisticile se recalculează imediat.</T>
    </BottomSheet>
  );
}

/* ---------- Reading challenge și A year of reading ---------- */

function ChallengeCard({ d, year, today }: { d: ReadingData; year: number; today: LocalDate }) {
  const store = useStore();
  const [edit, setEdit] = useState(false);
  const c = challengeProgress(d, year, today);
  const isPast = year < Number(today.slice(0, 4));
  return (
    <View>
      <T style={s.h}>Reading challenge</T>
      <View style={{ backgroundColor: paper.sage, borderRadius: radius.lg, padding: space.lg + 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
          <ThinRing fraction={c.fraction} size={112}>
            <T style={{ fontFamily: fonts.serif, ...lining, fontSize: 34, lineHeight: 38, color: colors.ink }}>{c.books}</T>
            {c.goal ? <T v="label" style={{ fontSize: 12 }}>din {c.goal}</T> : null}
          </ThinRing>
          <View style={{ flex: 1 }}>
            <T v="meta" style={{ marginBottom: 4 }}>{year}</T>
            <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 22, lineHeight: 26, color: colors.ink }}>{booksCount(c.books)} {c.books === 1 ? 'terminată' : 'terminate'}{c.goal ? ` din ${c.goal}` : ''}</T>
            {c.goal ? (
              <>
                <T v="label" style={{ marginTop: 4 }}>{c.percent}% · {c.remaining ? `${c.remaining} ${c.remaining === 1 ? 'rămasă' : 'rămase'}` : c.books > c.goal ? `depășit cu ${c.books - c.goal} ✓` : 'obiectiv atins ✓'}</T>
                {c.perMonth ? <T v="label">~{String(c.perMonth).replace('.', ',')} pe lună până la final de an</T> : null}
              </>
            ) : <T v="label" style={{ marginTop: 4 }}>{isPast ? 'Fără obiectiv în acest an.' : 'Niciun obiectiv setat — e în regulă și așa.'}</T>}
          </View>
        </View>
        {c.pagesGoal ? (
          <View style={{ marginTop: space.lg }}>
            <ProgressBar value={c.pagesFraction} color={READ_ACCENT} height={4} label="Progres pagini" />
            <T v="label" style={{ marginTop: 6 }}>{fmtInt(c.pages)} / {fmtInt(c.pagesGoal)} pagini</T>
          </View>
        ) : null}
        <Pressable onPress={() => setEdit(true)} accessibilityRole="button" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.sm, marginBottom: -space.sm }}>
          <Pencil size={14} color={colors.ink} strokeWidth={1.5} /><T v="label" style={{ color: colors.ink, fontFamily: fonts.sansMedium }}>{c.goal ? 'Modifică obiectivul' : 'Setează un obiectiv'}</T>
        </Pressable>
      </View>
      {edit ? <ChallengeSheet d={d} year={year} onClose={() => setEdit(false)} onSave={(ch) => saveYear(store, d, year, ch)} /> : null}
    </View>
  );
}

function YearOfReading({ d, year }: { d: ReadingData; year: number }) {
  const books = stats(d, yearPeriod(year)).finished;
  const planned = (yearRecord(d, year)?.plannedBookIds ?? []).map((id) => d.books.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b);
  return (
    <View style={{ marginTop: space.xxxl, paddingTop: space.xl, borderTopWidth: hairline, borderTopColor: colors.divider }}>
      <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 28, lineHeight: 34, color: colors.ink }}>A year of reading.</T>
      <T v="label">More pages, new perspectives. · {year}</T>

      {planned.length ? (
        <>
          <T style={s.h}>Planificate pentru {year}</T>
          {planned.map((b) => (
            <Pressable key={b.id} onPress={() => router.push({ pathname: '/reading/book/[id]', params: { id: b.id } })} style={s.yearRow} accessibilityRole="button">
              <T style={{ width: 18, color: b.status === 'finished' ? READ_ACCENT : colors.faint }}>{b.status === 'finished' ? '✓' : '○'}</T>
              <View style={{ flex: 1 }}><BookTitle b={b} size={17} /></View>
            </Pressable>
          ))}
        </>
      ) : null}

      <T style={s.h}>The books of the year</T>
      {books.length ? books.map((b, i) => (
        <Pressable key={b.id} onPress={() => router.push({ pathname: '/reading/book/[id]', params: { id: b.id } })} style={s.yearRow} accessibilityRole="button">
          <T style={{ fontFamily: fonts.serif, ...lining, fontSize: 18, color: colors.faint, width: 28 }}>{i + 1}</T>
          <View style={{ flex: 1 }}><BookTitle b={b} size={18} /></View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            {b.rating ? <Stars value={b.rating} size={10} /> : null}
            <T v="label" style={{ fontSize: 11 }}>{longDate(b.finishedOn!).replace(/ \d{4}$/, '')}</T>
          </View>
        </Pressable>
      )) : <T v="label">Cărțile pe care le termini în {year} vor apărea aici.</T>}
      {books.length ? (
        <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}>
          <Button label={`A year between pages · ${year}`} variant="ghost" onPress={() => router.push({ pathname: '/reading/year/[year]', params: { year: String(year) } })} />
        </View>
      ) : null}
    </View>
  );
}

function ChallengeSheet({ d, year, onClose, onSave }: { d: ReadingData; year: number; onClose: () => void; onSave: (c: { booksGoal: number | null; pagesGoal: number | null; plannedBookIds: string[] }) => Promise<void> }) {
  const rec = d.years.find((y) => y.year === year);
  const [books, setBooks] = useState(rec?.booksGoal ? String(rec.booksGoal) : '');
  const [pages, setPages] = useState(rec?.pagesGoal ? String(rec.pagesGoal) : '');
  const [planned, setPlanned] = useState<string[]>(rec?.plannedBookIds ?? []);
  const [err, setErr] = useState<string | null>(null);
  const candidates = d.books.filter((b) => b.status !== 'finished' || (b.finishedOn ?? '').startsWith(String(year)) || planned.includes(b.id)).sort((a, b) => a.title.localeCompare(b.title, 'ro'));
  return (
    <BottomSheet title={`A year of reading · ${year}`} onClose={onClose} footer={<Button label="Salvează" onPress={async () => {
      const bg = num(books), pg = num(pages);
      if (Number.isNaN(bg as number) || Number.isNaN(pg as number)) return setErr('Scrie numere întregi.');
      try { await onSave({ booksGoal: bg, pagesGoal: pg, plannedBookIds: planned }); onClose(); } catch (e) { setErr((e as Error).message); }
    }} />}>
      <Field label="Câte cărți vreau să citesc" error={err}><Input value={books} onChangeText={setBooks} keyboardType="number-pad" placeholder="ex. 12" autoFocus /></Field>
      <Field label="Obiectiv de pagini (opțional)"><Input value={pages} onChangeText={setPages} keyboardType="number-pad" placeholder="ex. 4000" /></Field>
      <T v="meta" style={{ marginTop: space.lg, marginBottom: space.sm }}>Cărți pe care vreau să le citesc anul acesta (opțional)</T>
      {candidates.map((b) => {
        const on = planned.includes(b.id);
        return (
          <Pressable key={b.id} onPress={() => setPlanned((x) => (on ? x.filter((y) => y !== b.id) : [...x, b.id]))} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={kitStyles.row}>
            <T style={{ width: 20, color: on ? READ_ACCENT : colors.faint }}>{on ? '✓' : '○'}</T>
            <View style={{ flex: 1 }}><BookTitle b={b} size={16} /></View>
          </Pressable>
        );
      })}
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Lasă gol câmpul de cărți ca să nu ai un obiectiv. Se poate schimba oricând.</T>
    </BottomSheet>
  );
}

/* ---------- Setări ---------- */

function Settings({ d }: { d: ReadingData }) {
  const store = useStore();
  const habits = useCollection('habits').filter((h) => !h.deletedAt && !h.archived);
  const linkedHabit = habits.find((h) => ritualOf(h, d.settings) === 'reading');
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const r = d.settings?.reminder ?? { time: null, weekdays: [] };
  const run = async (c: Parameters<typeof saveSettings>[2], ok?: string) => { try { await saveSettings(store, d, c); if (ok) setMsg(ok); } catch (e) { setMsg((e as Error).message); } };
  return (
    <View style={{ marginTop: space.xxxl, paddingTop: space.lg, borderTopWidth: hairline, borderTopColor: colors.divider }}>
      <Pressable onPress={() => setOpen((x) => !x)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
        <T v="label" style={{ color: colors.ink }}>Setări Reading Room {open ? '▴' : '▾'}</T>
      </Pressable>
      {open ? (
        <View>
          <View style={kitStyles.row}>
            <View style={{ flex: 1 }}><T v="body">Arată pe Today</T><T v="label" style={{ fontSize: 12 }}>Cartea de acum, discret, cu „Log”.</T></View>
            <Switch value={d.settings?.showOnToday !== false} onValueChange={(v) => run({ showOnToday: v })} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Arată pe Today" />
          </View>
          <T v="meta" style={{ marginTop: space.lg }}>Memento (complet opțional)</T>
          <TimeField label="Ora" value={r.time} onChange={(v) => run({ reminder: { ...r, time: v } }, v ? 'Memento setat. Nu apare în zilele în care ai citit deja.' : 'Memento oprit.')} />
          {r.time ? (
            <Field label="Zilele (niciuna aleasă = în fiecare zi)">
              <Chips>{[1, 2, 3, 4, 5, 6, 0].map((wd) => <Chip key={wd} small label={['Dum', 'Lun', 'Mar', 'Mie', 'Joi', 'Vin', 'Sâm'][wd]} selected={r.weekdays.includes(wd)} onPress={() => run({ reminder: { ...r, weekdays: r.weekdays.includes(wd) ? r.weekdays.filter((x) => x !== wd) : [...r.weekdays, wd] } })} />)}</Chips>
            </Field>
          ) : null}
          <T v="meta" style={{ marginTop: space.lg }}>Obicei legat (opțional)</T>
          <T v="label" style={{ fontSize: 12 }}>Când notezi o sesiune, obiceiul ales se bifează (sau primește minutele/paginile).</T>
          <Chips>
            <Chip small label="Niciunul" selected={!linkedHabit} onPress={() => { if (linkedHabit) void linkHabit(store, linkedHabit, null); }} />
            {habits.map((h) => <Chip key={h.id} small label={h.title} selected={linkedHabit?.id === h.id} onPress={() => run({ habitId: h.id }, `Lectura e legată de „${h.title}”.`)} />)}
          </Chips>
          {!habits.length ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Nu ai încă obiceiuri — le creezi din My habits.</T> : null}
          {msg ? <StatusNote>{msg}</StatusNote> : null}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', marginVertical: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', minHeight: 96, borderRadius: radius.md, padding: space.md + 2, justifyContent: 'space-between', gap: space.sm },
  editorial: { backgroundColor: paper.cream, borderWidth: hairline, borderColor: paper.edge, borderRadius: radius.lg, paddingHorizontal: space.lg, marginTop: space.lg },
  h: { fontFamily: fonts.serifItalic, ...lining, fontSize: 21, color: colors.ink, marginTop: space.xxl, marginBottom: space.md },
  calCell: { flex: 1, alignItems: 'center', paddingVertical: 3, minHeight: 42 },
  calDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tdot: { width: 4, height: 4, borderRadius: 2, backgroundColor: READ_ACCENT, marginTop: 1 },
  yearRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
