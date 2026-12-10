/** Detaliul rețetei: porții ajustabile (cantități recalculate), ingrediente cu stoc, pași, cost, notițe, rating. */
import { router, useLocalSearchParams } from 'expo-router';
import { Check, CircleDashed, ExternalLink, Heart, Minus, Star } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { fmtMoney } from '@/domain/finance';
import { addRecipeToShopping, deleteRecipe, fmtIngredient, ingredientStatus, kitchenProfile, recipeMinutes, scaleIngredients } from '@/domain/kitchen';
import { avoidHits, CATEGORY_LABEL, detectProtein, HEALTH_TAG_LABEL, healthTags, lastCooked, markCookedToday, toggleFavorite } from '@/domain/recipes';
import { toLocalDate } from '@/domain/time';
import { Button, EmptyState, Screen, StatusNote, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, kitStyles, Stepper } from '@/ui/kit';
import { PlanMealSheet, RecipeForm, RecipeImage, useKitchenRun } from '@/ui/kitchenUi';
import { colors, fonts, space } from '@/ui/theme';

export default function RecipeScreen() {
  const { id, servings: s0 } = useLocalSearchParams<{ id: string; servings?: string }>();
  const store = useStore();
  const profile = useProfile();
  const run = useKitchenRun();
  const k = kitchenProfile(profile);
  const r = useCollection('recipes').find((x) => x.id === id && !x.deletedAt);
  const inventory = useCollection('inventory');
  const meals = useCollection('mealPlans');
  const [servings, setServings] = useState(() => Number(s0) || r?.servings || 2);
  const [edit, setEdit] = useState(false);
  const [plan, setPlan] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [notes, setNotes] = useState(false);
  if (!r) return <Screen bottomInset={48}><BackButton fallback="/kitchen" /><EmptyState title="Rețeta nu mai există." /></Screen>;
  const ings = scaleIngredients(r, servings);
  const st = ingredientStatus(ings, inventory, k.inventoryEnabled);
  const cost = r.estimatedCostMinor != null ? Math.round(r.estimatedCostMinor * (servings / r.servings)) : null;
  const last = lastCooked(r, meals);
  const today = toLocalDate(new Date(), profile.timezone);
  const mins = recipeMinutes(r);
  const nut = r.nutrition;
  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={64}>
        <BackButton fallback="/kitchen" />
        {r.imageUri ? <RecipeImage r={r} height={200} /> : null}
        {r.category ? <T v="meta" style={{ marginTop: space.md }}>{CATEGORY_LABEL[r.category]}</T> : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, marginTop: r.category ? 2 : space.md }}>
          <T v="title" style={{ flex: 1 }}>{r.title}</T>
          <Pressable onPress={() => run(() => toggleFavorite(store, r))} style={{ padding: 10 }} accessibilityRole="button" accessibilityLabel={r.favorite ? 'Scoate de la favorite' : 'Adaugă la favorite'} accessibilityState={{ selected: !!r.favorite }}>
            <Heart size={20} color={r.favorite ? colors.primary : colors.faint} fill={r.favorite ? colors.primary : 'transparent'} strokeWidth={1.5} />
          </Pressable>
        </View>
        <T v="label">{[mins ? (r.totalMinutes ? `${mins} min` : `${r.prepMinutes ?? 0} min pregătire + ${r.cookMinutes ?? 0} min gătire`) : '', detectProtein(r), cost != null ? `~${fmtMoney(cost)} (estimare)` : ''].filter(Boolean).join(' · ')}</T>
        {healthTags(r).length ? <T v="label" style={{ fontSize: 12, marginTop: 2, color: colors.sage }}>{healthTags(r).map((t) => HEALTH_TAG_LABEL[t]).join(' · ')}</T> : null}
        {(() => { const kp = kitchenProfile(profile); const hits = avoidHits(r, [...kp.exclusions, ...(kp.allergies ?? [])]); return hits.length ? <T v="label" style={{ fontSize: 12, marginTop: 2, color: colors.warning }}>Atenție, conține: {hits.join(', ')}{hits.some((h) => /soia|soy|tofu|teriyaki|hoisin|miso|tamari|lecitin|edamame|tempeh/i.test(h)) ? ' (soia)' : ''}</T> : null; })()}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40 }}>
          <T v="label" style={{ flex: 1, fontSize: 13 }}>{last ? `Gătită ultima dată ${last === today ? 'azi' : longDate(last)}` : 'Încă negătită'}</T>
          {last !== today ? <Pressable onPress={() => run(() => markCookedToday(store, r, today), 'Notat.')} style={{ minHeight: 40, justifyContent: 'center' }} accessibilityRole="button"><T v="label" style={{ color: colors.ink, fontSize: 13 }}>Am gătit-o azi</T></Pressable> : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="adjustable" accessibilityLabel={`Rating ${r.rating ?? 0} din 5`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable key={n} onPress={() => run(() => store.commit({ actor: 'user', kind: 'recipe.rate', description: `Rating: ${r.title}`, ops: [{ type: 'patch', collection: 'recipes', id: r.id, changes: { rating: r.rating === n ? null : n } }] }))} accessibilityRole="button" accessibilityLabel={`${n} stele`} style={{ padding: 4 }}>
              <Star size={18} color={colors.warmGold} fill={(r.rating ?? 0) >= n ? colors.warmGold : 'transparent'} strokeWidth={1.5} />
            </Pressable>
          ))}
        </View>
        {r.needsCompletion ? <StatusNote>Rețeta e incompletă (lipsesc ingrediente sau pași). Nu am inventat nimic — o completezi din „Editează”.</StatusNote> : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.xl, marginBottom: space.sm }}>
          <T v="heading" style={{ flex: 1, fontSize: 22 }}>Ingrediente</T>
          <Stepper value={servings} onChange={setServings} min={1} max={30} label="porțiile" suffix={servings === 1 ? " porție" : " porții"} />
        </View>
        {k.inventoryEnabled ? <T v="label" style={{ fontSize: 12, marginBottom: 4 }}>După inventar: ✓ ai · ○ lipsește · — neconfirmat</T> : null}
        {st.map(({ ingredient, status }) => (
          <View key={ingredient.id} style={[kitStyles.row, { minHeight: 44, paddingVertical: space.sm }]}>
            {status === 'have' ? <Check size={16} color={colors.primary} strokeWidth={2} /> : status === 'missing' ? <CircleDashed size={16} color={colors.warning} strokeWidth={1.6} /> : status === 'unconfirmed' ? <Minus size={16} color={colors.muted} strokeWidth={1.6} /> : <View style={{ width: 16 }} />}
            <T v="body" style={{ flex: 1 }}>{fmtIngredient(ingredient)}{ingredient.note ? <T v="label"> ({ingredient.note})</T> : null}</T>
          </View>
        ))}
        {!ings.length ? <T v="label">Niciun ingredient încă.</T> : null}
        {r.pantry?.length ? <T v="label" style={{ marginTop: space.sm, fontSize: 13 }}>Din cămară: {r.pantry.join(', ')}</T> : null}
        {nut ? <T v="label" style={{ marginTop: space.sm, fontSize: 13 }}>Pe porție: {[nut.kcal != null ? `${nut.kcal} kcal` : '', nut.protein != null ? `${nut.protein} g proteine` : '', nut.carbs != null ? `${nut.carbs} g carbohidrați` : '', nut.fat != null ? `${nut.fat} g grăsimi` : ''].filter(Boolean).join(' · ')}</T> : null}

        <T v="heading" style={{ fontSize: 22, marginTop: space.xl, marginBottom: space.sm }}>Pași</T>
        {r.steps.map((s, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.md, marginBottom: space.md }}>
            <T v="itemTitle" style={{ width: 22, color: colors.muted }}>{i + 1}</T>
            <T v="body" style={{ flex: 1 }}>{s}</T>
          </View>
        ))}
        {!r.steps.length ? <T v="label">Niciun pas încă.</T> : null}
        {r.notes ? <><T v="meta" style={{ marginTop: space.lg }}>Notițe</T><T v="body">{r.notes}</T></> : null}
        {r.storage || r.safety ? (
          <View style={{ marginTop: space.lg }}>
            <Pressable onPress={() => setNotes(!notes)} style={{ minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityState={{ expanded: notes }}>
              <T v="label" style={{ color: colors.ink }}>{notes ? 'Ascunde păstrarea și siguranța' : 'Păstrare și siguranță'}</T>
            </Pressable>
            {notes ? <>
              {r.storage ? <T v="body" style={{ fontSize: 15 }}>{r.storage}</T> : null}
              {r.safety ? <T v="label" style={{ marginTop: space.sm, fontSize: 13 }}>{r.safety}</T> : null}
            </> : null}
          </View>
        ) : null}
        {r.sourceUrl ? (
          <Pressable onPress={() => Linking.openURL(r.sourceUrl!)} accessibilityRole="link" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.lg, minHeight: 44 }}>
            <ExternalLink size={14} color={colors.muted} strokeWidth={1.5} />
            <T v="label" numberOfLines={1} style={{ flex: 1 }}>{r.sourceUrl}</T>
          </Pressable>
        ) : null}

        <View style={kitStyles.actions}>
          <Button label="Planifică" onPress={() => setPlan(true)} />
          {ings.length ? <Button label={k.inventoryEnabled ? 'Lipsurile în Shopping' : 'Ingredientele în Shopping'} variant="ghost" onPress={() => run(() => addRecipeToShopping(store, r, servings), 'Adăugate în Shopping (fără dubluri).')} /> : null}
          <Button label="Editează" variant="ghost" onPress={() => setEdit(true)} />
          {confirm ? <Button label="Confirm ștergerea" variant="danger" onPress={async () => { if (await run(() => deleteRecipe(store, r), 'Rețetă ștearsă.')) router.replace('/kitchen'); }} /> : <Button label="Șterge" variant="danger" onPress={() => setConfirm(true)} />}
        </View>
        <T v="label" style={{ fontSize: 12, marginTop: space.sm, fontFamily: fonts.sans }}>Costul e o estimare — devine cheltuială doar din bon sau când o înregistrezi.</T>
      </Screen>
      {edit ? <RecipeForm recipe={r} onClose={() => setEdit(false)} /> : null}
      {plan ? <PlanMealSheet recipe={r} onClose={() => setPlan(false)} /> : null}
    </View>
  );
}

