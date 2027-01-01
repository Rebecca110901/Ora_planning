/** Today · „Daily rituals.”: cercurile zilei și cardul Today’s movement. Totul se citește din secțiunile lor. */
import { router } from 'expo-router';
import { Activity, ArrowDown, ArrowUp, Bike, BookOpen, Check, ChevronRight, Droplet, Dumbbell, Flower2, Footprints, HeartPulse, Leaf, Pill, SlidersHorizontal, Sparkles, Sprout } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import {
  BUILT_IN, canLink, isHidden, linkHabit, movementCard, orderIds, readingToday, RITUAL_TITLE, ritualItems, ritualOf, savePrefs, visibleRituals, walkToday,
  type BuiltIn, type RitualItem, type RitualSources,
} from '@/domain/dailyRituals';
import { doseText, dosesOn, takeAll, toggleTaken } from '@/domain/dose';
import { addToHabit, toggleHabit } from '@/domain/habits';
import { isPlanDone, logActivity, plannedOn } from '@/domain/movement';
import { saveSettings } from '@/domain/reading';
import { currentSlot } from '@/domain/skin';
import { addDays, toLocalTime } from '@/domain/time';
import type { Habit, LocalDate, MovementType } from '@/domain/types';
import { addWater, defaultIntensity } from '@/domain/wellnessDaily';
import { Button, SectionTitle, T } from './components';
import { weekdayName } from './format';
import { HABIT_ICONS, tint } from './habitsUi';
import { BottomSheet, Chip, Chips, kitStyles } from './kit';
import { shortDate, useMovement } from './movementKit';
import { LogProgressSheet, useReadingData } from './readingUi';
import { useSkinData } from './skinUi';
import { useTaskSheet } from './TaskSheet';
import { categoryColor, colors, fonts, hairline, lining, radius, space } from './theme';
import { HydrationWidget } from './wellnessToday';
import { QuickNumber, useDoseData } from './wellnessUi';

type Icon = React.ComponentType<{ size: number; color: string; strokeWidth: number }>;
const LOOK: Record<BuiltIn, { icon: Icon; ring: string; ink: string }> = {
  hydration: { icon: Droplet, ring: '#A9C2D6', ink: '#6F93B0' },
  supplements: { icon: Pill, ring: '#DDB5AF', ink: '#B07F78' },
  reading: { icon: BookOpen, ring: '#D9C39D', ink: '#A18654' },
  skin: { icon: Sparkles, ring: '#BFB4D2', ink: '#8B7BA6' },
  walk: { icon: Footprints, ring: '#AEBBA0', ink: '#74856A' },
};
const look = (id: BuiltIn | null, h: Habit | null) => {
  if (id) return { ...LOOK[id], soft: tint(LOOK[id].ring, 0.26) };
  const c = categoryColor(h?.color);
  return { icon: HABIT_ICONS[h?.icon ?? ''] ?? Sprout, ring: tint(c, 0.62), soft: tint(c, 0.16), ink: c };
};

function useRitualSources(): RitualSources {
  const habits = useCollection('habits').filter((h) => !h.deletedAt && !h.archived);
  const habitLogs = useCollection('habitLogs').filter((l) => !l.deletedAt);
  const water = useCollection('hydrationLogs').filter((l) => !l.deletedAt);
  const wellness = useCollection('wellnessSettings').filter((x) => !x.deletedAt)[0] ?? null;
  return { habits, habitLogs, water, wellness, doses: useDoseData(), reading: useReadingData(), skin: useSkinData(), movement: useMovement().d };
}

type Sheet = 'hydration' | 'supplements' | 'reading' | 'walk' | 'config';

export function DailyRituals({ today }: { today: LocalDate }) {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const s = useRitualSources();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const items = visibleRituals(ritualItems(s, today, profile.weekStartsOn), profile.todayRituals, s.reading.settings);
  const close = () => setSheet(null);

  /** Rulează o înregistrare și oferă „Anulează” pentru ea. */
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      const r = await fn();
      notify(msg, r && typeof r === 'object' && 'changes' in r ? (r as ActionLogEntry).id : store.history(1)[0]?.id);
    } catch (e) { notify((e as Error).message); }
  };
  const openHabit = (h: Habit) => router.push({ pathname: '/habits/[id]', params: { id: h.id } });
  const details = (x: RitualItem) => {
    if (x.habit && !x.builtIn) return openHabit(x.habit);
    if (x.builtIn === 'skin') return openSkin();
    router.push(x.builtIn === 'reading' ? '/reading' : x.builtIn === 'walk' ? '/movement' : x.builtIn === 'supplements' ? '/wellness?tab=dose' : '/wellness');
  };
  const openSkin = () => router.push({ pathname: '/skin', params: { slot: currentSlot(s.skin, today, toLocalTime(new Date(), profile.timezone)) } });
  const tap = (x: RitualItem) => {
    const h = x.habit;
    if (x.builtIn === 'skin') return openSkin();
    if (x.builtIn === 'reading' && !s.reading.books.some((b) => b.status === 'reading')) return router.push('/reading');
    if (x.builtIn) return setSheet(x.builtIn);
    if (!h) return;
    if (h.type === 'check' || h.type === 'frequency') return void run(() => toggleHabit(store, h, today), x.done ? `${h.title}: debifat.` : `${h.title}: făcut.`);
    if ((h.type === 'quantity' || h.type === 'duration') && !x.done) {
      const step = h.quickAdd ?? (h.type === 'duration' ? 5 : 1);
      return void run(() => addToHabit(store, h, today, step), `${h.title}: +${step}${h.unit ? ` ${h.unit}` : h.type === 'duration' ? ' min' : ''}`);
    }
    openHabit(h);
  };

  return (
    <View style={{ marginBottom: space.xl }}>
      <SectionTitle small title="Daily rituals." action={(
        <Pressable onPress={() => setSheet('config')} accessibilityRole="button" accessibilityLabel="Alege și ordonează ritualurile" style={st.config}>
          <SlidersHorizontal size={17} color={colors.muted} strokeWidth={1.4} />
        </Pressable>
      )} />
      {items.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.scroller} contentContainerStyle={st.row}>
          {items.map((x) => <RitualCircle key={x.id} x={x} onPress={() => tap(x)} onLongPress={() => details(x)} onWater={x.builtIn === 'hydration' ? () => run(() => addWater(store, today, 250), '+250 ml apă.') : undefined} />)}
        </ScrollView>
      ) : (
        <Pressable onPress={() => setSheet('config')} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><T v="label">Niciun ritual afișat. Alege ce vrei să vezi aici.</T></Pressable>
      )}
      <TodayMovement today={today} />

      {sheet === 'hydration' ? (
        <BottomSheet title="Hydration" onClose={close}>
          <HydrationWidget date={today} />
          <More label="Deschide Wellness" onPress={() => { close(); router.push('/wellness'); }} />
        </BottomSheet>
      ) : null}
      {sheet === 'supplements' ? <SupplementsSheet s={s} today={today} onClose={close} /> : null}
      {sheet === 'walk' ? <WalkSheet s={s} today={today} onClose={close} onLog={(min, plan) => { close(); void run(() => logActivity(store, plan ?? { type: 'walking', date: today, minutes: min, intensity: 'light' }), `Mers: +${min} min`); }} /> : null}
      {sheet === 'reading' ? <LogProgressSheet d={s.reading} onClose={close} onDone={(m) => notify(m)} /> : null}
      {sheet === 'config' ? <ConfigSheet s={s} onClose={close} /> : null}
    </View>
  );
}

/* ---------- Un cerc ---------- */

const SIZE = 60;
const STROKE = 3;

function Arcs({ parts, color }: { parts: number[]; color: string }) {
  const r = (SIZE - STROKE) / 2;
  const c = 2 * Math.PI * r;
  const gap = parts.length > 1 ? 7 : 0;
  const len = c / parts.length - gap;
  return (
    <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
      {parts.map((v, i) => {
        const at = { cx: SIZE / 2, cy: SIZE / 2, r, strokeWidth: STROKE, fill: 'none', strokeLinecap: 'round' as const, transform: `rotate(${-90 + (i * 360) / parts.length + (gap / 2 / c) * 360} ${SIZE / 2} ${SIZE / 2})` };
        return [
          <Circle key={`t${i}`} {...at} stroke="#ECE6DA" strokeDasharray={`${len} ${c}`} />,
          v > 0 ? <Circle key={`v${i}`} {...at} stroke={color} strokeDasharray={`${Math.max(0.5, len * Math.min(1, v))} ${c}`} /> : null,
        ];
      })}
    </Svg>
  );
}

function RitualCircle({ x, onPress, onLongPress, onWater }: { x: RitualItem; onPress: () => void; onLongPress: () => void; onWater?: () => void }) {
  const l = look(x.builtIn, x.habit);
  const I = l.icon;
  return (
    <View style={st.item}>
      <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={`${x.title}, ${x.label}${x.done ? ', complet' : ''}`} accessibilityHint="Ține apăsat pentru secțiunea lui" style={({ pressed }) => [{ alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
        <View style={st.ring}>
          <Arcs parts={x.segments ?? [x.fraction]} color={l.ring} />
          <View style={[st.bubble, { backgroundColor: x.done ? l.ring : l.soft }]}>
            {x.done ? <Check size={20} color={colors.onPrimary} strokeWidth={2} /> : <I size={20} color={l.ink} strokeWidth={1.4} />}
          </View>
        </View>
        <T v="label" numberOfLines={1} maxFontSizeMultiplier={1.2} style={st.name}>{x.title}</T>
        <T v="label" numberOfLines={1} maxFontSizeMultiplier={1.2} style={st.value}>{x.label}</T>
      </Pressable>
      {onWater ? (
        <Pressable onPress={onWater} hitSlop={{ top: 0, bottom: 10, left: 0, right: 8 }} accessibilityRole="button" accessibilityLabel="Adaugă 250 ml apă" style={({ pressed }) => [st.water, pressed && { opacity: 0.6 }]}>
          <T maxFontSizeMultiplier={1.1} style={st.waterText}>+250</T>
        </Pressable>
      ) : null}
    </View>
  );
}

function More({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={st.more}>
      <T v="label" style={{ color: colors.ink }}>{label}</T>
      <ChevronRight size={15} color={colors.muted} strokeWidth={1.5} />
    </Pressable>
  );
}

/* ---------- Foi rapide ---------- */

function SupplementsSheet({ s, today, onClose }: { s: RitualSources; today: LocalDate; onClose: () => void }) {
  const store = useStore();
  const doses = dosesOn(s.doses, today);
  const open = doses.filter((d) => d.log?.status !== 'taken' && d.log?.status !== 'skipped');
  return (
    <BottomSheet title="Supplements" onClose={onClose} footer={open.length > 1 ? <Button label="Le-am luat pe toate" onPress={async () => { await takeAll(store, open); onClose(); }} /> : undefined}>
      {doses.map((it) => {
        const taken = it.log?.status === 'taken';
        return (
          <Pressable key={it.key} onPress={() => toggleTaken(store, it)} accessibilityRole="checkbox" accessibilityState={{ checked: taken }} accessibilityLabel={`${it.supplement.name}, ${it.slot.time}`} style={kitStyles.row}>
            <View style={[st.tick, { borderColor: LOOK.supplements.ring }, taken && { backgroundColor: LOOK.supplements.ring }]}>{taken ? <Check size={14} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
            <T v="body" style={[{ flex: 1 }, taken && { color: colors.muted }]}>{it.supplement.name}</T>
            <T v="label" style={[lining, { fontSize: 13 }]}>{it.log?.status === 'skipped' ? 'omis' : `${it.slot.time} · ${doseText(it.supplement.dose, it.supplement.doseUnit)}`}</T>
          </Pressable>
        );
      })}
      <More label="Deschide Treatment & Supplements" onPress={() => { onClose(); router.push('/wellness?tab=dose'); }} />
    </BottomSheet>
  );
}

function WalkSheet({ s, today, onClose, onLog }: { s: RitualSources; today: LocalDate; onClose: () => void; onLog: (min: number, plan?: Parameters<typeof logActivity>[1]) => void }) {
  const [min, setMin] = useState<number | null>(null);
  const w = walkToday(s, today);
  const planned = plannedOn(s.movement, today).filter((p) => p.routine.type === 'walking' && !isPlanDone(s.movement, p));
  return (
    <BottomSheet title="Walk" onClose={onClose} footer={<Button label={min ? `Adaugă ${min} min` : 'Alege minutele'} disabled={!min} onPress={() => min && onLog(min)} />}>
      <T v="body" style={lining}>{w.minutes} din {w.goal} min azi</T>
      {planned.map((p) => {
        const m = p.routine.estMinutes ?? 30;
        return (
          <View key={p.key} style={[kitStyles.box, st.planned]}>
            <View style={{ flex: 1 }}><T v="body">{p.routine.name}</T><T v="label" style={lining}>{[p.time, `${m} min`].filter(Boolean).join(' · ')}</T></View>
            <Chip label="Făcută" selected={false} onPress={() => onLog(m, { type: 'walking', date: today, minutes: m, intensity: p.routine.intensity ?? defaultIntensity(p.routine.type), planKey: p.key, name: p.routine.name })} />
          </View>
        );
      })}
      <View style={{ marginTop: space.lg, marginBottom: space.md }}><Chips>{[10, 15, 20, 30, 45, 60].map((m) => <Chip key={m} label={`${m} min`} selected={min === m} onPress={() => setMin(m)} />)}</Chips></View>
      <QuickNumber value={min} onChange={setMin} step={5} label="Minute de mers" suffix="min" width={52} />
      <More label="Deschide Movement" onPress={() => { onClose(); router.push('/movement'); }} />
    </BottomSheet>
  );
}

/* ---------- Configurare ---------- */

function ConfigSheet({ s, onClose }: { s: RitualSources; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const [open, setOpen] = useState<string | null>(null);
  const set = s.reading.settings;
  const prefs = profile.todayRituals;
  const own = s.habits.filter((h) => !ritualOf(h, set)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const ids = orderIds([...BUILT_IN, ...own.map((h) => `h:${h.id}`)], prefs);
  const safe = (p: Promise<unknown>) => { p.catch((e) => notify((e as Error).message)); };
  const save = (x: Partial<{ order: string[]; hidden: string[] }>) => safe(savePrefs(store, store.get('profile', profile.id) ?? profile, { order: prefs?.order ?? ids, hidden: prefs?.hidden ?? [], ...x }));
  const show = (id: string, on: boolean) => {
    if (id === 'reading') return safe(saveSettings(store, s.reading, { showOnToday: on }));
    save({ hidden: [...(prefs?.hidden ?? []).filter((x) => x !== id), ...(on ? [] : [id])] });
  };
  const move = (i: number, dir: -1 | 1) => { const o = [...ids]; [o[i], o[i + dir]] = [o[i + dir], o[i]]; save({ order: o }); };
  const reading = readingToday(s, '0000-01-01');
  const ownGoal = reading.goal && reading.habit?.target ? reading.habit : null;
  const goal = set?.dailyGoal ?? null;
  const GOALS = [{ unit: 'pages' as const, value: 10 }, { unit: 'pages' as const, value: 20 }, { unit: 'pages' as const, value: 30 }, { unit: 'minutes' as const, value: 15 }, { unit: 'minutes' as const, value: 30 }];

  return (
    <BottomSheet title="Daily rituals." onClose={onClose} footer={<Button label="Gata" onPress={onClose} />}>
      <T v="label" style={{ lineHeight: 20, marginBottom: space.sm }}>Alege ce apare pe Today și în ce ordine. Ce ascunzi rămâne neschimbat în secțiunea lui.</T>
      {ids.map((id, i) => {
        const b = BUILT_IN.find((x) => x === id) ?? null;
        const h = b ? s.habits.find((x) => ritualOf(x, set) === b) ?? null : own.find((x) => `h:${x.id}` === id)!;
        const l = look(b, h);
        const title = b ? RITUAL_TITLE[b] : h!.title;
        const targets = !b && h ? BUILT_IN.filter((t) => t !== 'hydration' && canLink(h, t)) : [];
        const expandable = b === 'reading' || (b && b !== 'hydration' && h) || targets.length > 0;
        const note = b ? (h ? `unit cu obiceiul „${h.title}”` : null) : 'obicei';
        return (
          <View key={id} style={st.cfg}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <l.icon size={18} color={l.ink} strokeWidth={1.4} />
              <Pressable disabled={!expandable} onPress={() => setOpen(open === id ? null : id)} accessibilityRole="button" accessibilityState={{ expanded: open === id }} accessibilityLabel={`${title}, opțiuni`} style={st.cfgName}>
                <T v="body" numberOfLines={1}>{title}</T>
                {note || expandable ? <T v="label" numberOfLines={1} style={{ fontSize: 12 }}>{[note, expandable ? 'opțiuni' : null].filter(Boolean).join(' · ')}</T> : null}
              </Pressable>
              <Pressable onPress={() => move(i, -1)} disabled={i === 0} accessibilityRole="button" accessibilityLabel={`Mută ${title} mai în față`} style={[st.arrow, i === 0 && { opacity: 0.2 }]}><ArrowUp size={17} color={colors.ink} strokeWidth={1.5} /></Pressable>
              <Pressable onPress={() => move(i, 1)} disabled={i === ids.length - 1} accessibilityRole="button" accessibilityLabel={`Mută ${title} mai în spate`} style={[st.arrow, i === ids.length - 1 && { opacity: 0.2 }]}><ArrowDown size={17} color={colors.ink} strokeWidth={1.5} /></Pressable>
              <Switch value={!isHidden(id, prefs, set)} onValueChange={(v) => show(id, v)} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel={`Arată ${title} pe Today`} style={{ marginLeft: space.sm }} />
            </View>
            {open === id ? (
              <View style={{ paddingBottom: space.md, gap: space.sm }}>
                {b === 'reading' ? (ownGoal ? <T v="label">Obiectivul zilnic vine din obiceiul „{ownGoal.title}”.</T> : (
                  <>
                    <T v="label">Obiectiv zilnic</T>
                    <Chips>
                      <Chip small label="Orice lectură" selected={!goal} onPress={() => safe(saveSettings(store, s.reading, { dailyGoal: null }))} />
                      {GOALS.map((g) => <Chip key={`${g.unit}${g.value}`} small label={`${g.value} ${g.unit === 'pages' ? 'pagini' : 'min'}`} selected={goal?.unit === g.unit && goal.value === g.value} onPress={() => safe(saveSettings(store, s.reading, { dailyGoal: g }))} />)}
                    </Chips>
                  </>
                )) : null}
                {b && h ? (
                  <>
                    <T v="label" style={{ lineHeight: 19 }}>„{h.title}” din My habits se ține singur la zi de aici, ca să nu notezi de două ori.</T>
                    <View style={{ alignSelf: 'flex-start' }}><Chip small label="Arată-l separat" selected={false} onPress={() => { setOpen(null); safe(linkHabit(store, h, null)); }} /></View>
                  </>
                ) : null}
                {!b && h ? (
                  <>
                    <T v="label" style={{ lineHeight: 19 }}>E același lucru cu un alt ritual? Unește-le și notezi o singură dată.</T>
                    <Chips>{targets.map((t) => <Chip key={t} small label={RITUAL_TITLE[t]} selected={false} onPress={() => { setOpen(null); safe(linkHabit(store, h, t)); }} />)}</Chips>
                  </>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
      <More label="Deschide My habits" onPress={() => { onClose(); router.push('/habits'); }} />
    </BottomSheet>
  );
}

/* ---------- Today’s movement ---------- */

const MOVE_ICON: Record<MovementType, Icon> = { strength: Dumbbell, pilates: Flower2, yoga: Flower2, stretching: Flower2, cardio: HeartPulse, walking: Footprints, running: Footprints, cycling: Bike, other: Activity };

function TodayMovement({ today }: { today: LocalDate }) {
  const m = useMovement();
  const c = movementCard(m.d, today, m.mset?.defaultLocationId ?? null);
  const I = c.state === 'rest' ? Leaf : MOVE_ICON[c.type ?? 'other'];
  const min = c.minutes ? (c.minutes[0] === c.minutes[1] ? `${c.minutes[1]} min` : `${c.minutes[0]}–${c.minutes[1]} min`) : null;
  const when = (d: LocalDate) => (d === addDays(today, 1) ? 'mâine' : `${weekdayName(d).toLowerCase()}, ${shortDate(d)}`);
  const meta = c.state === 'rest' ? (c.next ? `Urmează ${c.next.title}, ${when(c.next.date)}${c.next.time ? `, ${c.next.time}` : ''}` : 'Nimic planificat în perioada următoare')
    : [c.state === 'active' ? 'în desfășurare' : c.state === 'done' ? 'finalizat' : c.state === 'partial' ? 'făcut parțial' : c.time, min, m.locName(c.locationId)].filter(Boolean).join(' · ');
  const also = c.also ? `și ${c.also.title}${c.also.time ? `, ${c.also.time}` : ''}` : null;
  return (
    <Pressable onPress={() => router.push(c.state === 'active' ? '/movement/workout' : '/movement')} accessibilityRole="button" accessibilityLabel={`Today’s movement: ${c.title} ${meta}${also ? `, ${also}` : ''}`} style={({ pressed }) => [st.move, pressed && { opacity: 0.75 }]}>
      <View style={[st.moveIcon, c.state === 'done' && { backgroundColor: colors.sage }]}>{c.state === 'done' ? <Check size={20} color={colors.onPrimary} strokeWidth={2} /> : <I size={20} color={colors.primary} strokeWidth={1.4} />}</View>
      <View style={{ flex: 1 }}>
        <T v="label" style={{ fontSize: 12, lineHeight: 16 }}>Today’s movement</T>
        <T v="itemTitle" numberOfLines={2}>{c.title}</T>
        {meta ? <T v="label" style={[lining, { fontSize: 13, lineHeight: 18 }]} numberOfLines={2}>{meta}</T> : null}
        {also ? <T v="label" style={[lining, { fontSize: 13, lineHeight: 18 }]} numberOfLines={1}>{also}</T> : null}
      </View>
      <ChevronRight size={18} color={colors.muted} strokeWidth={1.4} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  config: { width: 44, height: 36, alignItems: 'flex-end', justifyContent: 'center' },
  scroller: { flexGrow: 0, marginHorizontal: -space.xl },
  row: { paddingHorizontal: space.xl - 12, paddingTop: 2, paddingBottom: space.md },
  item: { width: 84, alignItems: 'center' },
  ring: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  bubble: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 12, lineHeight: 16, color: colors.ink, marginTop: 8, maxWidth: 82, textAlign: 'center' },
  value: { ...lining, fontSize: 11, lineHeight: 15, maxWidth: 82, textAlign: 'center' },
  water: { position: 'absolute', top: 42, right: -3, minHeight: 24, paddingHorizontal: 7, borderRadius: radius.pill, borderWidth: hairline, borderColor: '#C6D6E2', backgroundColor: colors.surfaceRaised, justifyContent: 'center' },
  waterText: { fontFamily: fonts.sansMedium, fontSize: 10.5, lineHeight: 14, color: '#56788F' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, marginTop: space.md },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.4, alignItems: 'center', justifyContent: 'center' },
  planned: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  cfg: { borderBottomWidth: hairline, borderBottomColor: colors.divider },
  cfgName: { flex: 1, marginLeft: space.md, minHeight: 56, justifyContent: 'center' },
  arrow: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  move: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: '#EFF1E8', borderRadius: radius.lg, paddingVertical: space.md, paddingHorizontal: space.lg, minHeight: 72 },
  moveIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
});
