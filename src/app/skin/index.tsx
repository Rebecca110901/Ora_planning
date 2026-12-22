/**
 * Skin Ritual. — Your daily moment of care.
 * Ritual (calendar + Morning/Evening) · Produse · Program · Jurnal · Progres.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import {
  CATEGORY_LABEL, checkRoutine, checkWeek, completeSlot, copyDay, copyTemplateDay, DAY_LONG, DAY_SHORT, dayProgress, deleteRoutine, ensureSkinDefaults,
  expiryInfo, inPeriods, logFor, replaceInSteps, routineStepsCopy, saveRoutine, scheduleFor, setDayOverride, setExfoliation, setRecovery,
  setReminders, setTemplateSteps, setTemplateTheme, skipStep, SLOT_LABEL, STATUS_LABEL, suggestionsFor, toggleStep, type SkinData, type TemplatePart,
} from '@/domain/skin';
import { addDays, toLocalDate, toLocalTime, weekday } from '@/domain/time';
import type { LocalDate, SkinProduct, SkinRoutine, SkinSlot, SkinStep } from '@/domain/types';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { longDate, startOfWeek, weekdayName } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar, Tabs } from '@/ui/kit';
import { TimeField } from '@/ui/pickers';
import { DiaryTab, ProgressTab } from '@/ui/skinDiary';
import { EveningPlanNote, PlanCard, SkinImportSheet } from '@/ui/skinPlan';
import { ProductThumb, RoutineEditor, SKIN_ACCENT, StepRow, useSkinData, Warnings, WeekStrip } from '@/ui/skinUi';
import { colors, fonts, hairline, radius, space } from '@/ui/theme';

type TabId = 'ritual' | 'products' | 'schedule' | 'diary' | 'progress';

export default function SkinScreen() {
  const store = useStore();
  const params = useLocalSearchParams<{ slot?: string; tab?: string }>();
  const [tab, setTab] = useState<TabId>((['products', 'schedule', 'diary', 'progress'].includes(params.tab ?? '') ? params.tab : 'ritual') as TabId);
  const d = useSkinData();
  useEffect(() => { void ensureSkinDefaults(store); }, [store]);
  return (
    <Screen>
      <BackButton fallback="/life" />
      <EditorialHeader title="Skin Ritual." compact />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 19, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>Your daily moment of care.</T>
      <Tabs value={tab} onChange={(v) => setTab(v as TabId)} options={[
        { value: 'ritual', label: 'Ritual' }, { value: 'products', label: 'My Products' }, { value: 'schedule', label: 'Program' },
        { value: 'diary', label: 'Skin Diary' }, { value: 'progress', label: 'Progres' },
      ]} />
      {!d.schedules.length ? <T v="label">Se pregătește programul…</T>
        : tab === 'ritual' ? <RitualTab d={d} initialSlot={params.slot === 'evening' || params.slot === 'morning' ? params.slot : undefined} />
        : tab === 'products' ? <ProductsTab d={d} />
        : tab === 'schedule' ? <ScheduleTab d={d} />
        : tab === 'diary' ? <DiaryTab d={d} />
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
          return (
            <Pressable key={x} onPress={() => setSlot(x)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.slotTab, on && { borderColor: colors.ink }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                <T v="body" style={{ fontFamily: on ? fonts.sansSemi : fonts.sans }}>{SLOT_LABEL[x]}</T>
                <T v="label" style={{ fontSize: 12 }}>{pr.complete ? 'gata ✓' : `${pr.handled}/${pr.required}`}</T>
              </View>
              <ProgressBar value={pr.value} color={SKIN_ACCENT} height={4} />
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
          <StepRow key={st.id} step={st} index={i} product={pm.get(st.productId)} state={state}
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
      {prog.complete ? <T v="label" style={{ marginTop: space.md, color: colors.ink }}>Rutina de {slot === 'morning' ? 'dimineață' : 'seară'} e gata. ✨</T> : null}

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

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Pentru această zi</T>
      <Chips>
        <Chip small label="Editează doar ziua asta" selected={false} onPress={() => setSheet('edit')} />
        {overridden ? <Chip small label="Revino la program" selected={false} onPress={() => run(() => setDayOverride(store, date, slot, null), 'Rutina zilei urmează din nou programul.')} /> : null}
        <Chip small label="Copiază ziua în…" selected={false} onPress={() => setSheet('copy')} />
        <Chip small label="Aplică o rutină salvată" selected={false} onPress={() => setSheet('apply')} />
        <Chip small label="Salvează ca rutină" selected={false} onPress={() => setSheet('save')} />
        {!recoveryOn ? <Chip small label="Recovery Mode" selected={false} onPress={() => run(() => setRecovery(store, true, today), 'Recovery Mode pornit de azi. Îl oprești când pielea s-a liniștit.')} /> : null}
      </Chips>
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
          {!d.routines.some((x) => !x.deletedAt && x.slot === slot) ? <T v="label">Nicio rutină salvată pentru {SLOT_LABEL[slot].toLowerCase()}. Folosește „Salvează ca rutină” sau tab-ul Program.</T> : null}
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

/* ---------- My Products ---------- */

function ProductsTab({ d }: { d: SkinData }) {
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [filter, setFilter] = useState<'active' | 'finished'>('active');
  const list = d.products.filter((p) => !p.deletedAt).filter((p) => (filter === 'active' ? p.status !== 'finished' && p.status !== 'expired' : p.status === 'finished' || p.status === 'expired'));
  const groups: [string, SkinProduct[]][] = filter === 'active'
    ? (['in_use', 'occasional', 'reserve', 'paused'] as const).map((st) => [STATUS_LABEL[st], list.filter((p) => p.status === st)])
    : [['Terminate și expirate', list]];
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Chips>
          <Chip small label="Active" selected={filter === 'active'} onPress={() => setFilter('active')} />
          <Chip small label="Terminate / expirate" selected={filter === 'finished'} onPress={() => setFilter('finished')} />
        </Chips>
      </View>
      {groups.map(([title, ps]) => ps.length ? (
        <View key={title} style={{ marginTop: space.lg }}>
          <T v="meta" style={{ marginBottom: space.xs }}>{title}</T>
          {ps.sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
            const exp = expiryInfo(p, today);
            return (
              <Pressable key={p.id} onPress={() => router.push({ pathname: '/skin/product/[id]', params: { id: p.id } })} accessibilityRole="button" style={kitStyles.row}>
                <ProductThumb p={p} />
                <View style={{ flex: 1 }}>
                  <T v="body">{p.name}</T>
                  <T v="label" style={{ fontSize: 12 }}>{[p.brand, CATEGORY_LABEL[p.category]].filter(Boolean).join(' · ')}</T>
                  {exp && exp.daysLeft <= 30 && p.status !== 'finished' ? <T v="label" style={{ fontSize: 12, color: exp.daysLeft < 0 ? colors.warning : colors.ink }}>{exp.daysLeft < 0 ? `Expirat din ${longDate(exp.date)}` : `Expiră pe ${longDate(exp.date)}`}</T> : null}
                </View>
                <T v="label" style={{ fontSize: 12 }}>{p.status === 'in_use' ? '' : STATUS_LABEL[p.status]}</T>
              </Pressable>
            );
          })}
        </View>
      ) : null)}
      {!list.length ? <T v="label" style={{ marginTop: space.lg }}>Niciun produs aici.</T> : null}
      <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Button label="Adaugă un produs" onPress={() => router.push({ pathname: '/skin/product/[id]', params: { id: 'new' } })} /></View>
    </View>
  );
}

/* ---------- Program ---------- */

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
  const weekWarn = checkWeek(d, startOfWeek(today, profile.weekStartsOn));

  return (
    <View>
      <T v="label">Programul săptămânal. Modificările se aplică de azi înainte; zilele trecute își păstrează rutina.</T>
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Importă o rutină" variant="ghost" onPress={() => setImporting(true)} /></View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}
      <PlanCard d={d} today={today} run={run} />
      <Warnings items={weekWarn} />
      {order.map((wd) => {
        const day = sched.days[wd];
        return (
          <View key={wd} style={s.dayCard}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <T v="meta">{DAY_LONG[wd]}</T>
              <Pressable onPress={() => setCopyFrom(wd)} accessibilityRole="button" hitSlop={8}><T v="label" style={{ fontSize: 12 }}>Copiază în…</T></Pressable>
            </View>
            <Pressable onPress={() => setTheme({ wd, value: day.theme, evening: day.eveningTheme ?? null })} accessibilityRole="button" accessibilityHint="Schimbă tema zilei">
              <T style={{ fontFamily: fonts.serifItalic, fontSize: 21, color: colors.ink }}>{day.theme}</T>
            </Pressable>
            {([['morning', 'Morning'], ['evening', 'Evening'], ...(day.eveningAlt?.length ? [['eveningAlt', 'Evening cu exfoliere']] : []), ...(sched.plan?.alternate?.weekday === wd ? [['alternate', `Evening · ${sched.plan.alternate.theme}`]] : [])] as [TemplatePart, string][]).map(([part, label]) => {
              const steps = partSteps(wd, part);
              const warn = checkRoutine(part === 'morning' ? 'morning' : 'evening', steps, d.products).filter((w) => w.level === 'safety');
              return (
                <Pressable key={part} onPress={() => setEdit({ wd, part })} accessibilityRole="button" style={s.partRow}>
                  <View style={{ flex: 1 }}>
                    <T v="body">{label}{part === 'evening' && day.eveningTheme ? ` · ${day.eveningTheme}` : ''}{warn.length ? '  ⚠︎' : ''}</T>
                    <T v="label" style={{ fontSize: 12 }} numberOfLines={2}>{steps.map((x) => d.products.find((p) => p.id === x.productId)?.name ?? '—').join(' → ')}</T>
                  </View>
                  <T v="label">›</T>
                </Pressable>
              );
            })}
          </View>
        );
      })}
      <View style={s.dayCard}>
        <T v="meta">{sched.plan ? 'Acomodare și piele sensibilă' : 'După exfoliere'}</T>
        <Pressable onPress={() => setEdit({ wd: 1, part: 'hydration' })} accessibilityRole="button" style={s.partRow}>
          <View style={{ flex: 1 }}>
            <T v="body">{sched.hydrationTheme || 'Seara de hidratare'}</T>
            <T v="label" style={{ fontSize: 12 }}>{sched.plan ? 'Înlocuiește exfoliantul în perioada de acomodare, masca amânată și retinoidul de după exfoliere.' : 'Înlocuiește seara cu retinoid din ziua de după exfoliere.'}</T>
          </View>
          <T v="label">›</T>
        </Pressable>
      </View>

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Moduri</T>
      {sched.days.some((x) => x.eveningAlt?.length) ? <ToggleRow label="Exfoliere duminică seara" value={exfoOn} hint="Pornește manual, când pielea tolerează bine produsele. Lunea de după, retinolul e înlocuit cu hidratare." onChange={(v) => run(() => setExfoliation(store, v, today), v ? 'Exfolierea e activă de azi.' : 'Exfolierea e oprită de azi.')} /> : null}
      <ToggleRow label="Recovery Mode" value={recOn} hint="Simplifică temporar rutina la curățare, hidratare și SPF, fără active potențial iritante." onChange={(v) => run(() => setRecovery(store, v, today), v ? 'Recovery Mode pornit.' : 'Recovery Mode oprit.')} />

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Memento-uri (opționale)</T>
      <T v="label">Primești notificarea doar dacă rutina nu e deja bifată.</T>
      <TimeField label="Dimineața" value={rem.morning} onChange={(v) => run(() => setReminders(store, { ...rem, morning: v }))} />
      <TimeField label="Seara" value={rem.evening} onChange={(v) => run(() => setReminders(store, { ...rem, evening: v }))} />

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Rutine salvate</T>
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
  slotTab: { flex: 1, borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, padding: space.md, minHeight: 64 },
  dayCard: { marginTop: space.lg, paddingTop: space.md, borderTopWidth: hairline, borderTopColor: colors.divider },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, minHeight: 48 },
});
