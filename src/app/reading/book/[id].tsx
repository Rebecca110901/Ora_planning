/**
 * Pagina unei cărți: detalii, progres, sesiuni, idei, rating și impresie.
 * Editare, schimbare de status, marcaje și ștergere — oricând.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import { bookProgress, bookSessions, deleteBook, PRIORITY_LABEL, setStatus, STATUS_LABEL, STATUS_RO, toggleFlag, toggleThoughtFavorite } from '@/domain/reading';
import { toLocalDate } from '@/domain/time';
import type { BookStatus, Thought } from '@/domain/types';
import { Button, Screen, StatusNote, T } from '@/ui/components';
import { fmtMoney } from '@/domain/finance';
import { longDate } from '@/ui/format';
import { BackButton, Chip, Chips, kitStyles, ProgressBar } from '@/ui/kit';
import { BookForm, fmtMinutes, LogProgressSheet, READ_ACCENT, Stars, ThoughtItem, ThoughtSheet, useReadingData } from '@/ui/readingUi';
import { colors, fonts, hairline, lining, space } from '@/ui/theme';

export default function BookPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const d = useReadingData();
  const b = d.books.find((x) => x.id === id);
  const [edit, setEdit] = useState(false);
  const [log, setLog] = useState(false);
  const [thought, setThought] = useState<Thought | 'new' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!b) return <Screen><BackButton fallback="/reading" /><T v="body">Cartea nu mai există.</T></Screen>;
  const p = bookProgress(b, d.sessions);
  const sessions = bookSessions(d, b.id);
  const thoughts = d.thoughts.filter((t) => t.bookId === b.id).sort((a, c) => (a.page ?? 99999) - (c.page ?? 99999) || a.date.localeCompare(c.date));
  const pagesRead = sessions.reduce((n, s) => n + (s.toPage - s.fromPage), 0);
  const minutes = sessions.reduce((n, s) => n + (s.minutes ?? 0), 0);
  const yn = (v: boolean | null | undefined) => (v == null ? null : v ? 'da' : 'nu');
  const details = [
    ['Gen', b.genre], ['Pagini', b.pages ? String(b.pages) : null], ['Începută', b.startedOn ? longDate(b.startedOn) : null],
    ['Terminată', b.status === 'finished' && b.finishedOn ? longDate(b.finishedOn) : b.status === 'dnf' && b.finishedOn ? `lăsată pe ${longDate(b.finishedOn)}` : null],
    ['Prioritate', b.status === 'want' && b.priority ? PRIORITY_LABEL[b.priority] : null], ['Plănuită pentru', b.plannedYear ? String(b.plannedYear) : null],
    ['De ce', b.why], ['Recomandată de', b.recommendedBy], ['Preț estimativ', b.priceMinor ? fmtMoney(b.priceMinor, 'RON') : null], ['O am deja', yn(b.owned)],
    ['Aș recomanda-o', yn(b.wouldRecommend)], ['Aș reciti-o', yn(b.wouldReread)], ['M-a marcat', yn(b.impactful)],
  ].filter((x): x is [string, string] => !!x[1]);

  return (
    <Screen>
      <BackButton fallback="/reading" />
      <T v="meta" style={{ color: READ_ACCENT }}>{STATUS_LABEL[b.status]}{b.favorite ? ' · ★ favorite' : ''}{b.toBuy ? ' · to buy' : ''}</T>
      <T style={{ fontFamily: fonts.serif, ...lining, fontSize: 38, lineHeight: 44, color: colors.ink, marginTop: space.sm }} accessibilityRole="header">{b.title}</T>
      {b.author ? <T v="body" style={{ color: colors.muted, marginTop: 4 }}>{b.author}</T> : null}
      {b.rating ? <View style={{ marginTop: space.md }}><Stars value={b.rating} size={16} /></View> : null}
      {b.impression ? <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 20, lineHeight: 28, color: colors.ink, marginTop: space.lg }}>„{b.impression}”</T> : null}

      {b.status !== 'want' ? (
        <View style={{ marginTop: space.xl }}>
          <ProgressBar value={p.fraction} color={READ_ACCENT} height={3} label="Progres" />
          <T v="label" style={{ marginTop: space.sm }}>
            {p.total ? `p. ${p.page} / ${p.total} · ${p.percent}%${p.remaining ? ` · ${p.remaining} rămase` : ''}` : `p. ${p.page}`}
            {pagesRead ? ` · ${pagesRead} pagini înregistrate${minutes ? ` în ${fmtMinutes(minutes)}` : ''}` : ''}
          </T>
        </View>
      ) : null}

      <View style={kitStyles.actions}>
        {b.status === 'reading' || b.status === 'want' || b.status === 'on_hold' ? <Button label="Log progress" onPress={() => setLog(true)} /> : null}
        <Button label="Save a thought" variant="ghost" onPress={() => setThought('new')} />
      </View>

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Status</T>
      <Chips>{(Object.keys(STATUS_RO) as BookStatus[]).map((st) => <Chip key={st} small label={STATUS_RO[st]} selected={b.status === st} onPress={() => setStatus(store, b, st, today).then(() => setMsg(`Status: ${STATUS_RO[st]}.`))} />)}</Chips>
      <View style={{ marginTop: space.sm }}><Chips>
        <Chip small label={b.favorite ? '★ Favorită' : '☆ Favorită'} selected={!!b.favorite} onPress={() => toggleFlag(store, b, 'favorite')} />
        <Chip small label="To buy" selected={!!b.toBuy} onPress={() => toggleFlag(store, b, 'toBuy')} />
      </Chips></View>

      {details.length ? (
        <View style={{ marginTop: space.xl }}>
          {details.map(([k, v]) => (
            <View key={k} style={s.detail}><T v="label" style={{ width: 130 }}>{k}</T><T v="body" style={{ flex: 1 }}>{v}</T></View>
          ))}
          {b.buyLink ? <Pressable onPress={() => Linking.openURL(/^https?:\/\//.test(b.buyLink!) ? b.buyLink! : `https://${b.buyLink}`)} accessibilityRole="link" style={s.detail}><T v="label" style={{ width: 130 }}>Link</T><T v="body" style={{ flex: 1, textDecorationLine: 'underline' }} numberOfLines={1}>{b.buyLink}</T></Pressable> : null}
        </View>
      ) : null}

      <T style={s.h}>Thoughts</T>
      {thoughts.length ? thoughts.map((t) => <ThoughtItem key={t.id} t={t} d={d} onPress={() => setThought(t)} onFavorite={() => toggleThoughtFavorite(store, t)} />)
        : <T v="label">Nicio însemnare din această carte încă.</T>}

      <T style={s.h}>Sesiuni</T>
      {sessions.length ? sessions.map((x) => (
        <View key={x.id} style={kitStyles.row}>
          <T v="label" style={{ flex: 1 }}>{longDate(x.date)}</T>
          <T v="label">p. {x.fromPage}–{x.toPage} · {x.toPage - x.fromPage} p.{x.minutes ? ` · ${x.minutes} min` : ''}</T>
        </View>
      )) : <T v="label">{b.status === 'finished' ? 'Nicio sesiune înregistrată — e în regulă pentru cărțile citite înainte.' : 'Încă nicio sesiune.'}</T>}
      {sessions.length ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Corectezi o sesiune din Journey › Sesiuni.</T> : null}

      <View style={[kitStyles.actions, { marginTop: space.xxl }]}>
        <Button label="Editează" variant="ghost" onPress={() => setEdit(true)} />
        {!confirm ? <Button label="Șterge cartea" variant="ghost" onPress={() => setConfirm(true)} /> : null}
      </View>
      {confirm ? (
        <View style={kitStyles.box}>
          <T v="label" style={{ color: colors.ink }}>Ștergi „{b.title}”? Sesiunile ei dispar din statistici; ideile salvate rămân în Thoughts.</T>
          <View style={kitStyles.actions}>
            <Button label="Da, șterge" variant="danger" onPress={async () => { await deleteBook(store, d, b); router.back(); }} />
            <Button label="Renunță" variant="ghost" onPress={() => setConfirm(false)} />
          </View>
        </View>
      ) : null}
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {edit ? <BookForm book={b} onClose={() => setEdit(false)} onSaved={() => setMsg('Salvat.')} /> : null}
      {log ? <LogProgressSheet d={d} book={b} onClose={() => setLog(false)} onDone={setMsg} /> : null}
      {thought ? <ThoughtSheet d={d} thought={thought === 'new' ? undefined : thought} bookId={b.id} onClose={() => setThought(null)} onSaved={setMsg} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  h: { fontFamily: fonts.serifItalic, ...lining, fontSize: 22, color: colors.ink, marginTop: space.xxl, marginBottom: space.xs },
  detail: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
