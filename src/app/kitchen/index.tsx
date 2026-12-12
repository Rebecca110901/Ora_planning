/**
 * My kitchen. — Meniu (azi + săptămâna) · Cookbook · Cumpărături (mâncarea din Shopping) · Inventar (opțional) · Profil alimentar.
 */
import { router } from 'expo-router';
import { Check, ChevronLeft, ChevronRight, Heart, SlidersHorizontal, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { fmtMoney, parseAmount } from '@/domain/finance';
import {
  ingredientStatus, kitchenProfile, portions, mealCost, recipeMinutes, removeInventoryItem, saveKitchenProfile, scaleIngredients,
  setInventoryItem, upsertInventory, weekMeals,
} from '@/domain/kitchen';
import { activeLists, addItems, defaultList, fmtQty, toggleItem } from '@/domain/shopping';
import { isStaple } from '@/domain/inventory';
import { addDays, toLocalDate } from '@/domain/time';
import { buildGrocery, isMenuGroceryItem, removeWithPair, shoppingMeals } from '@/domain/menu';
import { avoidHits, CATEGORIES, CATEGORY_LABEL, detectProtein, filterRecipes, HEALTH_TAG_LABEL, HEALTH_TAGS, type HealthTag, lastCooked, PROTEINS, toggleFavorite } from '@/domain/recipes';
import type { KitchenProfile, MealPlan, Recipe, RecipeCategory } from '@/domain/types';
import { MiloAvatar } from '@/ui/brand';
import { Button, EditorialHeader, EmptyState, Screen, StatusNote, T } from '@/ui/components';
import { longDate, startOfWeek, weekdayName } from '@/ui/format';
import { BackButton, Chip, Chips, Field, Input, kitStyles, ProgressBar, Stat, Stepper, Tabs } from '@/ui/kit';
import { ImportSheet, PlanMealSheet, RecipeForm, useKitchenRun } from '@/ui/kitchenUi';
import { ReceiptInventorySheet } from '@/ui/inventoryUi';
import { MealSheet, MenuGrocerySheet, RecipeImportSheet, WhatToCook } from '@/ui/menuUi';
import { colors, fonts, hairline, radius, space } from '@/ui/theme';

type Tab = 'menu' | 'book' | 'shop' | 'inventory' | 'profile';

export default function KitchenScreen() {
  const [tab, setTab] = useState<Tab>('menu');
  return (
    <Screen bottomInset={64}>
      <BackButton />
      <EditorialHeader title="My kitchen." compact />
      <Tabs value={tab} onChange={(v) => setTab(v as Tab)} options={[{ value: 'menu', label: 'Meniu' }, { value: 'book', label: 'Cookbook' }, { value: 'shop', label: 'Cumpărături' }, { value: 'inventory', label: 'Inventar' }, { value: 'profile', label: 'Profil' }]} />
      {tab === 'menu' ? <Menu onTab={setTab} /> : null}
      {tab === 'book' ? <Cookbook /> : null}
      {tab === 'shop' ? <Groceries /> : null}
      {tab === 'inventory' ? <Inventory onTab={setTab} /> : null}
      {tab === 'profile' ? <Profile /> : null}
    </Screen>
  );
}

/* ---------- Meniu ---------- */

function Menu({ onTab }: { onTab: (t: Tab) => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useKitchenRun();
  const k = kitchenProfile(profile);
  const today = toLocalDate(new Date(), profile.timezone);
  const [weekStart, setWeekStart] = useState(startOfWeek(today, profile.weekStartsOn));
  const recipes = useCollection('recipes').filter((r) => !r.deletedAt);
  const meals = useCollection('mealPlans');
  const inventory = useCollection('inventory');
  const [plan, setPlan] = useState<{ date: string; meal: string } | null>(null);
  const [open, setOpen] = useState<MealPlan | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const week = weekMeals(meals, days[0], days[6]);
  const MEAL_ORDER = ['mic dejun', 'prânz', 'cină', 'gustare'];
  const slotRank = (x: string) => { const i = MEAL_ORDER.indexOf(x); return i < 0 ? MEAL_ORDER.length : i; };
  const todays = weekMeals(meals, today, today).sort((a, b) => slotRank(a.meal) - slotRank(b.meal));
  // la micul dejun și gustare nu urmărim „gătit / negătit”
  const cooks = (m: MealPlan) => m.meal !== 'mic dejun' && m.meal !== 'gustare';
  const R = (m: MealPlan) => (m.recipeId ? recipes.find((r) => r.id === m.recipeId) : undefined);
  const costs = week.map((m) => mealCost(m, recipes)).filter((x): x is number => x != null);
  const times = week.map((m) => R(m)).filter((r): r is Recipe => !!r && recipeMinutes(r) > 0).map(recipeMinutes);
  const plannedDays = new Set(week.map((m) => m.date)).size;
  const missingToday = todays.reduce((s, m) => { const r = R(m); return s + (r && k.inventoryEnabled ? ingredientStatus(scaleIngredients(r, m.servings), inventory, true).filter((x) => x.status === 'missing').length : 0); }, 0);
  const miloLine = !recipes.length ? 'Începe cu câteva rețete în Cookbook — apoi îți pot propune un meniu pe săptămână, cu buget și timp.'
    : !week.length ? 'Săptămâna nu are încă mese planificate. Vrei să-ți propun un meniu după preferințele tale?'
      : `Ai mese în ${plannedDays} din 7 zile${missingToday ? `; pentru azi lipsesc ${missingToday} ingrediente` : ''}.`;

  return (
    <View>
      <Pressable onPress={() => router.push({ pathname: '/milo', params: { draft: 'Propune-mi un meniu pentru săptămâna asta, după profilul meu alimentar, bugetul și timpul pe care-l am. Folosește rețetele mele unde se potrivește.' } })} style={styles.milo} accessibilityRole="button">
        <MiloAvatar size={34} animated={false} />
        <T v="label" style={{ flex: 1, color: colors.ink }}>{miloLine}</T>
      </Pressable>

      <View style={styles.stats}>
        <Stat value={costs.length ? fmtMoney(costs.reduce((s, x) => s + x, 0), 'RON', { decimals: false }) : '—'} label="Cost estimat" />
        <Stat value={`${plannedDays}/7`} label="Zile planificate" />
        <Stat value={times.length ? `${Math.round(times.reduce((s, x) => s + x, 0) / times.length)} min` : '—'} label="Timp mediu" />
      </View>
      {costs.length && costs.length < week.length ? <T v="label" style={{ fontSize: 12 }}>Costul include doar rețetele cu cost estimat.</T> : null}

      <WhatToCook date={today} />

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.xl }}>
        <Pressable onPress={() => setWeekStart(addDays(weekStart, -7))} accessibilityRole="button" accessibilityLabel="Săptămâna anterioară" style={kitStyles.iconBtn}><ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
        <T v="heading" style={{ flex: 1, textAlign: 'center', fontSize: 22 }}>Meniul săptămânii</T>
        <Pressable onPress={() => setWeekStart(addDays(weekStart, 7))} accessibilityRole="button" accessibilityLabel="Săptămâna următoare" style={kitStyles.iconBtn}><ChevronRight size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
      </View>
      <T v="label" style={{ textAlign: 'center', fontSize: 12, marginBottom: space.sm }}>{longDate(days[0])} – {longDate(days[6])}</T>
      {days.map((d) => (
        <View key={d} style={[styles.day, d === today && { borderLeftColor: colors.primary }]}>
          <T v="itemTitle" style={{ fontSize: 18 }}>{weekdayName(d)} <T v="label">{Number(d.slice(8))}</T></T>
          {k.meals.map((slot) => {
            const here = week.filter((m) => m.date === d && m.meal === slot);
            if (!here.length) {
              return (
                <Pressable key={slot} onPress={() => setPlan({ date: d, meal: slot })} style={styles.slot} accessibilityRole="button" accessibilityLabel={`Planifică ${slot} ${weekdayName(d)}`}>
                  <T v="label" style={{ width: 70, fontSize: 12 }}>{slot}</T>
                  <T v="label" style={{ color: colors.faint }}>+ adaugă</T>
                </Pressable>
              );
            }
            return here.map((m) => {
              const r = R(m);
              return (
                <View key={m.id} style={styles.slot}>
                  <T v="label" style={{ width: 70, fontSize: 12 }}>{slot}</T>
                  <Pressable style={{ flex: 1 }} onPress={() => setOpen(m)} accessibilityRole="button" accessibilityHint="Înlocuiește, mută, porții, gătit">
                    <T v="body" style={cooks(m) && m.prepared ? { color: colors.muted } : undefined}>{m.title}{cooks(m) && m.prepared ? ' ✓' : ''}</T>
                    <T v="label" style={{ fontSize: 12, color: m.leftoverOf ? colors.sage : colors.muted }}>{m.leftoverOf ? `din cina de ieri · ${portions(m.servings)}` : `${portions(m.servings)}${r && recipeMinutes(r) ? ` · ${recipeMinutes(r)} min` : ''}${m.cookTaskId ? ' · în Planner' : ''}`}</T>
                  </Pressable>
                  <Pressable onPress={() => run(() => removeWithPair(store, m), 'Scos din meniu.')} accessibilityRole="button" accessibilityLabel={`Scoate ${m.title}`} style={kitStyles.iconBtn}><Trash2 size={15} color={colors.muted} strokeWidth={1.5} /></Pressable>
                </View>
              );
            });
          })}
        </View>
      ))}
      <Pressable onPress={() => onTab('shop')} style={[kitStyles.row, { marginTop: space.md, minHeight: 52 }]} accessibilityRole="button">
        <View style={{ flex: 1 }}>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Lista de cumpărături din meniu</T>
          <T v="label" style={{ fontSize: 12 }}>{k.menuGrocery?.enabled ? `Se ține la zi · ${longDate(k.menuGrocery.from)} – ${longDate(k.menuGrocery.to)}` : 'Ingredientele însumate, pe raioane, fără dubluri.'}</T>
        </View>
        <ChevronRight size={18} color={colors.muted} strokeWidth={1.5} />
      </Pressable>
      <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Mesele afișate (mic dejun, prânz, cină, gustare) le alegi în Profil.</T>
      {plan ? <PlanMealSheet date={plan.date} meal={plan.meal} onClose={() => setPlan(null)} /> : null}
      {open ? <MealSheet meal={open} onClose={() => setOpen(null)} /> : null}
      {!recipes.length ? <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Mergi la Cookbook" variant="ghost" onPress={() => onTab('book')} /></View> : null}
    </View>
  );
}

/* ---------- Cookbook ---------- */

const TIME_FILTERS = [25, 35, 45];

function Cookbook() {
  const store = useStore();
  const run = useKitchenRun();
  const recipes = useCollection('recipes').filter((r) => !r.deletedAt);
  const meals = useCollection('mealPlans');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<RecipeCategory | null>(null);
  const [protein, setProtein] = useState<string | null>(null);
  const [maxMinutes, setMaxMinutes] = useState<number | null>(null);
  const [favorites, setFavorites] = useState(false);
  const [tag, setTag] = useState<HealthTag | null>(null);
  const kp = kitchenProfile(useProfile());
  const avoid = [...kp.exclusions, ...(kp.allergies ?? [])];
  const [filters, setFilters] = useState(false);
  const [form, setForm] = useState(false);
  const [imp, setImp] = useState(false);
  const [jsonImp, setJsonImp] = useState(false);
  const list = filterRecipes(recipes, { q, category, protein, maxMinutes, favorites, tag });
  const proteins = PROTEINS.filter((p) => recipes.some((r) => detectProtein(r) === p));
  const active = [protein, maxMinutes, favorites || null, tag].filter(Boolean).length;
  const presentCats = CATEGORIES.filter((c) => recipes.some((r) => r.category === c));
  const groups: { key: string; label: string; items: Recipe[] }[] = [
    ...CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABEL[c], items: list.filter((r) => r.category === c) })),
    { key: 'none', label: 'Alte rețete', items: list.filter((r) => !r.category) },
  ].filter((g) => g.items.length);
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', marginBottom: space.md }}>
        <Button label="Rețetă nouă" onPress={() => setForm(true)} />
        <Button label="Importă" variant="ghost" onPress={() => setJsonImp(true)} />
        <Button label="Din link" variant="ghost" onPress={() => setImp(true)} />
      </View>
      {recipes.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ flex: 1 }}><Input value={q} onChangeText={setQ} placeholder="Caută rețete sau ingrediente" accessibilityLabel="Caută rețete" /></View>
          <Pressable onPress={() => setFilters(!filters)} style={kitStyles.iconBtn} accessibilityRole="button" accessibilityLabel={`Filtre${active ? `, ${active} active` : ''}`} accessibilityState={{ expanded: filters }}>
            <SlidersHorizontal size={18} color={active ? colors.primary : colors.muted} strokeWidth={1.5} />
          </Pressable>
        </View>
      ) : null}
      {presentCats.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.sm, flexGrow: 0 }} contentContainerStyle={{ gap: space.xs }}>
            <Chip small label="Toate" selected={!category} onPress={() => setCategory(null)} />
            {presentCats.map((c) => <Chip key={c} small label={`${CATEGORY_LABEL[c]} · ${recipes.filter((r) => r.category === c).length}`} selected={category === c} onPress={() => setCategory(category === c ? null : c)} />)}
        </ScrollView>
      ) : null}
      {filters ? (
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          {proteins.length > 1 ? <Chips>{proteins.map((p) => <Chip key={p} small label={p} selected={protein === p} onPress={() => setProtein(protein === p ? null : p)} />)}</Chips> : null}
          <Chips>
            {TIME_FILTERS.map((t) => <Chip key={t} small label={`≤ ${t} min`} selected={maxMinutes === t} onPress={() => setMaxMinutes(maxMinutes === t ? null : t)} />)}
            <Chip small label="♥ favorite" selected={favorites} onPress={() => setFavorites(!favorites)} />
          </Chips>
          <Chips>{HEALTH_TAGS.map((t) => <Chip key={t} small label={HEALTH_TAG_LABEL[t]} selected={tag === t} onPress={() => setTag(tag === t ? null : t)} />)}</Chips>
          {active ? <Pressable onPress={() => { setProtein(null); setMaxMinutes(null); setFavorites(false); setTag(null); }} style={{ minHeight: 36, justifyContent: 'center' }} accessibilityRole="button"><T v="label" style={{ color: colors.ink }}>Fără filtre</T></Pressable> : null}
        </View>
      ) : null}
      {!recipes.length ? <EmptyState title="Cookbook-ul e gol." body="Adaugă rețetele tale, importă un fișier sau rețetele Ora (Importă)." /> : null}
      {recipes.length && !list.length ? <T v="label" style={{ marginTop: space.lg }}>Nicio rețetă pentru filtrele alese.</T> : null}
      {groups.map((g) => (
        <View key={g.key} style={{ marginTop: space.xl }}>
          <T v="heading" style={{ fontSize: 20, marginBottom: 2 }}>{g.label}</T>
          {g.items.map((r) => {
            const lc = lastCooked(r, meals);
            return (
              <View key={r.id} style={[kitStyles.row, { minHeight: 56, paddingVertical: space.sm }]}>
                <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/kitchen/[id]', params: { id: r.id } })} accessibilityRole="button" accessibilityLabel={`${r.title}${recipeMinutes(r) ? `, ${recipeMinutes(r)} minute` : ''}`}>
                  <T v="body" numberOfLines={2} style={{ fontFamily: fonts.sansMedium }}>{r.title}</T>
                  <T v="label" style={{ fontSize: 12 }}>{[recipeMinutes(r) ? `${recipeMinutes(r)} min` : '', portions(r.servings), detectProtein(r), lc ? `gătită ${longDate(lc)}` : '', r.needsCompletion ? 'de completat' : ''].filter(Boolean).join(' · ')}</T>
                  {avoid.length && avoidHits(r, avoid).length ? <T v="label" style={{ fontSize: 12, color: colors.warning }}>conține: {avoidHits(r, avoid).join(', ')}</T> : null}
                </Pressable>
                <Pressable onPress={() => run(() => toggleFavorite(store, r))} style={kitStyles.iconBtn} accessibilityRole="button" accessibilityLabel={r.favorite ? `Scoate ${r.title} de la favorite` : `Adaugă ${r.title} la favorite`} accessibilityState={{ selected: !!r.favorite }}>
                  <Heart size={17} color={r.favorite ? colors.primary : colors.faint} fill={r.favorite ? colors.primary : 'transparent'} strokeWidth={1.5} />
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}
      {form ? <RecipeForm onClose={() => setForm(false)} /> : null}
      {imp ? <ImportSheet onClose={() => setImp(false)} /> : null}
      {jsonImp ? <RecipeImportSheet onClose={() => setJsonImp(false)} /> : null}
    </View>
  );
}

/* ---------- Inventar ---------- */

function Inventory({ onTab }: { onTab: (t: Tab) => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useKitchenRun();
  const k = kitchenProfile(profile);
  const items = useCollection('inventory').filter((x) => !x.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
  const [text, setText] = useState('');
  const [receipt, setReceipt] = useState(false);
  const today = toLocalDate(new Date(), profile.timezone);
  const receiptRow = (
    <Pressable onPress={() => setReceipt(true)} style={[kitStyles.row, { minHeight: 56 }]} accessibilityRole="button">
      <View style={{ flex: 1 }}>
        <T v="body" style={{ fontFamily: fonts.sansMedium }}>Adaugă din bon</T>
        <T v="label" style={{ fontSize: 12 }}>Fotografiezi bonul, alegi ce intră în inventar</T>
      </View>
      <ChevronRight size={18} color={colors.muted} strokeWidth={1.5} />
    </Pressable>
  );
  const sheet = receipt ? <ReceiptInventorySheet onClose={() => setReceipt(false)} /> : null;
  if (!k.inventoryEnabled) {
    return (
      <View>
        <StatusNote>Inventarul e opțional și simplu: se completează din bonuri sau când confirmi cumpărăturile („Scoate cumpărate”) și scade doar când apeși „Am gătit”.</StatusNote>
        {receiptRow}
        <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Activează inventarul" onPress={() => run(() => saveKitchenProfile(store, { inventoryEnabled: true }), 'Inventar activat.')} /></View>
        {sheet}
      </View>
    );
  }
  const present = items.filter((i) => !i.out);
  const outStaples = items.filter((i) => i.out);
  const toList = async (names: string[]) => {
    const list = await defaultList(store);
    return addItems(store, list.id, names.map((n) => ({ name: n })));
  };
  const add = async () => {
    const parts = text.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
      const m = /^(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml|buc)?\s+(.+)$/i.exec(p);
      return m ? { name: m[3], quantity: Number(m[1].replace(',', '.')), unit: m[2]?.toLowerCase() ?? null } : { name: p };
    });
    if (await run(() => upsertInventory(store, parts), 'Adăugat în inventar.')) setText('');
  };
  return (
    <View>
      {receiptRow}
      <Input value={text} onChangeText={setText} placeholder="ex. 1 kg orez, 6 ouă, ulei" onSubmitEditing={add} accessibilityLabel="Adaugă în inventar" />
      <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label="Adaugă" onPress={add} disabled={!text.trim()} /></View>
      {!items.length ? <EmptyState title="Inventarul e gol." body="Se umple din bonuri, din cumpărăturile confirmate sau manual." /> : null}
      {outStaples.length ? (
        <View style={{ marginTop: space.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <T v="meta" style={{ flex: 1 }}>De obicei în casă · s-au terminat</T>
            <Pressable onPress={() => run(() => toList(outStaples.map((i) => i.name)), 'Puse pe lista de cumpărături.')} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>Toate pe listă</T></Pressable>
          </View>
          {outStaples.map((i) => (
            <View key={i.id} style={kitStyles.row}>
              <T v="body" style={{ flex: 1, color: colors.muted }}>{i.name}</T>
              <Pressable onPress={() => run(() => toList([i.name]), `${i.name} e pe listă.`)} accessibilityRole="button" accessibilityLabel={`Pune ${i.name} pe lista de cumpărături`} style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 6 }}><T v="label" style={{ color: colors.ink }}>+ pe listă</T></Pressable>
              <Pressable onPress={() => run(() => removeInventoryItem(store, i), 'Scos de tot.')} accessibilityRole="button" accessibilityLabel={`Scoate de tot ${i.name}`} style={kitStyles.iconBtn}><Trash2 size={15} color={colors.faint} strokeWidth={1.5} /></Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {present.length && outStaples.length ? <T v="meta" style={{ marginTop: space.lg }}>În casă</T> : null}
      {present.map((i) => {
        const soon = i.expiresOn && i.expiresOn <= addDays(today, 3);
        return (
          <View key={i.id} style={kitStyles.row}>
            <View style={{ flex: 1 }}>
              <T v="body">{i.name}</T>
              <T v="label" style={{ fontSize: 12, color: soon ? colors.warning : colors.muted }}>
                {[fmtQty(i) || 'cantitate necunoscută', isStaple(i) ? 'de obicei în casă' : '', i.confidence === 'unconfirmed' ? 'neconfirmat' : '', i.expiresOn ? `expiră ${longDate(i.expiresOn)}` : ''].filter(Boolean).join(' · ')}
              </T>
            </View>
            {i.confidence === 'unconfirmed' ? (
              <Pressable onPress={() => run(() => setInventoryItem(store, i, {}), 'Confirmat.')} accessibilityRole="button" accessibilityLabel={`Confirm că am ${i.name}`} style={kitStyles.iconBtn}><Check size={17} color={colors.primary} strokeWidth={2} /></Pressable>
            ) : null}
            <Pressable onPress={() => run(() => (isStaple(i) ? setInventoryItem(store, i, { out: true, quantity: 0 }) : removeInventoryItem(store, i)), isStaple(i) ? 'Notat că s-a terminat — îl găsești sus, gata de pus pe listă.' : 'Scos.')} accessibilityRole="button" accessibilityLabel={`Nu mai am ${i.name}`} style={kitStyles.iconBtn}><Trash2 size={15} color={colors.muted} strokeWidth={1.5} /></Pressable>
          </View>
        );
      })}
      {sheet}
      <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Button label="Dezactivează inventarul" variant="ghost" onPress={() => { run(() => saveKitchenProfile(store, { inventoryEnabled: false }), 'Inventar dezactivat. Datele rămân.'); onTab('menu'); }} /></View>
    </View>
  );
}

/* ---------- Cumpărături: partea de mâncare din Shopping ---------- */

/** Raioanele care nu țin de bucătărie rămân doar în Shopping. */
const NOT_FOOD = ['Casă & curățenie', 'Îngrijire'];

function Groceries() {
  const store = useStore();
  const profile = useProfile();
  const run = useKitchenRun();
  const k = kitchenProfile(profile);
  const today = toLocalDate(new Date(), profile.timezone);
  const weekStart = startOfWeek(today, profile.weekStartsOn);
  const lists = activeLists(useCollection('shoppingLists'));
  const items = useCollection('shoppingItems').filter((i) => !i.deletedAt && lists.some((l) => l.id === i.listId) && !NOT_FOOD.includes(i.category ?? ''));
  const recipes = useCollection('recipes');
  const meals = useCollection('mealPlans');
  const [sheet, setSheet] = useState(false);
  const pending = buildGrocery(shoppingMeals(meals, today, addDays(weekStart, 6)), recipes).length;
  const done = items.filter((i) => i.checked).length;
  const fromMenu = items.filter(isMenuGroceryItem).length;
  const cats = [...new Set(items.map((i) => i.category ?? 'Altele'))];
  const firstList = lists.find((l) => items.some((i) => i.listId === l.id)) ?? lists[0];

  return (
    <View>
      <Pressable onPress={() => setSheet(true)} style={[kitStyles.row, { minHeight: 56 }]} accessibilityRole="button">
        <View style={{ flex: 1 }}>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>{k.menuGrocery?.enabled ? 'Lista din meniu se ține la zi' : 'Fă lista din meniu'}</T>
          <T v="label" style={{ fontSize: 12 }}>{k.menuGrocery?.enabled ? `${longDate(k.menuGrocery.from)} – ${longDate(k.menuGrocery.to)} · ${fromMenu} produse din rețete` : pending ? `${pending} ingrediente pentru mesele planificate săptămâna asta` : 'Planifică mese în Meniu și strâng ingredientele aici.'}</T>
        </View>
        <ChevronRight size={18} color={colors.muted} strokeWidth={1.5} />
      </Pressable>

      {items.length ? (
        <View style={{ marginTop: space.md }}>
          <T v="label">{done} din {items.length} în coș</T>
          <ProgressBar value={done / items.length} label="Progres cumpărături" />
        </View>
      ) : (
        <EmptyState title="Nimic de cumpărat pentru bucătărie." body="Produsele din meniu și cele de mâncare adăugate în Shopping apar aici. Lucrurile pentru casă și îngrijire rămân în Shopping." />
      )}

      {cats.map((c) => (
        <View key={c} style={{ marginTop: space.lg }}>
          <T v="meta" style={{ marginBottom: space.xs }}>{c}</T>
          {items.filter((i) => (i.category ?? 'Altele') === c).sort((a, b) => Number(a.checked) - Number(b.checked) || a.name.localeCompare(b.name, 'ro')).map((i) => (
            <Pressable key={i.id} onPress={() => run(() => toggleItem(store, i))} style={[kitStyles.row, { minHeight: 48 }]} accessibilityRole="checkbox" accessibilityState={{ checked: i.checked }} accessibilityLabel={`${i.name} ${fmtQty(i)}`}>
              <View style={[styles.check, i.checked && styles.checkOn]}>{i.checked ? <Check size={15} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
              <T v="body" style={[{ flex: 1 }, i.checked && { color: colors.muted, textDecorationLine: 'line-through' }]}>{i.name}</T>
              <T v="label" style={{ fontSize: 13 }}>{fmtQty(i)}</T>
            </Pressable>
          ))}
        </View>
      ))}

      <View style={[kitStyles.actions, { marginTop: space.lg }]}>
        {items.length && firstList ? <Button label="Sunt în magazin" onPress={() => router.push({ pathname: '/shopping', params: { mode: 'shop', list: firstList.id } })} /> : null}
        <Button label="Toate listele" variant="ghost" onPress={() => router.push('/shopping')} />
      </View>
      <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Bonurile și lucrurile pentru casă le găsești în Shopping.</T>
      {sheet ? <MenuGrocerySheet from={today} to={addDays(weekStart, 6)} onClose={() => setSheet(false)} /> : null}
    </View>
  );
}

/* ---------- Profil alimentar ---------- */

const ALL_MEALS = ['mic dejun', 'prânz', 'cină', 'gustare'];
const APPLIANCES = ['plită', 'cuptor', 'airfryer', 'microunde', 'multicooker', 'blender', 'grill'];

function Profile() {
  const store = useStore();
  const profile = useProfile();
  const run = useKitchenRun();
  const k = kitchenProfile(profile);
  const [excl, setExcl] = useState(k.exclusions.join(', '));
  const [pref, setPref] = useState(k.preferences.join(', '));
  const [allergies, setAllergies] = useState((k.allergies ?? []).join(', '));
  const [stores, setStores] = useState(k.stores.join(', '));
  const [budget, setBudget] = useState(k.weeklyBudgetMinor != null ? String(k.weeklyBudgetMinor / 100) : '');
  const save = (p: Partial<KitchenProfile>, msg = 'Salvat.') => run(() => saveKitchenProfile(store, p), msg);
  const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
  return (
    <View>
      <T v="label">Milo folosește profilul când propune meniuri. Îl poți corecta oricând.</T>
      {!(k.allergies ?? []).some((a) => /soia/i.test(a)) ? (
        <Pressable onPress={async () => {
          const ex = [...new Set([...k.exclusions, 'năut', 'linte', 'curry', 'măsline', 'pătrunjel'])];
          const al = [...new Set([...(k.allergies ?? []), 'soia'])];
          await saveKitchenProfile(store, { people: 2, dinnerServings: 4, exclusions: ex, allergies: al, preferences: [...new Set([...k.preferences, 'mediteraneean', 'italian', 'tradițional', 'paste', 'wrap-uri', 'bowl-uri', 'salate consistente', 'gratinuri'])], appliances: [...new Set([...k.appliances, 'airfryer', 'cuptor', 'plită'])] });
          setExcl(ex.join(', ')); setAllergies(al.join(', '));
        }} style={[kitStyles.box, { marginTop: space.md }]} accessibilityRole="button">
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Aplică preferințele din consult</T>
          <T v="label" style={{ fontSize: 12 }}>2 persoane · alergie la soia · fără năut, linte, curry, măsline, pătrunjel · mediteraneean, italian, tradițional · airfryer, cuptor, plită</T>
        </Pressable>
      ) : null}
      {!(k.allergies ?? []).some((a) => /soia/i.test(a)) ? (
        <Pressable onPress={async () => {
          const ex = [...new Set([...k.exclusions, 'năut', 'linte', 'curry', 'măsline', 'pătrunjel'])];
          await saveKitchenProfile(store, { people: 2, dinnerServings: 4, exclusions: ex, allergies: [...new Set([...(k.allergies ?? []), 'soia'])], preferences: [...new Set([...k.preferences, 'mediteraneean', 'italian', 'tradițional', 'paste', 'wrap-uri', 'bowl-uri', 'salate consistente', 'gratinuri'])], appliances: [...new Set([...k.appliances, 'airfryer', 'cuptor', 'plită'])] });
          setExcl(ex.join(', ')); setAllergies([...new Set([...(k.allergies ?? []), 'soia'])].join(', '));
        }} style={[kitStyles.box, { marginTop: space.md }]} accessibilityRole="button">
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>Aplică preferințele din consult</T>
          <T v="label" style={{ fontSize: 12 }}>2 persoane · alergie la soia · fără năut, linte, curry, măsline, pătrunjel · mediteraneean, italian, tradițional · airfryer, cuptor, plită</T>
        </Pressable>
      ) : null}
      <Field label="Câte persoane mănâncă"><Stepper value={k.people} onChange={(people) => save({ people })} min={1} max={12} label="persoanele" /></Field>
      <Field label="Porții la cină" hint="Implicit pentru cină; restul meselor folosesc numărul de persoane."><Stepper value={k.dinnerServings ?? 4} onChange={(dinnerServings) => save({ dinnerServings })} min={1} max={16} label="porțiile la cină" /></Field>
      <Field label="Mesele pe care le planifici">
        <Chips>{ALL_MEALS.map((m) => { const on = k.meals.includes(m); return <Chip key={m} small label={m} selected={on} onPress={() => save({ meals: on ? k.meals.filter((x) => x !== m) : ALL_MEALS.filter((x) => x === m || k.meals.includes(x)) })} />; })}</Chips>
      </Field>
      <Field label="Nu mănânc / evit"><Input value={excl} onChangeText={setExcl} onBlur={() => save({ exclusions: list(excl) })} placeholder="ex. ficat, ciuperci" accessibilityLabel="Excluderi" /></Field>
      <Field label="Îmi place"><Input value={pref} onChangeText={setPref} onBlur={() => save({ preferences: list(pref) })} placeholder="ex. paste, supe, mâncare rapidă" accessibilityLabel="Preferințe" /></Field>
      <Field label="Alergii sau intoleranțe" hint="Informație sensibilă: o scrii doar tu, nu o deduc. O folosesc doar ca să nu-ți propun ce nu ai voie.">
        <Input value={allergies} onChangeText={setAllergies} onBlur={() => save({ allergies: list(allergies) })} placeholder="opțional" accessibilityLabel="Alergii" />
      </Field>
      <Field label="Buget pe săptămână (lei)"><Input value={budget} onChangeText={setBudget} onBlur={() => save({ weeklyBudgetMinor: budget.trim() ? parseAmount(budget) : null })} keyboardType="decimal-pad" placeholder="opțional" accessibilityLabel="Buget săptămânal" /></Field>
      <Field label="Magazine preferate"><Input value={stores} onChangeText={setStores} onBlur={() => save({ stores: list(stores) })} placeholder="ex. Lidl, Kaufland" accessibilityLabel="Magazine" /></Field>
      <Field label="Timp de gătit (min)">
        <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
          <View><T v="label" style={{ fontSize: 12 }}>În timpul săptămânii</T><Stepper value={k.maxCookMinutesWeekday ?? 45} onChange={(v) => save({ maxCookMinutesWeekday: v })} min={10} max={240} step={5} label="minutele în timpul săptămânii" /></View>
          <View><T v="label" style={{ fontSize: 12 }}>În weekend</T><Stepper value={k.maxCookMinutesWeekend ?? 90} onChange={(v) => save({ maxCookMinutesWeekend: v })} min={10} max={300} step={5} label="minutele în weekend" /></View>
        </View>
      </Field>
      <Field label="Aparate"><Chips>{APPLIANCES.map((a) => { const on = k.appliances.includes(a); return <Chip key={a} small label={a} selected={on} onPress={() => save({ appliances: on ? k.appliances.filter((x) => x !== a) : [...k.appliances, a] })} />; })}</Chips></Field>
      <Field label="Varietate" hint="Aceeași rețetă nu mai des de:"><Stepper value={k.varietyDays} onChange={(varietyDays) => save({ varietyDays })} min={0} max={30} label="zilele de varietate" suffix=" zile" /></Field>
      <View style={styles.toggle}>
        <View style={{ flex: 1 }}><T v="body">Cina devine prânzul de a doua zi</T><T v="label" style={{ fontSize: 13 }}>Automat, dacă prânzul e liber. Ingredientele nu se dublează.</T></View>
        <Switch value={k.pairLunch !== false} onValueChange={(pairLunch) => { save({ pairLunch }); }} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Cina devine prânzul de a doua zi" />
      </View>
      <View style={styles.toggle}>
        <View style={{ flex: 1 }}><T v="body">Gătesc pentru două zile</T><T v="label" style={{ fontSize: 13 }}>Porții duble, resturi pentru a doua zi.</T></View>
        <Switch value={k.leftovers} onValueChange={(leftovers) => { save({ leftovers }); }} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Gătesc pentru două zile" />
      </View>
      <View style={styles.toggle}>
        <View style={{ flex: 1 }}><T v="body">Inventar</T><T v="label" style={{ fontSize: 13 }}>Evidență simplă a ce ai în casă.</T></View>
        <Switch value={k.inventoryEnabled} onValueChange={(inventoryEnabled) => { save({ inventoryEnabled }); }} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Inventar" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  check: { width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  milo: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surfaceMilo, borderRadius: radius.md, padding: space.md },
  stats: { flexDirection: 'row', gap: space.lg, marginTop: space.lg, paddingBottom: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  todayCard: { borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, overflow: 'hidden', marginBottom: space.md, backgroundColor: colors.surfaceRaised },
  day: { borderLeftWidth: 2, borderLeftColor: 'transparent', paddingLeft: space.md, paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  slot: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.lg },
  card: { width: '47%' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider, marginTop: space.sm },
});
