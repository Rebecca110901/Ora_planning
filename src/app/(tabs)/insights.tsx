/**
 * Insights: „Your weekly rhythm”, „Your monthly journal”, „The story of your year”.
 * Doar cifre calculate din datele reale (domain/insightsStory.ts); ciclul nu intră aici.
 */
import { router, type Href } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { periodRange, previousRange, shiftRange, type PeriodKind, type Range } from '@/domain/insights';
import { chapters, comparison, dayFacts, moments, STORY_INSTRUCTION, storySummary, totals, yearMoments, type StoryData, type Totals } from '@/domain/insightsStory';
import { toLocalDate } from '@/domain/time';
import { EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { Donut, Legend } from '@/ui/financeUi';
import { monthName, parts, rangeLabel } from '@/ui/format';
import { InsightDetails } from '@/ui/insightsDetails';
import { Banner, Card, ChapterGrid, ConsistencyBars, ConsistencyLine, DailyBars, Empty, HabitTable, keyLook, MiloNote, MomentList, MonthHeat, PeriodNav, StatGrid, WeekStrip, type StatItem } from '@/ui/insightsStory';
import { hours, useInsightData } from '@/ui/insightsUi';
import { fmtInt, useReadingData } from '@/ui/readingUi';
import { SEASON_TINT, seasonOf, SeasonScene, YearTree, type Season } from '@/ui/seasonArt';
import { colors, hairline, pastel, space } from '@/ui/theme';
import { Segmented } from '@/ui/wellnessUi';

type Kind = 'week' | 'month' | 'year';
const TITLE: Record<Kind, string> = { week: 'Your weekly rhythm.', month: 'Your monthly journal.', year: 'The story of your year.' };
const BEFORE: Record<Kind, [string, string]> = { week: ['săpt. dinainte', 'acum o săpt.'], month: ['luna dinainte', 'acum o lună'], year: ['anul dinainte', 'acum un an'] };
const LINES: Record<Season, string[]> = {
  winter: ['Și zilele liniștite fac parte din drum.', 'Încet e tot înainte.', 'Odihna e și ea un pas.'],
  spring: ['Ce îngrijești puțin câte puțin înflorește.', 'Un început mic e tot un început.', 'Lasă loc pentru ce crește.'],
  summer: ['Ține ritmul care îți face bine.', 'Bucură-te și de drum, nu doar de listă.', 'Zilele simple contează.'],
  autumn: ['Adună ce a mers, lasă restul să cadă.', 'Ce repeți cu grijă prinde rădăcini.', 'Fă loc pentru ce contează.'],
};
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function InsightsScreen() {
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [kind, setKind] = useState<Kind>('week');
  const [range, setRange] = useState<Range>(() => periodRange('week', today, profile.weekStartsOn));
  const wso = profile.weekStartsOn;
  const isCurrent = today >= range.from && today <= range.to;
  const open = (k: Kind, anchor: string) => { setKind(k); setRange(periodRange(k, anchor, wso)); };
  // de pe o perioadă trecută se rămâne în ea: martie → anul lui martie
  const pick = (k: Kind) => open(k, isCurrent ? today : range.from);
  const p = parts(range.from);
  const title = kind === 'week' ? rangeLabel(range.from, range.to) : kind === 'month' ? `${cap(monthName(p.m))} ${p.y}` : String(p.y);
  const sub = isCurrent ? (kind === 'week' ? 'săptămâna aceasta' : kind === 'month' ? 'luna aceasta' : 'anul acesta') : kind === 'week' ? range.to.slice(0, 4) : undefined;
  return (
    <Screen key={kind}>
      <EditorialHeader compact small overline="Insights" title={TITLE[kind]} />
      <Segmented value={kind} onChange={pick} options={[{ value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]} />
      <PeriodNav title={title} sub={sub} canNext={!isCurrent} onShift={(dir) => setRange(shiftRange(kind, range, dir, wso))} />
      <Period key={range.from} kind={kind} range={range} today={today} onMonth={(from) => open('month', from)} />
    </Screen>
  );
}

function trend(cur: number | null, old: number | null | undefined, text: string, fmt: (n: number) => string = fmtInt): Pick<StatItem, 'sub' | 'trend'> | null {
  if (cur == null || old == null) return null;
  const diff = Math.round(cur - old);
  return diff ? { sub: `${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff))} față de ${text}`, trend: diff } : { sub: `la fel ca ${text}`, trend: 0 };
}

function Period({ kind, range, today, onMonth }: { kind: Kind; range: Range; today: string; onMonth: (from: string) => void }) {
  const store = useStore();
  const profile = useProfile();
  const prev = previousRange(kind, range, profile.weekStartsOn);
  const base = useInsightData(prev.from, range.to);
  const reading = useReadingData();
  const focusSessions = useCollection('focusSessions');
  const workouts = useCollection('workouts');
  const access = useCollection('permissions')[0]?.aiAccess;
  const [details, setDetails] = useState(false);
  const narrow = useWindowDimensions().width < 360;

  const s = useMemo(() => {
    const d: StoryData = { ...base, reading, focusSessions, workouts, log: store.history(100000) };
    const facts = dayFacts(d, prev.from, range.to, new Date());
    const t = totals(d, facts, range.from, range.to, today);
    const cmp = comparison(d, facts, range, prev, today);
    const year = Number(range.from.slice(0, 4));
    const chs = kind === 'year' ? chapters(d, facts, year, today) : [];
    const ms = kind === 'year' ? yearMoments(d, facts, year, today) : kind === 'month' ? moments(d, facts, range.from, range.to, today) : moments(d, facts, range.from, range.to, today, false);
    return { d, days: [...facts.values()].filter((f) => f.date >= range.from && f.date <= range.to), t, cmp, chs, ms, summary: storySummary(d, kind, range, t, cmp, ms, today, access, chs) };
  }, [base, reading, focusSessions, workouts, store, prev.from, prev.to, range, kind, today, access]);

  const { d, t, cmp } = s;
  const vs = BEFORE[kind][cmp?.partial ? 1 : 0];
  const old = cmp?.totals;
  const few = t.activeDays === 0;
  const month = kind === 'week' ? Number(range.to.slice(5, 7)) : Number(range.from.slice(5, 7));
  const season = seasonOf(month);
  const seed = kind === 'week' ? Math.floor(Date.parse(range.from) / 604800000) : month;
  const line = LINES[season][seed % 3];

  const stats: StatItem[] = [
    { label: 'activități finalizate', value: fmtInt(t.done), ...(trend(t.done, old?.done, vs) ?? { sub: t.planned ? `din ${fmtInt(t.planned)} programate` : 'nimic programat' }) },
    { label: 'timp înregistrat', value: t.recorded ? hours(t.recorded) : '—', ...(t.recorded && old?.recorded ? trend(t.recorded, old.recorded, vs, hours) : { sub: t.program ? `${hours(t.program)} din program` : 'încă nimic măsurat' }) },
    { label: 'consecvența obiceiurilor', value: t.consistency == null ? '—' : `${Math.round(t.consistency * 100)}%`, ...(trend(t.consistency == null ? null : t.consistency * 100, old?.consistency == null ? null : old.consistency * 100, vs, (n) => `${n} pp`) ?? { sub: t.consistency == null ? 'fără rezultate încă' : 'din zilele notate' }) },
    { label: 'pagini citite', value: fmtInt(t.pages), ...(trend(t.pages, old && (old.pages || t.pages) ? old.pages : null, vs) ?? (t.books ? { sub: `${t.books} ${t.books === 1 ? 'carte terminată' : 'cărți terminate'}` } : {})) },
    ...(kind === 'year' ? [
      { label: 'zile cu activitate', value: fmtInt(t.activeDays), sub: `din ${fmtInt(t.days)} ${today < range.to ? 'până azi' : ''}`.trim() },
      { label: t.books === 1 ? 'carte terminată' : 'cărți terminate', value: fmtInt(t.books), ...(trend(t.books, old && (old.books || t.books) ? old.books : null, vs) ?? {}) },
    ] : []),
  ];

  /** o perioadă încheiată fără nicio înregistrare: doar mesajul, fără carduri goale */
  const blank = few && today > range.to;

  return (
    <View>
      {kind === 'year'
        ? <Banner big tint="#F1F0E4" kicker="Retrospectivă" text={range.from.slice(0, 4)} art={<YearTree width={narrow ? 132 : 178} />} />
        : <Banner tint={SEASON_TINT[season]} kicker={kind === 'week' ? 'Săptămâna ta' : cap(monthName(month))} text={line} art={<SeasonScene season={season} width={narrow ? 124 : 158} />} />}

      {few ? <Card><Empty>{today < range.to ? 'Perioada abia începe. Cifrele apar pe măsură ce bifezi, citești sau notezi un obicei.' : 'Nicio înregistrare în perioada aceasta. Poate nu foloseai încă Ora sau a fost o pauză, și e în regulă.'}</Empty></Card> : <StatGrid items={stats} />}

      {kind === 'week' && !blank ? (
        <>
          <Card title="Your week" note="Timpul din calendar, pe categorii. Atinge o zi."><WeekStrip facts={s.days} cats={d.categories} today={today} /></Card>
          <Card title="Daily activity" note="Finalizate, din cele programate (contur).">{s.days.some((f) => f.done || f.planned) ? <DailyBars facts={s.days} today={today} /> : <Empty>Nicio sarcină în săptămâna aceasta.</Empty>}</Card>
          <Card title="Habit rhythm">{t.rows.length ? <HabitTable d={d} rows={t.rows} from={range.from} today={today} /> : <Empty>Niciun obicei urmărit în săptămâna aceasta.</Empty>}</Card>
          <MiloNote title="A little note from Milo" prefix={`insights:week:${range.from}`} summary={s.summary} instruction={STORY_INSTRUCTION.week} cta="Cere o notă" empty={few} emptyText="Aici apare nota lui Milo, după primele zile cu activitate." />
        </>
      ) : null}

      {kind === 'month' && !blank ? (
        <>
          <WhereTime t={t} d={d} />
          <Card title="Monthly activity" note="Activități finalizate și obiceiuri împlinite, zi de zi."><MonthHeat facts={s.days} weekStartsOn={profile.weekStartsOn} today={today} /></Card>
          <Card title="Habit consistency" note="Zile reușite din cele cu rezultat notat, după frecvența fiecăruia.">{t.rows.length ? <ConsistencyBars rows={t.rows} /> : <Empty>Niciun obicei urmărit în luna aceasta.</Empty>}</Card>
          <Card title="Monthly highlights">{s.ms.length ? <Moments items={s.ms} /> : <Empty>Încă niciun moment de păstrat. Aici apar obiectivele atinse, cărțile terminate, recordurile și seriile tale.</Empty>}</Card>
          <MiloNote title="A reflection from Milo" prefix={`insights:month:${range.from}`} summary={s.summary} instruction={STORY_INSTRUCTION.month} cta="Cere reflecția" empty={few} emptyText="Reflecția lunii apare aici, după primele zile cu activitate." />
        </>
      ) : null}

      {kind === 'year' && !blank ? (
        <>
          <Card title="Your consistency" note="Obiceiurile, lună de lună.">{s.chs.some((c) => c.consistency != null) ? <ConsistencyLine chs={s.chs} /> : <Empty>Linia se desenează după primele zile de obiceiuri notate.</Empty>}</Card>
          <T v="heading" accessibilityRole="header" style={{ marginTop: space.sm, marginBottom: 2 }}>Twelve little chapters</T>
          <T v="label" style={{ fontSize: 13, marginBottom: space.sm }}>Atinge o lună ca s-o recitești.</T>
          <View style={{ marginBottom: space.md }}><ChapterGrid chs={s.chs} onOpen={(c) => onMonth(c.from)} /></View>
          <Card title="Moments worth keeping">{s.ms.length ? <Moments items={s.ms} line /> : <Empty>Obiectivele atinse, proiectele încheiate, cărțile și recordurile anului se adună aici.</Empty>}</Card>
          <MiloNote letter title="A letter from Milo" prefix={`insights:year:${range.from}`} summary={s.summary} instruction={STORY_INSTRUCTION.year} cta="Cere scrisoarea" empty={few} emptyText="Scrisoarea anului se scrie după ce se adună câteva zile." />
        </>
      ) : null}

      <Pressable onPress={() => setDetails(!details)} accessibilityRole="button" accessibilityState={{ expanded: details }} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, borderTopWidth: hairline, borderBottomWidth: hairline, borderColor: colors.divider }}>
        <View style={{ flex: 1 }}>
          <T v="body">Detalii și rapoarte</T>
          <T v="label" style={{ fontSize: 13 }}>planificat vs. efectiv, amânări, bani, obiective</T>
        </View>
        {details ? <ChevronUp size={20} color={colors.ink} strokeWidth={1.5} /> : <ChevronDown size={20} color={colors.ink} strokeWidth={1.5} />}
      </Pressable>
      {details ? <InsightDetails d={base} range={range} prev={prev} kind={kind as PeriodKind} /> : null}
      <StatusNote>Toate cifrele vin din ce ai înregistrat în Ora. Datele despre ciclu nu apar aici.</StatusNote>
    </View>
  );
}

function Moments({ items, line }: { items: Parameters<typeof MomentList>[0]['items']; line?: boolean }) {
  const LIMIT = 6;
  const [all, setAll] = useState(false);
  // când sunt multe, întâi cele care cântăresc mai mult, tot în ordinea lor
  const rank = { goal: 0, project: 1, saving: 1, record: 2, streak: 3, book: 3, step: 4, day: 5, pages: 5 };
  const top = new Set([...items].sort((a, b) => rank[a.kind] - rank[b.kind] || b.date.localeCompare(a.date)).slice(0, LIMIT).map((m) => m.id));
  return (
    <>
      <MomentList items={all ? items : items.filter((m) => top.has(m.id))} line={line} onOpen={(h) => router.push(h as Href)} />
      {items.length > LIMIT ? <Pressable onPress={() => setAll(!all)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: space.sm }}><T v="label" style={{ color: colors.primary }}>{all ? 'Arată mai puține' : `Vezi toate (${items.length})`}</T></Pressable> : null}
    </>
  );
}

function WhereTime({ t, d }: { t: Totals; d: StoryData }) {
  const [mode, setMode] = useState<'program' | 'recorded'>('program');
  const narrow = useWindowDimensions().width < 360;
  const list = mode === 'program' ? t.programBy : t.recordedBy;
  const total = list.reduce((n, x) => n + x.minutes, 0);
  const rest = list.slice(5).reduce((n, x) => n + x.minutes, 0);
  const shown = [...list.slice(0, 5).map((x) => ({ ...keyLook(x.key, d.categories), minutes: x.minutes })), ...(rest ? [{ name: 'Altele', color: colors.faint, minutes: rest }] : [])].map((x) => ({ ...x, color: pastel(x.color, 0.78, colors.surfaceRaised) }));
  return (
    <Card title="Where your time went">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'program', label: 'Din program' }, { value: 'recorded', label: 'Înregistrat' }]} />
      {total ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: narrow ? space.sm : space.lg }}>
          <Donut size={narrow ? 92 : 128} parts={shown.map((x) => ({ value: x.minutes, color: x.color, label: x.name }))} center={<T v="title" style={{ fontSize: narrow ? 20 : 25, lineHeight: 29 }}>{hours(total)}</T>} />
          <Legend items={shown.map((x) => ({ label: x.name, value: `${Math.round((x.minutes / total) * 100)}%`, color: x.color }))} />
        </View>
      ) : <Empty>{mode === 'program' ? 'Nimic finalizat cu oră în perioada aceasta.' : 'Nicio durată măsurată. Cronometrul, antrenamentele și sesiunile de lectură apar aici.'}</Empty>}
      <T v="label" style={{ fontSize: 12, lineHeight: 16, marginTop: space.md }}>{mode === 'program' ? 'Activitățile finalizate și evenimentele trecute, după durata din calendar. Timpul suprapus se împarte.' : 'Doar timpul măsurat efectiv sau confirmat de tine.'}</T>
    </Card>
  );
}
