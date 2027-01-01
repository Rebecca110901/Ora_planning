/**
 * Skin Ritual. — Your daily moment of care.
 * Today (calendar + Morning/Evening) · My Shelf · Routine · Progress. Jurnalul vechi nu mai apare, dar datele lui rămân salvate.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronRight, ChevronUp, Plus } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import {
  CATEGORY_LABEL, checkRoutine, checkWeek, completeSlot, copyDay, copyTemplateDay, DAY_LONG, DAY_SHORT, dayProgress, deleteRoutine, ensureSkinDefaults,
  expiryInfo, inPeriods, logFor, replaceInSteps, routineStepsCopy, saveRoutine, scheduleFor, setDayOverride, setExfoliation, setRecovery,
  setReminders, setTemplateSteps, setTemplateTheme, skipStep, SLOT_LABEL, suggestionsFor, toggleStep, type SkinData, type TemplatePart,
} from '@/domain/skin';
import { routineTone, type RoutineTone } from '@/domain/skinArt';
import { addDays, toLocalDate, toLocalTime, weekday } from '@/domain/time';
import type { LocalDate, SkinProduct, SkinRoutine, SkinSlot, SkinStep } from '@/domain/types';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { longDate, startOfWeek, weekdayName } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, Tabs } from '@/ui/kit';
import { TimeField } from '@/ui/pickers';
import { Fold } from '@/ui/projectKit';
import { ProgressTab } from '@/ui/skinProgress';
import { EveningPlanNote, PlanCard, SkinImportSheet } from '@/ui/skinPlan';
import { ProductArt, RoutineEditor, SLOT_LOOK, StepRow, useSkinData, Warnings, WeekStrip } from '@/ui/skinUi';
import { colors, fonts, hairline, lining, maxContentWidth, radius, space } from '@/ui/theme';

type TabId = 'today' | 'shelf' | 'routine' | 'progress';
/** și numele vechi ale taburilor, din linkuri mai vechi */
const TAB: Record<string, TabId> = { shelf: 'shelf', products: 'shelf', routine: 'routine', schedule: 'routine', progress: 'progress' };

export default function SkinScreen() {
  const store = useStore();
  const params = useLocalSearchParams<{ slot?: string; tab?: string }>();
  const [tab, setTab] = useState<TabId>(TAB[params.tab ?? ''] ?? 'today');
  const d = useSkinData();
  useEffect(() => { void ensureSkinDefaults(store); }, [store]);
  return (
    <Screen>
      <BackButton fallback="/life" />
      <EditorialHeader title="Skin Ritual." compact />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 19, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>Your daily moment of care.</T>
      <Tabs value={tab} onChange={(v) => setTab(v as TabId)} options={[
        { value: 'today', label: 'Today' }, { value: 'shelf', label: 'My Shelf' }, { value: 'routine', label: 'Routine' }, { value: 'progress', label: 'Progress' },
      ]} />
      {!d.schedules.length ? <T v="label">Se pregătește programul…</T>
        : tab === 'today' ? <RitualTab d={d} initialSlot={params.slot === 'evening' || params.slot === 'morning' ? params.slot : undefined} />
        : tab === 'shelf' ? <ShelfTab d={d} />
        : tab === 'routine' ? <ScheduleTab d={d} />
        : <ProgressTab d={d} />}
    </Screen>
  );
}

/* ---------- Ritual ---------- */

function RitualTab({ d, initialSlot }: { d: SkinData; initialSlot?: SkinSlot }) {
  const store = useStore();
  const profile = useProfile();
  const now = new Date();
  const today = toLocalDate(now, profile.timezone);
  const [date, setDate] = useState(today);
  const [weekStart, setWeekStart] = useState(startOfWeek(today, profile.weekStartsOn));
  const [slot, setSlot] = useState<SkinSlot>(initialSlot ?? (toLocalTime(now, profile.timezone) < '15:00' ? 'morning' : 'evening'));
  const [sheet, setSheet] = useState<null | 'edit' | 'copy' | 'apply' | 'save'>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const p = dayProgress(d, date);
  const r = p.resolved;
  const log = logFor(d.logs, date);
  const sl = r[slot];
  const prog = p[slot];
  const pm = new Map(d.products.map((x) => [x.id, x]));
  const overridden = !!log?.[slot]?.steps;
  const sugg = suggestionsFor(d, date, slot);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) setMsg(ok); } catch (e) { setMsg(`Nu s-a putut: ${(e as Error).message}`); }
  };
  const recoveryOn = inPeriods(d.settings?.recovery, today);

  return (
    <View>
      <WeekStrip d={d} weekStart={weekStart} selected={date} today={today}
        onSelect={setDate}
        onShift={(dir) => { const ws = addDays(weekStart, 7 * dir); setWeekStart(ws); setDate(ws <= today && today <= addDays(ws, 6) ? today : ws); }} />
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space.sm }}>
        <T style={{ fontFamily: fonts.serifItalic, fontSize: 24, color: colors.ink, flex: 1 }}>{r.themes[slot]}</T>
        {date !== today ? <Pressable onPress={() => { setDate(today); setWeekStart(startOfWeek(today, profile.weekStartsOn)); }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>Azi</T></Pressable> : null}
      </View>
      <T v="label" style={{ marginBottom: space.md }}>{date === today ? 'Azi' : weekdayName(date)}, {longDate(date)}{overridden ? ' · modificată doar pentru această zi' : ''}</T>

      {r.recovery ? (
        <View style={[kitStyles.box, { marginTop: 0, marginBottom: space.md }]}>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Recovery Mode</T>
          <T v="label">Doar curățare, hidratare și SPF — fără ingrediente active potențial iritante{sl.hidden.length ? ` (${sl.hidden.length} pași lăsați deoparte)` : ''}.</T>
          {recoveryOn && date >= today ? <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label="Oprește Recovery Mode" variant="ghost" onPress={() => run(() => setRecovery(store, false, today), 'Recovery Mode oprit. Rutina obișnuită revine de azi.')} /></View> : null}
        </View>
      ) : null}

      <View style={s.slots}>
        {(['morning', 'evening'] as const).map((x) => {
          const pr = p[x];
          const on = slot === x;
          const look = SLOT_LOOK[x];
          return (
            <Pressable key={x} onPress={() => setSlot(x)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${SLOT_LABEL[x]}, ${pr.complete ? 'finalizată' : `${pr.handled} din ${pr.required} pași`}`} style={[s.slotTab, { backgroundColor: on ? look.bg : look.idle, borderColor: on ? look.mark : 'transparent' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <look.icon size={18} color={look.ink} strokeWidth={1.5} />
                <T v="itemTitle" style={{ fontSize: 20, lineHeight: 25, color: on ? colors.ink : colors.muted }}>{SLOT_LABEL[x]}</T>
              </View>
              <T v="label" style={[lining, { fontSize: 12, marginTop: 4, marginBottom: 8, color: on ? colors.ink : colors.muted }]}>{!p.resolved[x].steps.length ? 'fără pași azi' : pr.complete ? 'finalizată ✓' : `${pr.handled} din ${pr.required} pași`}</T>
              <View style={s.slotTrack}><View style={{ height: 3, borderRadius: 2, width: `${Math.round(pr.value * 100)}%`, backgroundColor: look.ink }} /></View>
            </Pressable>
          );
        })}
      </View>

      {slot === 'evening' ? <EveningPlanNote d={d} date={date} today={today} run={run} /> : null}
      {sl.source === 'transition' ? <T v="label" style={{ marginVertical: space.sm }}>Perioada de acomodare: în seara asta fără exfoliant.</T> : null}
      {sl.held.length ? <T v="label" style={{ marginVertical: space.sm }}>În așteptare: {sl.held.map((x) => pm.get(x.productId)?.name).filter(Boolean).join(', ')}.</T> : null}

      {sl.steps.length ? sl.steps.map((st, i) => {
        const state = log?.[slot]?.done.includes(st.id) ? 'done' : log?.[slot]?.skipped.includes(st.id) ? 'skipped' : 'none';
        return (
          <StepRow key={st.id} step={st} index={i} slot={slot} product={pm.get(st.productId)} state={state}
            onToggle={() => run(() => toggleStep(store, date, slot, st.id))}
            onSkip={() => run(() => skipStep(store, date, slot, st.id))}
            onOpen={() => router.push({ pathname: '/skin/product/[id]', params: { id: st.productId } })} />
        );
      }) : <T v="label" style={{ marginVertical: space.md }}>Nicio rutină pentru {SLOT_LABEL[slot].toLowerCase()} în această zi.</T>}

      {sl.steps.length && !prog.complete ? (
        <View style={{ alignSelf: 'flex-start', marginTop: space.md }}>
          <Button label={`Am terminat rutina de ${slot === 'morning' ? 'dimineață' : 'seară'}`} onPress={() => run(() => completeSlot(store, date, slot, sl.steps))} />
        </View>
      ) : null}
      {prog.complete ? <T v="label" style={{ marginTop: space.md, color: colors.ink }}>Rutina de {slot === 'morning' ? 'dimineață' : 'seară'} e gata.</T> : null}

      {sugg.map((x) => (
        <View key={x.text} style={kitStyles.box}>
          <T v="meta" style={{ fontSize: 10 }}>Sugestie · preferința ta</T>
          <T v="label" style={{ color: colors.ink }}>{x.text}</T>
          <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
            <Button label="Folosește în seara asta" variant="ghost" onPress={() => run(() => setDayOverride(store, date, 'evening', replaceInSteps(sl.steps, x.replace, x.withProduct)), 'Schimbat doar pentru seara asta.')} />
          </View>
        </View>
      ))}

      <Warnings items={checkRoutine(slot, sl.steps, d.products)} />

      <Pressable onPress={() => setMore(!more)} accessibilityRole="button" accessibilityState={{ expanded: more }} style={s.more}>
        <T v="label" style={{ color: colors.ink }}>Modifică ziua asta</T>
        {more ? <ChevronUp size={15} color={colors.muted} /> : <ChevronDown size={15} color={colors.muted} />}
      </Pressable>
      {more ? <Chips>
        <Chip small label="Editează doar ziua asta" selected={false} onPress={() => setSheet('edit')} />
        {overridden ? <Chip small label="Revino la program" selected={false} onPress={() => run(() => setDayOverride(store, date, slot, null), 'Rutina zilei urmează din nou programul.')} /> : null}
        <Chip small label="Copiază ziua în…" selected={false} onPress={() => setSheet('copy')} />
        <Chip small label="Aplică o rutină salvată" selected={false} onPress={() => setSheet('apply')} />
        <Chip small label="Salvează ca rutină" selected={false} onPress={() => setSheet('save')} />
        {!recoveryOn ? <Chip small label="Recovery Mode" selected={false} onPress={() => run(() => setRecovery(store, true, today), 'Recovery Mode pornit de azi. Îl oprești când pielea s-a liniștit.')} /> : null}
      </Chips> : null}
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {sheet === 'edit' ? (
        <RoutineEditor title={`${SLOT_LABEL[slot]} · ${longDate(date)}`} slot={slot} initial={sl.steps} products={d.products}
          footerNote="Se schimbă doar pentru această dată; programul rămâne la fel."
          onSave={(steps) => setDayOverride(store, date, slot, steps)} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'copy' ? <CopySheet from={date} today={today} onClose={() => setSheet(null)} onCopy={(to) => run(async () => { await copyDay(store, d, date, to); setSheet(null); }, `Rutina a fost copiată pentru ${longDate(to)}.`)} /> : null}
      {sheet === 'apply' ? (
        <BottomSheet title={`Rutine salvate · ${SLOT_LABEL[slot]}`} onClose={() => setSheet(null)}>
          {d.routines.filter((x) => !x.deletedAt && x.slot === slot).map((x) => (
            <Pressable key={x.id} onPress={() => run(async () => { await setDayOverride(store, date, slot, routineStepsCopy(x)); setSheet(null); }, `„${x.name}” aplicată pentru ${longDate(date)}.`)} accessibilityRole="button" style={kitStyles.row}>
              <View style={{ flex: 1 }}><T v="body">{x.name}</T><T v="label" style={{ fontSize: 12 }}>{x.steps.length} pași</T></View>
            </Pressable>
          ))}
          {!d.routines.some((x) => !x.deletedAt && x.slot === slot) ? <T v="label">Nicio rutină salvată pentru {SLOT_LABEL[slot].toLowerCase()}. Folosește „Salvează ca rutină” sau tabul Routine.</T> : null}
        </BottomSheet>
      ) : null}
      {sheet === 'save' ? <SaveRoutineSheet slot={slot} steps={sl.steps} onClose={() => setSheet(null)} onSaved={(n) => setMsg(`Rutina „${n}” a fost salvată.`)} /> : null}
    </View>
  );
}

function CopySheet({ from, today, onCopy, onClose }: { from: LocalDate; today: LocalDate; onCopy: (to: LocalDate) => void; onClose: () => void }) {
  const [to, setTo] = useState<LocalDate | null>(addDays(from, 1));
  const next = Array.from({ length: 7 }, (_, i) => addDays(today, i)).filter((x) => x !== from);
  return (
    <BottomSheet title="Copiază rutina zilei" onClose={onClose} footer={<Button label="Copiază" disabled={!to} onPress={() => to && onCopy(to)} />}>
      <T v="label">Dimineața și seara din {longDate(from)} vor fi folosite doar în ziua aleasă. Programul săptămânal nu se schimbă.</T>
      <Field label="Ziua">
        <Chips>{next.map((x) => <Chip key={x} small label={`${DAY_SHORT[weekday(x)]} ${Number(x.slice(8))}`} selected={to === x} onPress={() => setTo(x)} />)}</Chips>
      </Field>
      <DateField label="Altă dată" value={to} onChange={setTo} defaultDate={today} />
    </BottomSheet>
  );
}

function SaveRoutineSheet({ slot, steps, onClose, onSaved, routine }: { slot: SkinSlot; steps: SkinStep[]; onClose: () => void; onSaved: (name: string) => void; routine?: SkinRoutine }) {
  const store = useStore();
  const [name, setName] = useState(routine?.name ?? '');
  const [err, setErr] = useState<string | null>(null);
  return (
    <BottomSheet title={routine ? 'Redenumește rutina' : 'Salvează ca rutină'} onClose={onClose} footer={
      <Button label="Salvează" onPress={async () => { try { await saveRoutine(store, { name, slot, steps }, routine?.id); onSaved(name.trim()); onClose(); } catch (e) { setErr((e as Error).message); } }} />
    }>
      <Field label="Nume" error={err}><Input value={name} onChangeText={setName} placeholder="ex. Seară calmă" autoFocus /></Field>
      <T v="label" style={{ marginTop: space.sm }}>{steps.length} pași · {SLOT_LABEL[slot]}</T>
    </BottomSheet>
  );
}

/* ---------- My Shelf ---------- */

const GROUPS: { id: string; title: string; of: SkinProduct['status'][]; open: boolean }[] = [
  { id: 'in_use', title: 'În utilizare', of: ['in_use'], open: true },
  { id: 'occasional', title: 'Ocazional', of: ['occasional'], open: true },
  { id: 'reserve', title: 'În rezervă', of: ['reserve'], open: false },
  { id: 'paused', title: 'În pauză', of: ['paused'], open: false },
  { id: 'finished', title: 'Terminate și expirate', of: ['finished', 'expired'], open: false },
];
/** Rafturile deschise rămân așa cât e aplicația pornită (ex. după ce te întorci din fișa unui produs). */
let shelves: Record<string, boolean> = {};

function ShelfTab({ d }: { d: SkinData }) {
  const profile = useProfile();
  const { width } = useWindowDimensions();
  const today = toLocalDate(new Date(), profile.timezone);
  const [open, setOpen] = useState(shelves);
  const art = Math.min(190, Math.floor((Math.min(width, maxContentWidth) - 2 * space.xl - space.lg) / 2) - 8);
  const products = d.products.filter((p) => !p.deletedAt);
  return (
    <View>
      <Pressable onPress={() => router.push({ pathname: '/skin/product/[id]', params: { id: 'new' } })} accessibilityRole="button" style={s.addLink}>
        <Plus size={17} color={colors.primary} strokeWidth={1.6} /><T v="label" style={{ color: colors.primary, fontFamily: fonts.sansMedium }}>Adaugă un produs</T>
      </Pressable>
      {GROUPS.map((g) => {
        const ps = products.filter((p) => g.of.includes(p.status)).sort((x, y) => x.name.localeCompare(y.name));
        if (!ps.length) return null;
        const on = open[g.id] ?? g.open;
        return (
          <Fold key={g.id} title={g.title} summary={String(ps.length)} open={on} onToggle={() => { shelves = { ...open, [g.id]: !on }; setOpen(shelves); }}>
            <View style={s.grid}>
              {ps.map((p) => {
                const exp = expiryInfo(p, today);
                return (
                  <Pressable key={p.id} onPress={() => router.push({ pathname: '/skin/product/[id]', params: { id: p.id } })} accessibilityRole="button" accessibilityLabel={[p.name, p.brand, CATEGORY_LABEL[p.category]].filter(Boolean).join(', ')} style={({ pressed }) => [s.cell, pressed && { opacity: 0.65 }]}>
                    <View style={s.shelf}><ProductArt p={p} size={art} shelf /></View>
                    {p.brand ? <T v="meta" style={{ fontSize: 10, lineHeight: 14 }} numberOfLines={1}>{p.brand}</T> : null}
                    <T v="itemTitle" style={{ fontSize: 18, lineHeight: 22, marginTop: 2 }} numberOfLines={3}>{p.name}</T>
                    <T v="label" style={{ fontSize: 12, marginTop: 2 }}>{CATEGORY_LABEL[p.category]}{p.status === 'expired' ? ' · expirat' : ''}</T>
                    {exp && exp.daysLeft <= 30 && p.status !== 'finished' ? <T v="label" style={{ fontSize: 12, color: exp.daysLeft < 0 ? colors.warning : colors.ink }}>{exp.daysLeft < 0 ? `Expirat din ${longDate(exp.date)}` : `Expiră pe ${longDate(exp.date)}`}</T> : null}
                  </Pressable>
                );
              })}
            </View>
          </Fold>
        );
      })}
      {!products.length ? <T v="label" style={{ marginTop: space.lg }}>Raftul e gol. Adaugă primul produs.</T> : null}
    </View>
  );
}

/* ---------- Routine ---------- */

/** Accentul zilei, după ce conține seara ei (retinoid, exfoliant, mască, ser iluminator sau doar îngrijire calmă). */
const TONE: Record<RoutineTone, string> = { retinol: '#EEDAD6', exfoliation: '#DCE5EA', mask: '#EBDCCB', brightening: '#F3E6C8', calm: '#DFE6D8' };
const SHORT = ['Du', 'Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ'];


function ScheduleTab({ d }: { d: SkinData }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const sched = scheduleFor(d.schedules, today)!;
  const [edit, setEdit] = useState<{ wd: number; part: TemplatePart } | null>(null);
  const [theme, setTheme] = useState<{ wd: number; value: string; evening: string | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const [copyFrom, setCopyFrom] = useState<number | null>(null);
  const [routine, setRoutine] = useState<SkinRoutine | 'new-morning' | 'new-evening' | null>(null);
  const [rename, setRename] = useState<SkinRoutine | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const order = profile.weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) setMsg(ok); } catch (e) { setMsg(`Nu s-a putut: ${(e as Error).message}`); } };
  const exfoOn = inPeriods(d.settings?.exfoliation, today);
  const recOn = inPeriods(d.settings?.recovery, today);
  const rem = d.settings?.reminders ?? { morning: null, evening: null };
  const partSteps = (wd: number, part: TemplatePart) => part === 'hydration' ? sched.hydrationEvening : part === 'alternate' ? sched.plan?.alternate?.steps ?? [] : (sched.days[wd][part] ?? []) as SkinStep[];
  const todayWd = weekday(today);
  const [openDays, setOpenDays] = useState<number[]>([todayWd]);
  const [fold, setFold] = useState<Record<string, boolean>>({});
  const folded = (id: string) => ({ open: !!fold[id], onToggle: () => setFold({ ...fold, [id]: !fold[id] }) });
  const weekWarn = checkWeek(d, startOfWeek(today, profile.weekStartsOn));

  return (
    <View>
      <T v="label" style={{ lineHeight: 20 }}>Săptămâna ta. Modificările se aplică de azi înainte, iar zilele trecute își păstrează rutina.</T>
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      <View style={{ marginTop: space.md }}>
        {order.map((wd) => {
          const day = sched.days[wd];
          const on = openDays.includes(wd);
          const parts: [TemplatePart, string][] = [['morning', 'Morning'], ['evening', 'Evening'], ...(day.eveningAlt?.length ? [['eveningAlt', 'Evening cu exfoliere'] as [TemplatePart, string]] : []), ...(sched.plan?.alternate?.weekday === wd ? [['alternate', sched.plan.alternate.theme] as [TemplatePart, string]] : [])];
          return (
            <View key={wd} style={s.day}>
              <Pressable onPress={() => setOpenDays(on ? openDays.filter((x) => x !== wd) : [...openDays, wd])} accessibilityRole="button" accessibilityState={{ expanded: on }} accessibilityLabel={`${DAY_LONG[wd]}${wd === todayWd ? ', azi' : ''}: ${day.theme}${day.eveningTheme && day.eveningTheme !== day.theme ? `, seara ${day.eveningTheme}` : ''}`} style={s.dayHead}>
                <View style={[s.dayMark, { backgroundColor: TONE[routineTone(day.evening, d.products)] }]}><T v="label" style={{ color: colors.ink, fontFamily: wd === todayWd ? fonts.sansSemi : fonts.sans }}>{SHORT[wd]}</T></View>
                <View style={{ flex: 1 }}>
                  <T v="label" style={{ fontSize: 12, lineHeight: 16 }}>{DAY_LONG[wd]}{wd === todayWd ? ' · azi' : ''}</T>
                  <T v="itemTitle" style={{ fontSize: 20, lineHeight: 25 }}>{day.theme}</T>
                  {day.eveningTheme && day.eveningTheme !== day.theme ? <T v="label" style={{ fontSize: 13 }}>seara: {day.eveningTheme}</T> : null}
                </View>
                {on ? <ChevronUp size={17} color={colors.muted} strokeWidth={1.5} /> : <ChevronDown size={17} color={colors.muted} strokeWidth={1.5} />}
              </Pressable>
              {on ? (
                <View style={{ paddingBottom: space.md }}>
                  {parts.map(([part, label]) => <PartCard key={part} part={part} label={label} sub={part === 'evening' && day.eveningTheme ? day.eveningTheme : null} steps={partSteps(wd, part)} products={d.products} onPress={() => setEdit({ wd, part })} />)}
                  <View style={{ flexDirection: 'row', gap: space.xl }}>
                    <Pressable onPress={() => setTheme({ wd, value: day.theme, evening: day.eveningTheme ?? null })} accessibilityRole="button" style={s.partLink}><T v="label">Redenumește ziua</T></Pressable>
                    <Pressable onPress={() => setCopyFrom(wd)} accessibilityRole="button" style={s.partLink}><T v="label">Copiază în altă zi</T></Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <Warnings items={weekWarn} />
      <PlanCard d={d} today={today} run={run} />

      <View style={{ marginTop: space.xl }}>
        <Fold title={sched.plan ? 'Seara calmantă' : 'După exfoliere'} summary={sched.hydrationTheme || 'Seara de hidratare'} {...folded('hydration')}>
          <T v="label" style={{ marginBottom: space.md }}>{sched.plan ? 'Înlocuiește exfoliantul în perioada de acomodare, masca amânată și retinoidul de după exfoliere.' : 'Înlocuiește seara cu retinoid din ziua de după exfoliere.'}</T>
          <PartCard part="hydration" label={sched.hydrationTheme || 'Seara de hidratare'} sub={null} steps={sched.hydrationEvening} products={d.products} onPress={() => setEdit({ wd: 1, part: 'hydration' })} />
        </Fold>
        <Fold title="Moduri" summary={[exfoOn ? 'Exfoliere' : '', recOn ? 'Recovery Mode' : ''].filter(Boolean).join(', ') || undefined} {...folded('modes')}>
          {sched.days.some((x) => x.eveningAlt?.length) ? <ToggleRow label="Exfoliere duminică seara" value={exfoOn} hint="Pornește manual, când pielea tolerează bine produsele. Lunea de după, retinolul e înlocuit cu hidratare." onChange={(v) => run(() => setExfoliation(store, v, today), v ? 'Exfolierea e activă de azi.' : 'Exfolierea e oprită de azi.')} /> : null}
          <ToggleRow label="Recovery Mode" value={recOn} hint="Simplifică temporar rutina la curățare, hidratare și SPF, fără active potențial iritante." onChange={(v) => run(() => setRecovery(store, v, today), v ? 'Recovery Mode pornit.' : 'Recovery Mode oprit.')} />
        </Fold>
        <Fold title="Memento-uri" summary={[rem.morning, rem.evening].filter(Boolean).join(' · ') || undefined} {...folded('reminders')}>
          <T v="label" style={{ marginBottom: space.sm }}>Opționale. Primești notificarea doar dacă rutina nu e deja bifată.</T>
          <Field label="Dimineața"><TimeField label="Dimineața" value={rem.morning} onChange={(v) => run(() => setReminders(store, { ...rem, morning: v }))} /></Field>
          <Field label="Seara"><TimeField label="Seara" value={rem.evening} onChange={(v) => run(() => setReminders(store, { ...rem, evening: v }))} /></Field>
        </Fold>
        <Fold title="Rutine salvate" summary={d.routines.filter((x) => !x.deletedAt).length ? String(d.routines.filter((x) => !x.deletedAt).length) : undefined} {...folded('saved')}>
          {d.routines.filter((x) => !x.deletedAt).map((x) => (
            <View key={x.id} style={kitStyles.row}>
              <Pressable onPress={() => setRoutine(x)} style={{ flex: 1 }} accessibilityRole="button">
                <T v="body">{x.name}</T>
                <T v="label" style={{ fontSize: 12 }}>{SLOT_LABEL[x.slot]} · {x.steps.length} pași</T>
              </Pressable>
              <Pressable onPress={() => setRename(x)} accessibilityRole="button" hitSlop={8}><T v="label">Redenumește</T></Pressable>
              <Pressable onPress={() => run(() => deleteRoutine(store, x), `„${x.name}” ștearsă.`)} accessibilityRole="button" hitSlop={8}><T v="label" style={{ color: colors.warning }}>Șterge</T></Pressable>
            </View>
          ))}
          <View style={kitStyles.actions}>
            <Button label="Rutină nouă · dimineață" variant="ghost" onPress={() => setRoutine('new-morning')} />
            <Button label="Rutină nouă · seară" variant="ghost" onPress={() => setRoutine('new-evening')} />
            <Button label="Importă o rutină" variant="ghost" onPress={() => setImporting(true)} />
          </View>
        </Fold>
      </View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      {importing ? <SkinImportSheet d={d} today={today} onClose={() => setImporting(false)} onDone={setMsg} /> : null}

      {edit ? (
        <RoutineEditor
          title={edit.part === 'hydration' ? sched.hydrationTheme || 'Seara de hidratare (după exfoliere)' : edit.part === 'alternate' ? sched.plan?.alternate?.theme ?? '' : `${DAY_LONG[edit.wd]} · ${edit.part === 'morning' ? 'Morning' : edit.part === 'evening' ? 'Evening' : 'Evening cu exfoliere'}`}
          slot={edit.part === 'morning' ? 'morning' : 'evening'} initial={partSteps(edit.wd, edit.part)} products={d.products}
          footerNote="Se aplică de azi înainte."
          onSave={(steps) => setTemplateSteps(store, d, today, edit.wd, edit.part, steps)} onClose={() => setEdit(null)} />
      ) : null}
      {theme ? (
        <BottomSheet title={`Tema zilei de ${DAY_LONG[theme.wd]}`} onClose={() => setTheme(null)} footer={<Button label="Salvează" onPress={() => run(async () => { await setTemplateTheme(store, d, today, theme.wd, theme.value, theme.evening); setTheme(null); })} />}>
          <Field label={theme.evening != null ? 'Dimineața' : 'Temă'}><Input value={theme.value} onChangeText={(v) => setTheme({ ...theme, value: v })} autoFocus /></Field>
          {theme.evening != null ? <Field label="Seara"><Input value={theme.evening} onChangeText={(v) => setTheme({ ...theme, evening: v })} /></Field> : null}
        </BottomSheet>
      ) : null}
      {copyFrom != null ? (
        <BottomSheet title={`Copiază ${DAY_LONG[copyFrom]} în…`} onClose={() => setCopyFrom(null)}>
          <T v="label">Tema, dimineața și seara se copiază în programul zilei alese, de azi înainte.</T>
          <Chips>{order.filter((x) => x !== copyFrom).map((wd) => <Chip key={wd} label={DAY_LONG[wd]} selected={false} onPress={() => run(async () => { await copyTemplateDay(store, d, today, copyFrom, wd); setCopyFrom(null); }, `${DAY_LONG[copyFrom]} a fost copiat în ${DAY_LONG[wd]}.`)} />)}</Chips>
        </BottomSheet>
      ) : null}
      {routine ? (
        <RoutineEditor
          title={typeof routine === 'string' ? 'Rutină nouă' : routine.name}
          slot={typeof routine === 'string' ? (routine === 'new-morning' ? 'morning' : 'evening') : routine.slot}
          initial={typeof routine === 'string' ? [] : routine.steps} products={d.products}
          onSave={async (steps) => {
            if (typeof routine === 'string') {
              const slot = routine === 'new-morning' ? 'morning' : 'evening';
              await saveRoutine(store, { name: `Rutină ${slot === 'morning' ? 'de dimineață' : 'de seară'} ${d.routines.length + 1}`, slot, steps });
              setMsg('Rutina a fost salvată. O poți redenumi oricând.');
            } else await saveRoutine(store, { name: routine.name, slot: routine.slot, steps }, routine.id);
          }}
          onClose={() => setRoutine(null)} />
      ) : null}
      {rename ? <SaveRoutineSheet routine={rename} slot={rename.slot} steps={rename.steps} onClose={() => setRename(null)} onSaved={(n) => setMsg(`Redenumită: ${n}.`)} /> : null}
    </View>
  );
}

/** O rutină a zilei: momentul, produsele ca ilustrații, în ordinea lor. Atingerea deschide editorul. */
function PartCard({ part, label, sub, steps, products, onPress }: { part: TemplatePart; label: string; sub: string | null; steps: SkinStep[]; products: SkinProduct[]; onPress: () => void }) {
  const look = SLOT_LOOK[part === 'morning' ? 'morning' : 'evening'];
  const list = steps.map((x) => products.find((p) => p.id === x.productId));
  const warn = checkRoutine(part === 'morning' ? 'morning' : 'evening', steps, products).some((w) => w.level === 'safety');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}${sub ? `, ${sub}` : ''}: ${list.map((p) => p?.name ?? 'produs șters').join(', ')}. Modifică`} style={({ pressed }) => [s.part, { backgroundColor: look.idle }, pressed && { opacity: 0.7 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 }}>
        <look.icon size={15} color={look.ink} strokeWidth={1.5} />
        <T v="label" style={{ color: colors.ink, flex: 1 }} numberOfLines={1}>{label}{warn ? '  ⚠︎' : ''}</T>
        <T v="label" style={[lining, { fontSize: 12 }]}>{steps.length} {steps.length === 1 ? 'pas' : 'pași'}</T>
        <ChevronRight size={15} color={colors.muted} strokeWidth={1.5} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginLeft: -5, marginTop: 2 }}>{list.map((p, i) => <ProductArt key={steps[i].id} p={p} size={44} />)}</View>
      <T v="label" style={{ fontSize: 12, lineHeight: 17, marginTop: 2 }} numberOfLines={2}>{list.map((p) => p?.name ?? '—').join(' → ')}</T>
    </Pressable>
  );
}

function ToggleRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[kitStyles.row, { alignItems: 'flex-start' }]}>
      <View style={{ flex: 1 }}>
        <T v="body">{label}</T>
        <T v="label" style={{ fontSize: 12 }}>{hint}</T>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel={label} />
    </View>
  );
}

const s = StyleSheet.create({
  slots: { flexDirection: 'row', gap: space.md, marginBottom: space.sm },
  slotTab: { flex: 1, borderWidth: 1.2, borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  slotTrack: { height: 3, borderRadius: 2, backgroundColor: 'rgba(57,61,53,0.09)' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, marginTop: space.lg, alignSelf: 'flex-start' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space.sm },
  cell: { width: '50%', paddingHorizontal: space.sm, marginBottom: space.xl },
  shelf: { alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: '#E3D9C7', marginBottom: space.sm, overflow: 'hidden' },
  addLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  day: { borderBottomWidth: hairline, borderBottomColor: colors.divider },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 72, paddingVertical: space.sm },
  dayMark: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  part: { borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, marginBottom: space.sm },
  partLink: { minHeight: 44, justifyContent: 'center' },
});
