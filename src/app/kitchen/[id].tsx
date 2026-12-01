/** Detaliul rețetei: porții ajustabile (cantități recalculate), ingrediente cu stoc, pași, cost, notițe, rating. */
import { router, useLocalSearchParams } from 'expo-router';
import { Check, CircleDashed, ExternalLink, Minus, Star } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { fmtMoney } from '@/domain/finance';
import { addRecipeToShopping, deleteRecipe, fmtIngredient, ingredientStatus, kitchenProfile, lastUsed, recipeMinutes, scaleIngredients } from '@/domain/kitchen';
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
  if (!r) return <Screen bottomInset={48}><BackButton fallback="/kitchen" /><EmptyState title="Rețeta nu mai există." /></Screen>;
  const ings = scaleIngredients(r, servings);
  const st = ingredientStatus(ings, inventory, k.inventoryEnabled);
  const cost = r.estimatedCostMinor != null ? Math.round(r.estimatedCostMinor * (servings / r.servings)) : null;
  const last = lastUsed(meals, r.id);
  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={64}>
        <BackButton fallback="/kitchen" />
        <RecipeImage r={r} height={200} />
        <T v="title" style={{ marginTop: space.md }}>{r.title}</T>
        <T v="label">{[recipeMinutes(r) ? `${r.prepMinutes ?? 0} min pregătire + ${r.cookMinutes ?? 0} min gătire` : '', cost != null ? `~${fmtMoney(cost)} (estimare)` : '', last ? `ultima dată ${longDate(last)}` : ''].filter(Boolean).join(' · ')}</T>
        <View style={{ flexDirection: 'row', gap: 4, marginTop: space.sm }} accessibilityRole="adjustable" accessibilityLabel={`Rating ${r.rating ?? 0} din 5`}>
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

        <T v="heading" style={{ fontSize: 22, marginTop: space.xl, marginBottom: space.sm }}>Pași</T>
        {r.steps.map((s, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.md, marginBottom: space.md }}>
            <T v="itemTitle" style={{ width: 22, color: colors.muted }}>{i + 1}</T>
            <T v="body" style={{ flex: 1 }}>{s}</T>
          </View>
        ))}
        {!r.steps.length ? <T v="label">Niciun pas încă.</T> : null}
        {r.notes ? <><T v="meta" style={{ marginTop: space.lg }}>Notițe</T><T v="body">{r.notes}</T></> : null}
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

