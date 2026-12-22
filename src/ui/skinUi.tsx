/**
 * Piese pentru Skin Ritual: calendarul săptămânii, pasul unei rutine, editorul de rutine
 * (cu drag & drop), selectorul de produse și cardul compact de pe Today.
 * Folosește doar culorile din temă (compatibil cu o viitoare temă întunecată).
 */
import { router } from 'expo-router';
import { Check, ChevronLeft, ChevronRight, GripVertical, Plus, Repeat, Sparkles, Trash2 } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Pressable, StyleSheet, View, type GestureResponderEvent, type PanResponderGestureState } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useProfile } from '@/data/StoreProvider';
import {
  CATEGORY_LABEL, checkRoutine, currentSlot, dayProgress, DAY_SHORT, LEVEL_LABEL, SLOT_LABEL, skinData, STATUS_LABEL,
  type SkinData, type SkinWarning,
} from '@/domain/skin';
import { addDays, toLocalDate, toLocalTime } from '@/domain/time';
import type { LocalDate, SkinProduct, SkinSlot, SkinStep } from '@/domain/types';
import { Button, T } from './components';
import { BottomSheet, Chip, Chips, Input, kitStyles, ProgressBar } from './kit';
import { colors, fonts, hairline, radius, space } from './theme';

export const SKIN_ACCENT = colors.lavender;

export function useSkinData(): SkinData {
  const products = useCollection('skinProducts');
  const schedules = useCollection('skinSchedules');
  const routines = useCollection('skinRoutines');
  const logs = useCollection('skinDayLogs');
  const settings = useCollection('skinSettings');
  const diary = useCollection('skinDiary');
  return useMemo(() => {
    const m: Record<string, unknown[]> = { skinProducts: products, skinSchedules: schedules, skinRoutines: routines, skinDayLogs: logs, skinSettings: settings, skinDiary: diary };
    return skinData((k) => m[k] ?? []);
  }, [products, schedules, routines, logs, settings, diary]);
}

/* ---------- Calendar săptămânal ---------- */

export function WeekStrip({ d, weekStart, selected, today, onSelect, onShift }: { d: SkinData; weekStart: LocalDate; selected: LocalDate; today: LocalDate; onSelect: (x: LocalDate) => void; onShift: (dir: -1 | 1) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  return (
    <View style={s.week}>
      <Pressable onPress={() => onShift(-1)} accessibilityRole="button" accessibilityLabel="Săptămâna anterioară" style={s.arrow}><ChevronLeft size={20} color={colors.muted} strokeWidth={1.5} /></Pressable>
      {days.map((date) => {
        const p = dayProgress(d, date);
        const isSel = date === selected, isToday = date === today, future = date > today;
        return (
          <Pressable key={date} onPress={() => onSelect(date)} accessibilityRole="button" accessibilityState={{ selected: isSel }}
            accessibilityLabel={`${DAY_SHORT[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${Number(date.slice(8))}${isToday ? ', azi' : ''}: ${p.completeSlots} din 2 rutine`}
            style={[s.day, isSel && { backgroundColor: colors.surfaceMilo }]}>
            <T v="meta" style={{ fontSize: 10, color: isToday ? colors.ink : colors.muted }}>{DAY_SHORT[new Date(`${date}T12:00:00Z`).getUTCDay()]}</T>
            <View style={[s.num, isToday && { borderColor: colors.ink, borderWidth: 1.2 }]}>
              <T style={{ fontFamily: isSel ? fonts.sansSemi : fonts.sans, fontSize: 15, color: future && !isSel ? colors.faint : colors.ink }}>{Number(date.slice(8))}</T>
            </View>
            <View style={{ flexDirection: 'row', gap: 3 }}>
              {(['morning', 'evening'] as const).map((sl) => {
                const pr = p[sl];
                const has = p.resolved[sl].steps.length > 0;
                return <View key={sl} style={[s.dot, !has ? { opacity: 0 } : pr.complete ? { backgroundColor: SKIN_ACCENT, borderColor: SKIN_ACCENT } : pr.started ? { backgroundColor: colors.surfaceRaised, borderColor: SKIN_ACCENT } : null]} />;
              })}
            </View>
          </Pressable>
        );
      })}
      <Pressable onPress={() => onShift(1)} accessibilityRole="button" accessibilityLabel="Săptămâna următoare" style={s.arrow}><ChevronRight size={20} color={colors.muted} strokeWidth={1.5} /></Pressable>
    </View>
  );
}

/* ---------- Produs: miniatură ---------- */

export function ProductThumb({ p, size = 44 }: { p?: SkinProduct; size?: number }) {
  if (p?.photo?.dataUrl) return <Image source={{ uri: p.photo.dataUrl }} style={{ width: size, height: size, borderRadius: radius.sm }} accessibilityIgnoresInvertColors accessibilityLabel={`Fotografie ${p.name}`} />;
  return (
    <View style={{ width: size, height: size, borderRadius: radius.sm, backgroundColor: colors.surfaceMilo, alignItems: 'center', justifyContent: 'center' }}>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: size * 0.42, color: colors.muted }}>{(p?.brand || p?.name || '?').slice(0, 1)}</T>
    </View>
  );
}

/* ---------- Un pas al rutinei ---------- */

export function StepRow({ step, index, product, state, onToggle, onSkip, onOpen, disabled }: {
  step: SkinStep; index: number; product?: SkinProduct; state: 'done' | 'skipped' | 'none';
  onToggle: () => void; onSkip: () => void; onOpen: () => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const done = state === 'done', skipped = state === 'skipped';
  return (
    <View style={[s.step, skipped && { opacity: 0.55 }]}>
      <Pressable onPress={onToggle} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled }} accessibilityLabel={`Pasul ${index + 1}: ${product?.name ?? 'produs șters'}`} style={s.checkHit}>
        <View style={[s.check, done && { backgroundColor: SKIN_ACCENT, borderColor: SKIN_ACCENT }]}>{done ? <Check size={15} color={colors.onPrimary} strokeWidth={2.4} /> : <T v="label" style={{ fontSize: 12 }}>{index + 1}</T>}</View>
      </Pressable>
      <Pressable onPress={() => setOpen((x) => !x)} style={{ flex: 1 }} accessibilityRole="button" accessibilityHint="Arată instrucțiunile">
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <ProductThumb p={product} size={40} />
          <View style={{ flex: 1 }}>
            <T v="body" style={[{ fontFamily: fonts.sansMedium }, (done || skipped) && { textDecorationLine: skipped ? 'line-through' : 'none' }]} numberOfLines={2}>{product?.name ?? 'Produs șters'}</T>
            <T v="label" style={{ fontSize: 12 }} numberOfLines={1}>
              {[product?.brand, product ? CATEGORY_LABEL[product.category] : null, step.optional ? 'opțional' : null, skipped ? 'omis' : null].filter(Boolean).join(' · ')}
            </T>
          </View>
        </View>
        {(open || step.note) ? (
          <View style={{ marginTop: space.sm, marginLeft: 52 }}>
            {step.note ? <T v="label" style={{ fontStyle: 'italic', color: colors.ink }}>{step.note}</T> : null}
            {open && product?.amount ? <T v="label">Cantitate: {product.amount}</T> : null}
            {open && product?.usage ? <T v="label">{product.usage}</T> : null}
            {open ? (
              <View style={{ flexDirection: 'row', gap: space.lg, marginTop: 4 }}>
                <Pressable onPress={onSkip} disabled={disabled} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>{skipped ? 'Anulează omiterea' : 'Omite azi'}</T></Pressable>
                {product ? <Pressable onPress={onOpen} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>Fișa produsului ›</T></Pressable> : null}
              </View>
            ) : null}
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

/* ---------- Avertizări ---------- */

const LEVEL_COLOR: Record<SkinWarning['level'], string> = { safety: colors.warning, caution: colors.warmGold, preference: colors.lavender, info: colors.sea };

export function Warnings({ items }: { items: SkinWarning[] }) {
  if (!items.length) return null;
  return (
    <View style={[s.warn, { marginTop: space.md }]}>
      {items.map((w, i) => (
        <View key={w.key + w.text} style={[{ flexDirection: 'row', gap: space.sm }, i > 0 && { marginTop: space.sm }]} accessibilityRole="text">
          <View style={[s.warnBar, { backgroundColor: LEVEL_COLOR[w.level] }]} />
          <View style={{ flex: 1 }}>
            <T v="meta" style={{ fontSize: 10, color: LEVEL_COLOR[w.level] }}>{LEVEL_LABEL[w.level]}</T>
            <T v="label" style={{ color: colors.ink }}>{w.text}</T>
          </View>
        </View>
      ))}
    </View>
  );
}

/* ---------- Selector de produse ---------- */

export function ProductPicker({ products, title = 'Alege un produs', onPick, onClose, exclude = [] }: { products: SkinProduct[]; title?: string; onPick: (p: SkinProduct) => void; onClose: () => void; exclude?: string[] }) {
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const list = products
    .filter((p) => !p.deletedAt && !exclude.includes(p.id))
    .filter((p) => showAll || (p.status !== 'finished' && p.status !== 'expired'))
    .filter((p) => !q.trim() || `${p.name} ${p.brand ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'in_use' ? -1 : 1));
  return (
    <BottomSheet title={title} onClose={onClose}>
      <Input value={q} onChangeText={setQ} placeholder="Caută după nume sau brand" accessibilityLabel="Caută produs" />
      <Chips><Chip small label="Include terminate / expirate" selected={showAll} onPress={() => setShowAll((x) => !x)} /></Chips>
      {list.map((p) => (
        <Pressable key={p.id} onPress={() => onPick(p)} accessibilityRole="button" style={kitStyles.row}>
          <ProductThumb p={p} size={36} />
          <View style={{ flex: 1 }}>
            <T v="body">{p.name}</T>
            <T v="label" style={{ fontSize: 12 }}>{[p.brand, CATEGORY_LABEL[p.category], p.status !== 'in_use' ? STATUS_LABEL[p.status].toLowerCase() : null].filter(Boolean).join(' · ')}</T>
          </View>
        </Pressable>
      ))}
      {!list.length ? <T v="label" style={{ marginTop: space.md }}>Niciun produs găsit.</T> : null}
      <View style={{ marginTop: space.md }}><Button label="Produs nou" variant="ghost" onPress={() => { onClose(); router.push({ pathname: '/skin/product/[id]', params: { id: 'new' } }); }} /></View>
    </BottomSheet>
  );
}

/* ---------- Editor de rutină (drag & drop) ---------- */

export function RoutineEditor({ title, slot, initial, products, onSave, onClose, footerNote }: {
  title: string; slot: SkinSlot; initial: SkinStep[]; products: SkinProduct[]; onSave: (steps: SkinStep[]) => Promise<void> | void; onClose: () => void; footerNote?: string;
}) {
  const [steps, setSteps] = useState<SkinStep[]>(() => initial.map((x) => ({ ...x })));
  const [picker, setPicker] = useState<{ mode: 'add' } | { mode: 'replace'; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pm = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const warnings = checkRoutine(slot, steps, products);

  const move = (from: number, to: number) => setSteps((xs) => {
    if (to < 0 || to >= xs.length || from === to) return xs;
    const next = [...xs];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    return next;
  });
  const save = async () => {
    setBusy(true); setErr(null);
    try { await onSave(steps); onClose(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <BottomSheet title={title} onClose={onClose} footer={
      <View style={{ paddingTop: space.sm }}>
        {err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}
        <Button label={busy ? 'Se salvează…' : 'Salvează'} disabled={busy} onPress={save} />
      </View>
    }>
      <T v="label" style={{ marginBottom: space.sm }}>Trage de ⋮⋮ ca să schimbi ordinea. {footerNote ?? ''}</T>
      <DragList
        items={steps}
        onMove={move}
        render={(st, i, handle) => {
          const p = pm.get(st.productId);
          return (
            <View style={s.editRow}>
              {handle}
              <T v="label" style={{ width: 18 }}>{i + 1}</T>
              <ProductThumb p={p} size={34} />
              <View style={{ flex: 1 }}>
                <T v="body" numberOfLines={1}>{p?.name ?? 'Produs șters'}</T>
                <View style={{ flexDirection: 'row', gap: space.md, marginTop: 2 }}>
                  <Pressable onPress={() => setSteps((xs) => xs.map((x) => (x.id === st.id ? { ...x, optional: !x.optional } : x)))} accessibilityRole="switch" accessibilityState={{ checked: !!st.optional }} hitSlop={8}>
                    <T v="label" style={{ fontSize: 12, color: st.optional ? colors.ink : colors.muted, fontFamily: st.optional ? fonts.sansSemi : fonts.sans }}>{st.optional ? '✓ opțional' : 'opțional?'}</T>
                  </Pressable>
                  <Pressable onPress={() => setPicker({ mode: 'replace', id: st.id })} accessibilityRole="button" hitSlop={8}><T v="label" style={{ fontSize: 12 }}>înlocuiește</T></Pressable>
                </View>
              </View>
              <Pressable onPress={() => setSteps((xs) => xs.filter((x) => x.id !== st.id))} accessibilityRole="button" accessibilityLabel={`Elimină ${p?.name ?? 'pasul'}`} style={kitStyles.iconBtn}>
                <Trash2 size={18} color={colors.muted} strokeWidth={1.5} />
              </Pressable>
            </View>
          );
        }}
      />
      <Pressable onPress={() => setPicker({ mode: 'add' })} accessibilityRole="button" style={[kitStyles.row, { borderBottomWidth: 0 }]}>
        <Plus size={18} color={colors.ink} strokeWidth={1.5} />
        <T v="body">Adaugă un produs</T>
      </Pressable>
      <Warnings items={warnings} />
      {picker ? (
        <ProductPicker
          products={products}
          title={picker.mode === 'add' ? 'Adaugă un produs' : 'Înlocuiește cu'}
          onClose={() => setPicker(null)}
          onPick={(p) => {
            if (picker.mode === 'add') setSteps((xs) => [...xs, { id: newId(), productId: p.id, optional: false, note: null }]);
            else setSteps((xs) => xs.map((x) => (x.id === picker.id ? { ...x, productId: p.id } : x)));
            setPicker(null);
          }}
        />
      ) : null}
    </BottomSheet>
  );
}

/** Listă reordonabilă: mâner cu PanResponder (atingere și mouse) + acțiuni de accesibilitate. */
function DragList<T extends { id: string }>({ items, onMove, render }: { items: T[]; onMove: (from: number, to: number) => void; render: (it: T, i: number, handle: React.ReactNode) => React.ReactNode }) {
  const rowH = useRef(56);
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const state = useRef<{ index: number; base: number }>({ index: 0, base: 0 });
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  // Un singur PanResponder per pas (recrearea în timpul tragerii ar pierde gestul).
  const responders = useRef(new Map<string, ReturnType<typeof PanResponder.create>>());
  const responderFor = (id: string) => {
    const existing = responders.current.get(id);
    if (existing) return existing;
    const r = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        state.current = { index: itemsRef.current.findIndex((x) => x.id === id), base: 0 };
        setDrag({ id, dy: 0 });
      },
      onPanResponderMove: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
        const st = state.current;
        const rel = g.dy - st.base;
        const h = rowH.current;
        if (rel > h * 0.6 && st.index < itemsRef.current.length - 1) {
          moveRef.current(st.index, st.index + 1);
          state.current = { index: st.index + 1, base: st.base + h };
        } else if (rel < -h * 0.6 && st.index > 0) {
          moveRef.current(st.index, st.index - 1);
          state.current = { index: st.index - 1, base: st.base - h };
        }
        setDrag({ id, dy: g.dy - state.current.base });
      },
      onPanResponderRelease: () => setDrag(null),
      onPanResponderTerminate: () => setDrag(null),
    });
    responders.current.set(id, r);
    return r;
  };

  return (
    <View style={{ userSelect: 'none' } as object}>
      {items.map((it, i) => {
        const dragging = drag?.id === it.id;
        const handle = (
          <View
            {...responderFor(it.id).panHandlers}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Mută pasul ${i + 1}`}
            accessibilityActions={[{ name: 'increment', label: 'Mută mai jos' }, { name: 'decrement', label: 'Mută mai sus' }]}
            onAccessibilityAction={(e) => onMove(i, e.nativeEvent.actionName === 'increment' ? i + 1 : i - 1)}
            style={[s.handle, { touchAction: 'none', cursor: 'grab' } as object]}
          >
            <GripVertical size={18} color={colors.muted} strokeWidth={1.5} />
          </View>
        );
        return (
          <View key={it.id} onLayout={(e) => { if (i === 0) rowH.current = e.nativeEvent.layout.height; }}
            style={dragging ? { transform: [{ translateY: drag!.dy }], zIndex: 10, backgroundColor: colors.surfaceRaised, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 8, elevation: 4 } : undefined}>
            {render(it, i, handle)}
          </View>
        );
      })}
    </View>
  );
}

/* ---------- Today ---------- */

export function SkinTodayCard() {
  const profile = useProfile();
  const d = useSkinData();
  if (!d.schedules.length) return null;
  const now = new Date();
  const today = toLocalDate(now, profile.timezone);
  const slot = currentSlot(d, today, toLocalTime(now, profile.timezone));
  const p = dayProgress(d, today);
  const pr = p[slot];
  if (!p.resolved[slot].steps.length) return null;
  const label = pr.complete ? (slot === 'evening' || p.evening.complete ? 'Gata pentru azi ✓' : 'Morning gata ✓') : `${pr.handled} din ${pr.required} pași`;
  return (
    <Pressable onPress={() => router.push({ pathname: '/skin', params: { slot } })} accessibilityRole="button" accessibilityLabel={`Skin Ritual, ${SLOT_LABEL[slot]}: ${label}`} style={s.today}>
      <Sparkles size={18} color={SKIN_ACCENT} strokeWidth={1.5} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Skin Ritual · {SLOT_LABEL[slot]}</T>
          <T v="label" style={{ fontSize: 12 }}>{label}</T>
        </View>
        <T v="label" style={{ fontSize: 12, marginBottom: 6 }} numberOfLines={1}>{p.resolved.themes[slot]}</T>
        <ProgressBar value={pr.value} color={SKIN_ACCENT} height={4} />
      </View>
      <ChevronRight size={18} color={colors.muted} strokeWidth={1.4} />
    </Pressable>
  );
}

export function RoutineIcon() {
  return <Repeat size={16} color={colors.muted} strokeWidth={1.5} />;
}

const s = StyleSheet.create({
  week: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg },
  arrow: { width: 28, height: 64, alignItems: 'center', justifyContent: 'center' },
  day: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: radius.md, gap: 4, minHeight: 64 },
  num: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, borderWidth: 1, borderColor: colors.divider },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  checkHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -2 },
  check: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.2, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  warn: { backgroundColor: colors.surfaceRaised, borderRadius: radius.sm, padding: space.sm, borderWidth: hairline, borderColor: colors.divider },
  warnBar: { width: 3, borderRadius: 2 },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider, minHeight: 56 },
  handle: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  today: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderTopWidth: hairline, borderTopColor: colors.divider },
});
