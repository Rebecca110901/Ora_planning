/**
 * A year between pages. — retrospectiva anului, calculată din datele reale, păstrată pentru fiecare an.
 * Cartea favorită a anului se poate alege manual.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import { saveYear, yearInBooks } from '@/domain/reading';
import { toLocalDate } from '@/domain/time';
import { Screen, T } from '@/ui/components';
import { longDate, monthName } from '@/ui/format';
import { BackButton, BottomSheet, kitStyles } from '@/ui/kit';
import { BookTitle, fmtInt, fmtMinutes, READ_ACCENT, Stars, useReadingData } from '@/ui/readingUi';
import { colors, fonts, hairline, lining, space } from '@/ui/theme';

export default function YearInBooks() {
  const { year: y } = useLocalSearchParams<{ year: string }>();
  const year = Number(y) || new Date().getFullYear();
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const d = useReadingData();
  const r = yearInBooks(d, year, today);
  const [pick, setPick] = useState(false);
  const ongoing = year >= Number(today.slice(0, 4));

  return (
    <Screen>
      <BackButton fallback="/reading" />
      <T v="meta" style={{ color: READ_ACCENT }}>Your year in books · {year}</T>
      <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 44, lineHeight: 50, color: colors.ink, marginTop: space.sm }} accessibilityRole="header">A year between pages.</T>
      {ongoing ? <T v="label" style={{ marginTop: space.sm }}>Anul e încă în desfășurare — retrospectiva se completează pe măsură ce citești.</T> : null}

      {!r.finishedCount && !r.pages ? (
        <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 20, color: colors.muted, marginTop: space.xxl }}>Încă nicio carte terminată și nicio sesiune în {year}.</T>
      ) : (
        <>
          <View style={s.big}>
            <Big value={String(r.finishedCount)} label={r.finishedCount === 1 ? 'carte' : 'cărți'} />
            <Big value={fmtInt(r.pages)} label="pagini" />
          </View>
          <View style={s.grid}>
            <Small value={r.minutes ? fmtMinutes(r.minutes) : '—'} label="timp de lectură" />
            <Small value={String(r.activeDays)} label="zile active" />
            <Small value={String(r.thoughts)} label="idei salvate" />
            <Small value={r.avgRating != null ? `${r.avgRating} ★` : '—'} label="rating mediu" />
            <Small value={r.genres[0]?.genre ?? '—'} label="genul preferat" />
            <Small value={r.bestMonth ? monthName(Number(r.bestMonth.slice(5))) : '—'} label="luna cu cele mai multe pagini" />
          </View>

          <T style={s.h}>Cartea anului</T>
          {r.favorite ? (
            <View>
              <BookTitle b={r.favorite} size={26} />
              <T v="label" style={{ fontSize: 12, marginTop: 4 }}>{r.favoriteIsManual ? 'aleasă de tine' : 'după favorite și rating'}</T>
            </View>
          ) : <T v="label">—</T>}
          {r.finished.length ? <Pressable onPress={() => setPick(true)} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>Alege altă carte a anului</T></Pressable> : null}

          {r.longest ? (
            <>
              <T style={s.h}>Cea mai lungă</T>
              <BookTitle b={r.longest} size={20} />
              <T v="label">{r.longest.pages} pagini</T>
            </>
          ) : null}

          <T style={s.h}>A year of reading</T>
          <T v="body">{r.challenge.goal ? `${r.challenge.books} din ${r.challenge.goal} cărți · ${r.challenge.percent}%${r.challenge.books >= r.challenge.goal ? ' — obiectiv atins ✓' : ''}` : `${r.challenge.books} cărți, fără obiectiv setat.`}</T>
          {r.challenge.pagesGoal ? <T v="label">{fmtInt(r.challenge.pages)} din {fmtInt(r.challenge.pagesGoal)} pagini</T> : null}

          {r.picks.length ? (
            <>
              <T style={s.h}>Rânduri care au rămas</T>
              {r.picks.map((t) => {
                const b = t.bookId ? d.books.find((x) => x.id === t.bookId) : null;
                return (
                  <View key={t.id} style={s.quote}>
                    <T style={{ fontFamily: t.type === 'quote' ? fonts.serifItalic : fonts.serif, fontSize: 20, lineHeight: 27, color: colors.ink }}>{t.type === 'quote' ? `„${t.text}”` : t.text}</T>
                    {b || t.author ? <T v="label" style={{ marginTop: space.sm }}>{[b?.title, t.author].filter(Boolean).join(' · ')}</T> : null}
                  </View>
                );
              })}
            </>
          ) : null}

          <T style={s.h}>Cărțile anului</T>
          {r.finished.map((b, i) => (
            <Pressable key={b.id} onPress={() => router.push({ pathname: '/reading/book/[id]', params: { id: b.id } })} accessibilityRole="button" style={s.row}>
              <T style={{ fontFamily: fonts.serif, ...lining, fontSize: 18, color: colors.faint, width: 28 }}>{i + 1}</T>
              <View style={{ flex: 1 }}><BookTitle b={b} size={18} /></View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                {b.rating ? <Stars value={b.rating} size={10} /> : null}
                <T v="label" style={{ fontSize: 11 }}>{longDate(b.finishedOn!).replace(/ \d{4}$/, '')}</T>
              </View>
            </Pressable>
          ))}
        </>
      )}
      <T style={{ fontFamily: fonts.serifItalic, ...lining, fontSize: 17, color: colors.muted, marginTop: space.xxxl, textAlign: 'center' }}>Not how many books I’ve read, but how much they’ve become a part of me.</T>

      {pick ? (
        <BottomSheet title={`Cartea anului ${year}`} onClose={() => setPick(false)}>
          <Pressable onPress={async () => { await saveYear(store, d, year, { favoriteBookId: null }); setPick(false); }} style={kitStyles.row} accessibilityRole="button"><T v="label">Automat (după favorite și rating)</T></Pressable>
          {r.finished.map((b) => (
            <Pressable key={b.id} onPress={async () => { await saveYear(store, d, year, { favoriteBookId: b.id }); setPick(false); }} style={kitStyles.row} accessibilityRole="button">
              <View style={{ flex: 1 }}><BookTitle b={b} size={17} /></View>
              {r.favorite?.id === b.id ? <T style={{ color: READ_ACCENT }}>✓</T> : null}
            </Pressable>
          ))}
        </BottomSheet>
      ) : null}
    </Screen>
  );
}

function Big({ value, label }: { value: string; label: string }) {
  return <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.serif, ...lining, fontSize: 56, lineHeight: 62, color: colors.ink }}>{value}</T><T v="meta">{label}</T></View>;
}
function Small({ value, label }: { value: string; label: string }) {
  return <View style={{ width: '50%', paddingVertical: space.md, paddingRight: space.md }}><T style={{ fontFamily: fonts.serif, ...lining, fontSize: 22, color: colors.ink }} numberOfLines={1}>{value}</T><T v="label" style={{ fontSize: 12 }}>{label}</T></View>;
}

const s = StyleSheet.create({
  big: { flexDirection: 'row', marginTop: space.xxl, paddingBottom: space.lg, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: hairline, borderBottomColor: colors.divider },
  h: { fontFamily: fonts.serifItalic, ...lining, fontSize: 24, color: colors.ink, marginTop: space.xxl, marginBottom: space.sm },
  quote: { paddingVertical: space.lg, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
