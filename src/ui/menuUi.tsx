/**
 * My kitchen — piesele noi, în taburile existente:
 * importul de rețete, acțiunile pe o masă din meniu, „Ce gătim?”, lista de cumpărături din meniu.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import seed from '@/data/seedRecipes.json';
import seed64 from '@/data/seedRecipes64.json';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { kitchenProfile, markPrepared, portions, recipeMinutes } from '@/domain/kitchen';
import {
  buildGrocery, DINNER, moveMeal, pairedLunch, planWithPairing, removeWithPair, replaceMeal, setServings, shoppingMeals,
  startMenuGrocery, stopMenuGrocery, syncMenuGrocery,
} from '@/domain/menu';
import { applyRecipeUpdates, healthTags, CATEGORY_LABEL, CATEGORIES, importRecipes, isLightMealTag, mealTagsOf, previewRecipeImport, suggest, type RecipeImportPreview } from '@/domain/recipes';
import { fmtQty } from '@/domain/shopping';
import { addDays, toLocalDate } from '@/domain/time';
import type { LocalDate, MealPlan, Recipe } from '@/domain/types';
import { pickFile } from './attachments';
import { Button, StatusNote, T } from './components';
import { longDate, weekdayName } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, Stepper } from './kit';
import { useKitchenRun } from './kitchenUi';
import { useTaskSheet } from './TaskSheet';
import { colors, fonts, space } from './theme';

const MEALS = ['mic dejun', 'prânz', 'cină', 'gustare'];
const LUNCH_MEAL = 'prânz';

/* ---------- Copiere ---------- */

export async function copyText(text: string) {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return 'copied' as const; } catch { /* cade pe Share */ }
  }
  try { await Share.share({ message: text }); return 'shared' as const; } catch { return 'failed' as const; }
}

/* ---------- Import rețete ---------- */

function decode(dataUrl: string) {
  const bin = atob(dataUrl.split(',')[1] ?? '');
  return new TextDecoder('utf-8').decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function RecipeImportSheet({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const recipes = useCollection('recipes');
  const [text, setText] = useState('');
  const [prev, setPrev] = useState<RecipeImportPreview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [updated, setUpdated] = useState(0);
  const [busy, setBusy] = useState(false);
  const read = (raw: unknown) => {
    setErr(null); setPrev(null);
    try { setPrev(previewRecipeImport(recipes, typeof raw === 'string' ? JSON.parse(raw) : raw)); } catch (e) { setErr(e instanceof SyntaxError ? 'Textul nu e un JSON valid.' : (e as Error).message); }
  };
  const choose = async () => {
    try { const f = await pickFile('application/json,.json,text/plain'); if (f) read(decode(f.dataUrl)); } catch (e) { setErr((e as Error).message); }
  };
  if (done != null) {
    return (
      <BottomSheet title="Import gata" onClose={onClose} footer={<Button label="Închide" onPress={onClose} />}>
        <T style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.ink }}>{done} {done === 1 ? 'rețetă adăugată' : 'rețete adăugate'} în Cookbook{updated ? `, ${updated} actualizate` : ''}.</T>
        <T v="label" style={{ marginTop: space.sm }}>{updated ? 'Rețetele corectate și-au păstrat favoritele și istoricul. ' : ''}Celelalte rețete au rămas neatinse.</T>
      </BottomSheet>
    );
  }
  return (
    <BottomSheet title="Importă rețete" onClose={onClose} footer={prev && (prev.drafts.length || prev.updates?.length) ? (
      <Button label={busy ? 'Import…' : [prev.drafts.length ? `Importă ${prev.drafts.length} ${prev.drafts.length === 1 ? 'rețetă' : 'rețete'}` : '', prev.updates?.length ? `${prev.drafts.length ? 'și actualizează' : 'Actualizează'} ${prev.updates.length}` : ''].filter(Boolean).join(' ')} disabled={busy} onPress={async () => {
        setBusy(true);
        try { const n = await importRecipes(store, prev.drafts); setUpdated(await applyRecipeUpdates(store, prev.updates ?? [])); setDone(n); } catch (e) { setErr((e as Error).message); }
        setBusy(false);
      }} />
    ) : undefined}>
      <Pressable onPress={() => read(seed)} style={[kitStyles.row, { minHeight: 56 }]} accessibilityRole="button">
        <View style={{ flex: 1 }}>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Rețetele Ora ({(seed as { recipes: unknown[] }).recipes.length})</T>
          <T v="label" style={{ fontSize: 12 }}>Tradițional, italian, salate, la cuptor, bowls · 4 porții</T>
        </View>
        <T v="label" style={{ color: colors.ink }}>Alege</T>
      </Pressable>
      <Pressable onPress={() => read(seed64)} style={[kitStyles.row, { minHeight: 56 }]} accessibilityRole="button">
        <View style={{ flex: 1 }}>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Rețete rapide · max. 45 min ({(seed64 as { recipes: unknown[] }).recipes.length})</T>
          <T v="label" style={{ fontSize: 12 }}>Mic dejun, prânz la birou, cină, gustări · fără soia, năut, linte, curry, măsline</T>
        </View>
        <T v="label" style={{ color: colors.ink }}>Alege</T>
      </Pressable>
      <Pressable onPress={choose} style={[kitStyles.row, { minHeight: 52 }]} accessibilityRole="button">
        <T v="body" style={{ flex: 1 }}>Din fișier JSON</T>
        <T v="label" style={{ color: colors.ink }}>Alege fișierul</T>
      </Pressable>
      <Field label="…sau lipește JSON-ul">
        <Input value={text} onChangeText={setText} multiline placeholder='{"recipes": [ … ]}' accessibilityLabel="JSON rețete" style={{ minHeight: 80 }} />
      </Field>
      {text.trim() ? <View style={{ alignSelf: 'flex-start' }}><Button label="Verifică" variant="ghost" onPress={() => read(text)} /></View> : null}
      {err ? <StatusNote>{err}</StatusNote> : null}
      {prev ? (
        <View style={{ marginTop: space.md }}>
          <T v="body">{prev.drafts.length ? `${prev.drafts.length} rețete noi` : prev.updates?.length ? 'Nicio rețetă nouă' : 'Nimic nou de importat.'}{prev.updates?.length ? ` · ${prev.updates.length} corectate (se actualizează)` : ''}{prev.duplicates.length ? ` · ${prev.duplicates.length} există deja (sar peste ele)` : ''}{prev.invalid ? ` · ${prev.invalid} fără nume` : ''}</T>
          {Object.entries(prev.byCategory).map(([c, n]) => <T key={c} v="label" style={{ fontSize: 13 }}>{c}: {n}</T>)}
        </View>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Alege o rețetă (pentru înlocuire / plan) ---------- */

export function RecipePicker({ value, onChange, recipes, meal, freeText }: { value: string | null; onChange: (id: string | null) => void; recipes: Recipe[]; meal?: string; freeText?: { value: string; onChange: (s: string) => void } }) {
  // Cu `freeText`, același câmp caută în Cookbook și ține numele mesei fără rețetă — nu mai scrii de două ori.
  const [ownQ, setOwnQ] = useState('');
  const q = freeText ? freeText.value : ownQ;
  const setQ = freeText ? freeText.onChange : setOwnQ;
  const [cat, setCat] = useState<string | null>(null);
  // La mic dejun / gustare arătăm întâi rețetele etichetate așa; la prânz și cină le trimitem la final.
  const light = meal && isLightMealTag(meal) ? meal : null;
  const hasLight = !!light && recipes.some((r) => mealTagsOf(r).includes(light));
  const [onlyMeal, setOnlyMeal] = useState(hasLight);
  const f = q.trim().toLowerCase();
  const rank = (r: Recipe) => (light ? (mealTagsOf(r).includes(light) ? 0 : 1) : mealTagsOf(r).length ? 1 : 0);
  const list = recipes.filter((r) => (!cat || r.category === cat) && (!f || r.title.toLowerCase().includes(f)) && (!onlyMeal || !light || mealTagsOf(r).includes(light)))
    .sort((a, b) => rank(a) - rank(b) || Number(!!b.favorite) - Number(!!a.favorite) || a.title.localeCompare(b.title, 'ro'));
  const cats = CATEGORIES.filter((c) => recipes.some((r) => r.category === c));
  return (
    <View>
      {freeText || recipes.length > 6 ? <Input value={q} onChangeText={setQ} placeholder={freeText ? 'Caută în Cookbook sau scrie ce mănânci' : 'Caută în Cookbook'} maxLength={freeText ? 80 : undefined} accessibilityLabel={freeText ? 'Rețeta sau masa' : 'Caută rețeta'} /> : null}
      {freeText && !value && f ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>{list.length ? `Alege din listă sau lasă așa — se adaugă ca „${q.trim()}”.` : `Nu e în Cookbook — se adaugă ca „${q.trim()}”.`}</T> : null}
      {hasLight || cats.length > 1 ? <View style={{ marginTop: space.sm }}><Chips>{hasLight ? <Chip small label={`Pentru ${light}`} selected={onlyMeal} onPress={() => setOnlyMeal(!onlyMeal)} /> : null}{(onlyMeal && hasLight ? [] : cats).map((c) => <Chip key={c} small label={CATEGORY_LABEL[c]} selected={cat === c} onPress={() => setCat(cat === c ? null : c)} />)}</Chips></View> : null}
      <View style={{ marginTop: space.xs }}>
        {list.slice(0, 12).map((r) => (
          <Pressable key={r.id} onPress={() => onChange(value === r.id ? null : r.id)} style={[styles.pick, value === r.id && styles.pickOn]} accessibilityRole="radio" accessibilityState={{ selected: value === r.id }}>
            <T v="body" style={{ flex: 1 }} numberOfLines={1}>{r.favorite ? '♥ ' : ''}{r.title}</T>
            <T v="label" style={{ fontSize: 12 }}>{recipeMinutes(r) ? `${recipeMinutes(r)} min` : ''}</T>
          </Pressable>
        ))}
        {list.length > 12 ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>+{list.length - 12} — caută după nume</T> : null}
      </View>
    </View>
  );
}

/* ---------- Acțiuni pe o masă ---------- */

export function MealSheet({ meal: m, onClose }: { meal: MealPlan; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useKitchenRun();
  const today = toLocalDate(new Date(), profile.timezone);
  const recipes = useCollection('recipes').filter((r) => !r.deletedAt);
  const meals = useCollection('mealPlans');
  const r = recipes.find((x) => x.id === m.recipeId);
  const pair = pairedLunch(meals, m);
  const source = m.leftoverOf ? meals.find((x) => x.id === m.leftoverOf && !x.deletedAt) : null;
  const [mode, setMode] = useState<'main' | 'replace' | 'move'>('main');
  const [pick, setPick] = useState<string | null>(null);
  const [date, setDate] = useState(m.date);
  const [slot, setSlot] = useState(m.meal);
  const [srv, setSrv] = useState(m.servings);
  const servingsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeServings = (v: number) => {
    setSrv(v);
    if (servingsTimer.current) clearTimeout(servingsTimer.current);
    servingsTimer.current = setTimeout(() => { run(() => setServings(store, m, v)); }, 400);
  };
  useEffect(() => () => { if (servingsTimer.current) clearTimeout(servingsTimer.current); }, []);

  if (mode === 'replace') {
    return (
      <BottomSheet title="Înlocuiește" onClose={onClose} footer={<Button label="Înlocuiește" disabled={!pick} onPress={async () => { const x = recipes.find((y) => y.id === pick); if (x && await run(() => replaceMeal(store, m, x), pair ? 'Înlocuit — și prânzul de a doua zi.' : 'Înlocuit.')) onClose(); }} />}>
        <T v="label" style={{ marginBottom: space.sm }}>În loc de {m.title}</T>
        <RecipePicker value={pick} onChange={setPick} recipes={recipes.filter((x) => x.id !== m.recipeId)} meal={m.meal} />
      </BottomSheet>
    );
  }
  if (mode === 'move') {
    return (
      <BottomSheet title="Mută" onClose={onClose} footer={<Button label="Mută" onPress={async () => { if (await run(() => moveMeal(store, m, date, slot), 'Mutat.')) onClose(); }} />}>
        <Field label="Ziua"><DateField value={date} onChange={(v) => setDate(v ?? today)} label="Ziua" defaultDate={m.date} emptyLabel="Azi" /></Field>
        <Field label="Masa"><Chips>{MEALS.map((x) => <Chip key={x} small label={x} selected={slot === x} onPress={() => setSlot(x)} />)}</Chips></Field>
        {pair && !pair.prepared ? <T v="label" style={{ fontSize: 12 }}>{slot === DINNER ? 'Prânzul din cina asta se mută pe ziua de după.' : 'Nu mai e cină, așa că prânzul de a doua zi se scoate.'}</T> : null}
      </BottomSheet>
    );
  }
  return (
    <BottomSheet title={m.title || "Masă"} onClose={onClose}>
      <T v="label">{weekdayName(m.date)}, {longDate(m.date)} · {m.meal}{r && recipeMinutes(r) ? ` · ${recipeMinutes(r)} min` : ''}</T>
      {source ? <T v="label" style={{ marginTop: 4, color: colors.sage }}>Din cina de {weekdayName(source.date).toLowerCase()} — nu adaugă ingrediente.</T> : null}
      {m.meal === LUNCH_MEAL && r ? <T v="label" style={{ marginTop: 4, fontSize: 12 }}>{healthTags(r).includes('healthy_fats') ? 'Conține grăsimi sănătoase — potrivit pentru vitamina D de la prânz.' : 'Pentru vitamina D de la prânz, adaugă ceva cu grăsimi sănătoase (ulei de măsline, avocado, nuci).'}</T> : null}
      {pair ? <T v="label" style={{ marginTop: 4 }}>Devine prânzul de {weekdayName(pair.date).toLowerCase()} ({portions(pair.servings)}).</T> : null}
      {!m.leftoverOf ? (
        <Field label="Porții" hint={r ? 'Ingredientele și lista se recalculează.' : undefined}>
          <Stepper value={srv} onChange={changeServings} min={1} max={30} label="porțiile" />
        </Field>
      ) : null}
      <View style={[kitStyles.actions, { marginTop: space.lg }]}>
        {r ? <Button label="Rețeta" variant="ghost" onPress={() => { onClose(); router.push({ pathname: '/kitchen/[id]', params: { id: r.id, servings: String(m.servings) } }); }} /> : null}
        {m.meal !== 'mic dejun' && m.meal !== 'gustare' ? <Button label={m.prepared ? 'Negătit' : 'Am gătit'} variant={m.prepared ? 'ghost' : 'primary'} onPress={async () => { if (await run(() => markPrepared(store, m, !m.prepared), m.prepared ? 'Redeschis.' : 'Poftă bună!')) onClose(); }} /> : null}
        {!m.leftoverOf ? <Button label="Înlocuiește" variant="ghost" onPress={() => setMode('replace')} /> : null}
        <Button label="Mută" variant="ghost" onPress={() => setMode('move')} />
        <Button label="Scoate" variant="danger" onPress={async () => { if (await run(() => removeWithPair(store, m), 'Scos din meniu.')) onClose(); }} />
      </View>
    </BottomSheet>
  );
}

/* ---------- Ce gătim? ---------- */

const TIMES = [20, 30, 45];

export function WhatToCook({ date }: { date: LocalDate }) {
  const store = useStore();
  const profile = useProfile();
  const run = useKitchenRun();
  const k = kitchenProfile(profile);
  const recipes = useCollection('recipes').filter((r) => !r.deletedAt);
  const meals = useCollection('mealPlans');
  const inventory = useCollection('inventory');
  const [open, setOpen] = useState(false);
  const [max, setMax] = useState(45);
  const [have, setHave] = useState('');
  const [seed, setSeed] = useState(0);
  const [seen, setSeen] = useState<string[]>([]);
  const list = useMemo(() => suggest(recipes, meals, {
    date, avoid: [...k.exclusions, ...(k.allergies ?? [])], maxMinutes: max, available: have.split(',').map((x) => x.trim()).filter(Boolean), inventory: k.inventoryEnabled ? inventory : [], exclude: seen, seed,
  }, 3), [recipes, meals, date, max, have, inventory, k.inventoryEnabled, seen, seed]);
  if (!recipes.length) return null;
  // prima seară liberă începând de azi (nu pune două cine în aceeași zi)
  const target = Array.from({ length: 7 }, (_, i) => addDays(date, i)).find((d) => !meals.some((m) => !m.deletedAt && m.date === d && m.meal === DINNER)) ?? date;
  const when = target === date ? 'la cină' : target === addDays(date, 1) ? 'mâine seară' : `${weekdayName(target).toLowerCase()} seara`;
  return (
    <View style={styles.cook}>
      <Pressable onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <T style={{ flex: 1, fontFamily: fonts.serifItalic, fontSize: 20, color: colors.ink }}>Ce gătim?</T>
        <T v="label" style={{ color: colors.ink }}>{open ? 'Închide' : 'Idei'}</T>
      </Pressable>
      {open ? (
        <View>
          <Chips>{TIMES.map((t) => <Chip key={t} small label={`≤ ${t} min`} selected={max === t} onPress={() => setMax(t)} />)}</Chips>
          <View style={{ marginTop: space.sm }}><Input value={have} onChangeText={setHave} placeholder="Am în casă… (opțional, ex. dovlecei, ouă)" accessibilityLabel="Ce ai în casă" /></View>
          {list.map(({ recipe: r, reasons }) => (
            <View key={r.id} style={[kitStyles.row, { alignItems: 'flex-start', paddingVertical: space.sm }]}>
              <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/kitchen/[id]', params: { id: r.id } })} accessibilityRole="button">
                <T v="body" style={{ fontFamily: fonts.sansMedium }}>{r.title}</T>
                <T v="label" style={{ fontSize: 12 }}>{[r.category ? CATEGORY_LABEL[r.category] : '', ...reasons].filter(Boolean).join(' · ')}</T>
              </Pressable>
              <Pressable onPress={() => run(() => planWithPairing(store, { date: target, meal: DINNER, recipeId: r.id, servings: k.dinnerServings ?? 4 }, { tz: profile.timezone }), `Pus ${when}${k.pairLunch !== false ? ' — și prânzul de a doua zi' : ''}.`)} style={styles.put} accessibilityRole="button" accessibilityLabel={`Pune ${r.title} ${when}`}>
                <T v="label" style={{ color: colors.ink, fontSize: 13 }}>{target === date ? 'Pune la cină' : `+ ${when}`}</T>
              </Pressable>
            </View>
          ))}
          {!list.length ? <T v="label" style={{ marginTop: space.sm }}>Nimic potrivit în {max} min. Încearcă un timp mai mare.</T> : null}
          {list.length ? <Pressable onPress={() => { setSeen([...seen, ...list.map((x) => x.recipe.id)].slice(-12)); setSeed(seed + 1); }} style={{ minHeight: 40, justifyContent: 'center' }} accessibilityRole="button"><T v="label" style={{ color: colors.ink }}>Alte idei</T></Pressable> : null}
        </View>
      ) : null}
    </View>
  );
}

/* ---------- Lista de cumpărături din meniu ---------- */

export function MenuGrocerySheet({ from: from0, to: to0, onClose }: { from: LocalDate; to: LocalDate; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const k = kitchenProfile(profile);
  const recipes = useCollection('recipes');
  const meals = useCollection('mealPlans');
  const today = toLocalDate(new Date(), profile.timezone);
  const [from, setFrom] = useState(k.menuGrocery?.enabled ? k.menuGrocery.from : (from0 < today ? today : from0));
  const [to, setTo] = useState(k.menuGrocery?.enabled ? k.menuGrocery.to : to0);
  const [home, setHome] = useState<string[]>(k.menuGrocery?.enabled ? k.menuGrocery.excluded : []);
  const chosen = shoppingMeals(meals, from, to);
  const lines = buildGrocery(chosen, recipes);
  const leftovers = meals.filter((m) => !m.deletedAt && m.leftoverOf && m.date >= from && m.date <= to).length;
  const groups = [...new Set(lines.map((l) => l.category))];
  const base = (key: string) => key.split('#')[0];
  const go = async () => {
    try {
      const x = await startMenuGrocery(store, from, to, home);
      notify(`Lista e în Shopping: ${x.added} noi${x.updated ? `, ${x.updated} actualizate` : ''}. Se ține la zi cu meniul.`);
      onClose();
    } catch (e) { notify((e as Error).message); }
  };
  return (
    <BottomSheet title="Cumpărături din meniu" onClose={onClose} footer={<Button label={k.menuGrocery?.enabled ? 'Actualizează lista' : 'Trimite în Shopping'} onPress={go} disabled={!lines.length} />}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label="De la"><DateField value={from} onChange={(v) => setFrom(v ?? today)} label="De la" defaultDate={today} /></Field></View>
        <View style={{ flex: 1 }}><Field label="Până la"><DateField value={to} onChange={(v) => setTo(v ?? addDays(today, 6))} label="Până la" defaultDate={addDays(today, 6)} /></Field></View>
      </View>
      <T v="label" style={{ fontSize: 12 }}>{chosen.length} {chosen.length === 1 ? 'masă' : 'mese'} cu rețetă{leftovers ? ` · ${leftovers === 1 ? 'un prânz' : `${leftovers} prânzuri`} din cina de ieri (fără ingrediente în plus)` : ''}. Atinge ce ai deja acasă.</T>
      {!lines.length ? <StatusNote>Nu sunt mese cu rețetă negătite în perioada asta.</StatusNote> : null}
      {groups.map((g) => (
        <View key={g} style={{ marginTop: space.md }}>
          <T v="meta">{g}</T>
          {lines.filter((l) => l.category === g).map((l) => {
            const off = home.includes(base(l.key));
            return (
              <Pressable key={l.key} onPress={() => setHome(off ? home.filter((x) => x !== base(l.key)) : [...home, base(l.key)])} style={[kitStyles.row, { minHeight: 44 }]} accessibilityRole="checkbox" accessibilityState={{ checked: !off }} accessibilityLabel={`${l.name}${off ? ', am acasă' : ''}`}>
                <T v="body" style={[{ flex: 1 }, off && { color: colors.faint, textDecorationLine: 'line-through' }]}>{fmtQty(l) ? `${fmtQty(l)} ` : ''}{l.name}</T>
                <T v="label" style={{ fontSize: 12 }}>{off ? 'am acasă' : l.from.length > 1 ? `${l.from.length} rețete` : ''}</T>
              </Pressable>
            );
          })}
        </View>
      ))}
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Condimentele de cămară (sare, piper…) nu intră pe listă. Când schimbi meniul, lista se actualizează singură; ce ai bifat sau adăugat tu rămâne.</T>
      {k.menuGrocery?.enabled ? <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label="Oprește actualizarea automată" variant="ghost" onPress={async () => { await stopMenuGrocery(store); notify('Lista nu se mai actualizează din meniu.'); onClose(); }} /></View> : null}
    </BottomSheet>
  );
}

/** Ține lista la zi când se schimbă meniul sau rețetele (doar dacă ai pornit lista din meniu). */
export function MenuGrocerySync() {
  const store = useStore();
  const profile = useProfile();
  const meals = useCollection('mealPlans');
  const recipes = useCollection('recipes');
  const k = kitchenProfile(profile);
  const g = k.menuGrocery;
  const sig = g?.enabled ? JSON.stringify([g.from, g.to, g.excluded, meals.filter((m) => !m.deletedAt && m.date >= g.from && m.date <= g.to).map((m) => [m.id, m.recipeId, m.servings, m.prepared, m.leftoverOf]), recipes.length, recipes.reduce((s, r) => (s > (r.updatedAt ?? '') ? s : r.updatedAt ?? ''), '')]) : '';
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!sig) { last.current = null; return; }
    if (last.current === null) { last.current = sig; return; } // la pornire nu atinge lista
    if (last.current === sig) return;
    last.current = sig;
    const t = setTimeout(() => { syncMenuGrocery(store).catch(() => undefined); }, 600);
    return () => clearTimeout(t);
  }, [sig, store]);
  return null;
}

const styles = StyleSheet.create({
  pick: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.sm, borderRadius: 8 },
  pickOn: { backgroundColor: colors.surfaceMilo },
  cook: { marginTop: space.xl, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  put: { minHeight: 36, paddingHorizontal: space.sm, justifyContent: 'center' },
});
