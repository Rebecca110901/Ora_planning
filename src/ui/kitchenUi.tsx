/** Piese pentru My kitchen: imaginea rețetei, formularul de rețetă, planificarea unei mese. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { importRecipe } from '@/data/recipeImport';
import { parseAmount } from '@/domain/finance';
import {
  createRecipe, draftFromImport, fmtIngredient, kitchenProfile, lastUsed, parseIngredient, recipeMinutes, updateRecipe, type RecipeDraft,
} from '@/domain/kitchen';
import { DINNER, planWithPairing } from '@/domain/menu';
import { CATEGORIES, CATEGORY_LABEL, mapCategory, healthTags, PROTEINS } from '@/domain/recipes';
import { recipeIllustration } from '@/domain/recipeArt';
import { RECIPE_ART } from '@/domain/recipeArtIndex';
import { addDays, toLocalDate } from '@/domain/time';
import type { LocalDate, Recipe } from '@/domain/types';
import { pickImage } from './attachments';
import { Button, StatusNote, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, Stepper } from './kit';
import { TimeField } from './pickers';
import { useTaskSheet } from './TaskSheet';
import { RecipePicker } from './menuUi';
import { RECIPE_ART_FILES } from './recipeArtFiles';
import { colors, maxContentWidth, radius, space } from './theme';

const ART_MAX = 236;
const FADE = 'transparent 3%, #000 4%, #000 96%, transparent 97%';
/** Unele ilustrații au o aură foarte palidă, tăiată drept la margine; o topim în fundal. */
const SOFT_EDGE = { maskImage: `linear-gradient(to right, ${FADE}), linear-gradient(to bottom, ${FADE})`, maskComposite: 'intersect' };

/**
 * Imaginea preparatului, direct pe fundalul crem: fără ramă, card sau umbră. Fără imagine, nu ocupă niciun spațiu.
 * Ilustrațiile se îmbină prin înmulțire, ca albul rămas în jurul farfuriei să dispară în fundal.
 */
export function RecipeArt({ r }: { r: Recipe }) {
  const all = useCollection('recipes');
  const { width } = useWindowDimensions();
  const [broken, setBroken] = useState<string | null>(null);
  if (r.imageUri && broken !== r.imageUri) return <OwnImage uri={r.imageUri} title={r.title} onError={() => setBroken(r.imageUri!)} />;
  const art = RECIPE_ART_FILES[recipeIllustration(r, all) ?? ''];
  if (!art) return null;
  const size = Math.min(ART_MAX, width - 2 * space.xl);
  return (
    <View style={{ height: (art.bottom - art.top) * size + 10, marginVertical: space.md, alignItems: 'center', overflow: 'hidden', backgroundColor: colors.surface, isolation: 'isolate' } as object}>
      <Image source={art.full} resizeMode="contain" style={{ width: size, height: size, marginTop: -art.top * size, mixBlendMode: 'multiply', ...SOFT_EDGE } as object} accessibilityLabel={`Ilustrație: ${r.title}`} />
    </View>
  );
}

/** Imaginea ta: proporțiile reale, cel mult 220 px înălțime. */
function OwnImage({ uri, title, onError }: { uri: string; title: string; onError?: () => void }) {
  const { width } = useWindowDimensions();
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    let on = true;
    Image.getSize(uri, (w, h) => { if (on && w && h) setRatio(w / h); }, () => { if (on) onError?.(); });
    return () => { on = false; };
  }, [uri]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ratio) return null;
  const w = Math.min(Math.min(width, maxContentWidth) - 2 * space.xl, 220 * ratio);
  return <Image source={{ uri }} resizeMode="contain" style={{ width: w, height: w / ratio, alignSelf: 'center', marginVertical: space.md, borderRadius: radius.sm }} accessibilityLabel={title} />;
}

function ArtPicker({ category, onPick, onClose }: { category?: Recipe['category']; onPick: (key: string) => void; onClose: () => void }) {
  const groups = [...new Set(RECIPE_ART.map((x) => mapCategory(x.category)))];
  const [cat, setCat] = useState(category && groups.includes(category) ? category : groups[0]);
  return (
    <BottomSheet title="Ilustrații" onClose={onClose}>
      <Chips>{groups.map((g) => g ? <Chip key={g} small label={CATEGORY_LABEL[g]} selected={cat === g} onPress={() => setCat(g)} /> : null)}</Chips>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {RECIPE_ART.filter((x) => mapCategory(x.category) === cat).map((x) => (
          <Pressable key={x.key} onPress={() => onPick(x.key)} accessibilityRole="button" accessibilityLabel={x.title} style={({ pressed }) => [{ width: '33.33%', alignItems: 'center', padding: 4, marginBottom: space.sm, backgroundColor: colors.surfaceRaised }, pressed && { opacity: 0.6 }]}>
            <Image source={RECIPE_ART_FILES[x.key].thumb} resizeMode="contain" style={{ width: 92, height: 92, mixBlendMode: 'multiply' } as object} />
            <T v="label" style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }} numberOfLines={2}>{x.title}</T>
          </Pressable>
        ))}
      </View>
    </BottomSheet>
  );
}

function useRun() {
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      const r = await fn();
      const id = r && typeof r === 'object' ? ('changes' in r ? (r as unknown as { id: string }).id : 'entry' in r ? (r as { entry: { id: string } }).entry.id : undefined) : undefined;
      if (msg) notify(msg, id);
      return r ?? true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
}
export { useRun as useKitchenRun };

/* ---------- Formular rețetă ---------- */

export function RecipeForm({ recipe, onClose }: { recipe?: Recipe; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const [title, setTitle] = useState(recipe?.title ?? '');
  const [servings, setServings] = useState(recipe?.servings ?? 2);
  const [ings, setIngs] = useState((recipe?.ingredients ?? []).map(fmtIngredient).join('\n'));
  const [steps, setSteps] = useState((recipe?.steps ?? []).join('\n'));
  const [prep, setPrep] = useState(recipe?.prepMinutes ? String(recipe.prepMinutes) : '');
  const [cook, setCook] = useState(recipe?.cookMinutes ? String(recipe.cookMinutes) : '');
  const [cost, setCost] = useState(recipe?.estimatedCostMinor != null ? String(recipe.estimatedCostMinor / 100) : '');
  const [tags, setTags] = useState((recipe?.tags ?? []).join(', '));
  const [url, setUrl] = useState(recipe?.sourceUrl ?? '');
  const [notes, setNotes] = useState(recipe?.notes ?? '');
  const [img, setImg] = useState<string | null>(recipe?.imageUri ?? null);
  const [art, setArt] = useState(recipe?.illustration);
  const [gallery, setGallery] = useState(false);
  const recipes = useCollection('recipes');
  const shown = img ? null : recipe ? recipeIllustration({ ...recipe, illustration: art }, recipes) : art ?? null;
  const [category, setCategory] = useState<Recipe['category']>(recipe?.category ?? null);
  const [protein, setProtein] = useState<string | null>(recipe?.protein ?? null);
  const [total, setTotal] = useState(recipe?.totalMinutes ? String(recipe.totalMinutes) : '');
  const [pantry, setPantry] = useState((recipe?.pantry ?? []).join(', '));
  const n0 = recipe?.nutrition;
  const [nut, setNut] = useState({ kcal: n0?.kcal != null ? String(n0.kcal) : '', protein: n0?.protein != null ? String(n0.protein) : '', carbs: n0?.carbs != null ? String(n0.carbs) : '', fat: n0?.fat != null ? String(n0.fat) : '' });
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const num = (x: string) => (x.trim() && Number.isFinite(Number(x.replace(',', '.'))) ? Number(x.replace(',', '.')) : null);
  const save = async () => {
    // rândurile neatinse rămân exact cum erau (salvarea unei imagini nu rescrie ingredientele)
    const same = new Map((recipe?.ingredients ?? []).map((i) => [fmtIngredient(i).trim(), i]));
    const d: RecipeDraft = {
      title, servings, ingredients: ings.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => same.get(l) ?? parseIngredient(l)), steps: steps.split('\n'),
      prepMinutes: prep ? Number(prep) : undefined, cookMinutes: cook ? Number(cook) : undefined, estimatedCostMinor: cost.trim() ? parseAmount(cost) : null,
      tags: tags.split(','), sourceUrl: url.trim() || null, imageUri: img, illustration: art, notes: notes.trim() || undefined,
      category, protein, totalMinutes: num(total), pantry: pantry.split(','), storage: recipe?.storage ?? null, safety: recipe?.safety ?? null,
      nutrition: { kcal: num(nut.kcal), protein: num(nut.protein), carbs: num(nut.carbs), fat: num(nut.fat) }, favorite: recipe?.favorite, externalId: recipe?.externalId ?? null,
    };
    const r = recipe ? await run(() => updateRecipe(store, recipe, d), 'Salvat.') : await run(() => createRecipe(store, d), 'Rețetă salvată.');
    if (r) {
      onClose();
      if (!recipe && typeof r === 'object' && 'id' in r) router.push({ pathname: '/kitchen/[id]', params: { id: (r as Recipe).id } });
    } else setError('Verifică datele.');
  };
  return (
    <BottomSheet title={recipe ? 'Editează rețeta' : 'Rețetă nouă'} onClose={onClose} footer={<Button label="Salvează" onPress={save} disabled={!title.trim()} />}>
      <Field label="Nume" error={error}><Input value={title} onChangeText={setTitle} placeholder="ex. Lasagna" maxLength={100} autoFocus={!recipe} accessibilityLabel="Numele rețetei" /></Field>
      <Field label="Categorie"><Chips>{CATEGORIES.map((c) => <Chip key={c} small label={CATEGORY_LABEL[c]} selected={category === c} onPress={() => setCategory(category === c ? null : c)} />)}</Chips></Field>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label="Porții"><Stepper value={servings} onChange={setServings} min={1} max={20} label="porțiile" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Timp total (min)"><Input value={total} onChangeText={setTotal} keyboardType="number-pad" placeholder="ex. 35" accessibilityLabel="Timp total în minute" /></Field></View>
      </View>
      <Field label="Ingrediente" hint="Câte unul pe rând, ex. „500 g carne tocată”, „2 cepe”, „sare după gust”.">
        <Input value={ings} onChangeText={setIngs} multiline placeholder={'500 g carne tocată\n250 g foi de lasagna\n2 cepe'} accessibilityLabel="Ingrediente" style={{ minHeight: 140 }} />
      </Field>
      <Field label="Din cămară" hint="Nu intră pe lista de cumpărături."><Input value={pantry} onChangeText={setPantry} placeholder="ex. sare, piper, oregano" accessibilityLabel="Condimente din cămară" /></Field>
      <Field label="Pași" hint="Câte un pas pe rând."><Input value={steps} onChangeText={setSteps} multiline placeholder={'Călește ceapa…\nAdaugă carnea…'} accessibilityLabel="Pași" style={{ minHeight: 120 }} /></Field>
      <Field label="Proteină" hint="Gol = o deduc din ingrediente."><Chips>{PROTEINS.map((p) => <Chip key={p} small label={p} selected={protein === p} onPress={() => setProtein(protein === p ? null : p)} />)}</Chips></Field>
      <Pressable onPress={() => setMore(!more)} style={{ minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityState={{ expanded: more }}><T v="label" style={{ color: colors.ink }}>{more ? 'Mai puține detalii' : 'Mai multe detalii (timpi, cost, nutriție, sursă)'}</T></Pressable>
      {more ? <>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label="Pregătire (min)"><Input value={prep} onChangeText={setPrep} keyboardType="number-pad" accessibilityLabel="Minute de pregătire" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Gătire (min)"><Input value={cook} onChangeText={setCook} keyboardType="number-pad" accessibilityLabel="Minute de gătire" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Cost estimat"><Input value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder="lei" accessibilityLabel="Cost estimat în lei" /></Field></View>
      </View>
      <Field label="Nutriție pe porție (opțional)">
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {([['kcal', 'kcal'], ['protein', 'proteine g'], ['carbs', 'carbo g'], ['fat', 'grăsimi g']] as const).map(([key, lab]) => (
            <View key={key} style={{ flex: 1 }}><Input value={nut[key]} onChangeText={(v) => setNut({ ...nut, [key]: v })} keyboardType="decimal-pad" placeholder={lab} accessibilityLabel={lab} /></View>
          ))}
        </View>
      </Field>
      <Field label="Etichete"><Input value={tags} onChangeText={setTags} placeholder="ex. rapid, vegetarian, cuptor" accessibilityLabel="Etichete" /></Field>
      <Field label="Link sursă"><Input value={url} onChangeText={setUrl} placeholder="https://…" autoCapitalize="none" keyboardType="url" accessibilityLabel="Link sursă" /></Field>
      </> : null}
      <Field label="Notițe"><Input value={notes} onChangeText={setNotes} multiline placeholder="ex. mai puțină sare data viitoare" accessibilityLabel="Notițe" /></Field>
      <Field label="Imagine" hint="Apare doar în pagina rețetei.">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
          {img ? <Image source={{ uri: img }} resizeMode="contain" style={{ width: 84, height: 84, borderRadius: 8 }} accessibilityLabel="Imaginea ta" /> : shown ? <Image source={RECIPE_ART_FILES[shown].thumb} resizeMode="contain" style={{ width: 84, height: 84 }} accessibilityLabel="Ilustrația rețetei" /> : null}
          <View style={{ flex: 1 }}>
            <ImageAction label={img ? 'Schimbă imaginea' : 'Încarcă o imagine'} onPress={async () => { try { const f = await pickImage(1200, false, true); if (f) setImg(f.dataUrl); } catch (e) { setError((e as Error).message); } }} />
            <ImageAction label="Alege o ilustrație" onPress={() => setGallery(true)} />
            {img || shown ? <ImageAction quiet label={img ? 'Scoate imaginea mea' : 'Fără ilustrație'} onPress={() => (img ? setImg(null) : setArt(null))} /> : null}
          </View>
        </View>
      </Field>
      {gallery ? <ArtPicker category={category} onClose={() => setGallery(false)} onPick={(k) => { setArt(k); setImg(null); setGallery(false); }} /> : null}
    </BottomSheet>
  );
}

function ImageAction({ label, onPress, quiet }: { label: string; onPress: () => void; quiet?: boolean }) {
  return <Pressable onPress={onPress} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><T v="label" style={quiet ? undefined : { color: colors.ink }}>{label}</T></Pressable>;
}

export function ImportSheet({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) return setMsg('Lipește un link care începe cu https://');
    setBusy(true);
    const res = await importRecipe(u);
    setBusy(false);
    const draft = draftFromImport(u, res.recipe ?? { title: null, servings: null, ingredients: [], steps: [], prepMinutes: null, cookMinutes: null, image: null });
    const r = await run(() => createRecipe(store, draft), res.ok ? 'Rețetă importată. Verifică ingredientele.' : 'Am păstrat linkul. Completează ingredientele și pașii.');
    if (r && typeof r === 'object' && 'id' in r) {
      onClose();
      router.push({ pathname: '/kitchen/[id]', params: { id: (r as Recipe).id } });
    } else if (!res.ok) setMsg(res.reason ?? 'Nu am putut importa.');
  };
  return (
    <BottomSheet title="Rețetă din link" onClose={onClose} footer={<Button label={busy ? 'Citesc pagina…' : 'Importă'} onPress={go} disabled={busy || !url.trim()} />}>
      <Field label="Link" hint="Merge pentru site-urile cu rețete structurate. De pe Instagram/TikTok păstrez linkul și completezi tu — nu inventez rețeta.">
        <Input value={url} onChangeText={setUrl} placeholder="https://…" autoCapitalize="none" keyboardType="url" autoFocus accessibilityLabel="Linkul rețetei" />
      </Field>
      {msg ? <StatusNote>{msg}</StatusNote> : null}
    </BottomSheet>
  );
}

/* ---------- Planifică o masă ---------- */

export function PlanMealSheet({ date: date0, meal: meal0, recipe: recipe0, onClose }: { date?: LocalDate; meal?: string; recipe?: Recipe; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const k = kitchenProfile(profile);
  const today = toLocalDate(new Date(), profile.timezone);
  const recipes = useCollection('recipes').filter((r) => !r.deletedAt).sort((a, b) => a.title.localeCompare(b.title));
  const meals = useCollection('mealPlans');
  const [date, setDate] = useState(date0 ?? today);
  const [meal, setMeal] = useState(meal0 ?? k.meals[k.meals.length - 1] ?? 'cină');
  const [recipeId, setRecipeId] = useState<string | null>(recipe0?.id ?? null);
  const [title, setTitle] = useState('');
  // micul dejun și gustarea: o porție (le pregătești pentru tine); restul după profil
  const defServ = (m: string) => (m === DINNER ? k.dinnerServings ?? 4 : m === 'mic dejun' || m === 'gustare' ? 1 : k.leftovers ? k.people * 2 : k.people);
  const [servings, setServings] = useState(defServ(meal0 ?? k.meals[k.meals.length - 1] ?? DINNER));
  const [touched, setTouched] = useState(false);
  const [addMissing, setAddMissing] = useState(true);
  const [cookAt, setCookAt] = useState<string | null>(null);
  const r = recipes.find((x) => x.id === recipeId);
  const recent = r ? lastUsed(meals, r.id) : null;
  const tooSoon = recent && recent >= addDays(date, -k.varietyDays) && recent <= date;
  const { notify } = useTaskSheet();
  const save = async () => {
    try {
      const x = await planWithPairing(store, { date, meal, recipeId, title: recipeId ? undefined : title, servings }, { addMissing: addMissing && !!recipeId && !k.menuGrocery?.enabled, cookAt, tz: profile.timezone });
      notify(`Adăugat în meniu.${x.paired ? ' Și prânzul de mâine.' : ''}${x.added || x.merged ? ` Shopping: ${x.added} noi${x.merged ? `, ${x.merged} însumate` : ''}.` : ''}${cookAt ? ` Gătit la ${cookAt} în Planner.` : ''}`, x.entry.id);
      onClose();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  return (
    <BottomSheet title="Planifică o masă" onClose={onClose} footer={<Button label="Adaugă în meniu" onPress={save} disabled={!recipeId && !title.trim()} />}>
      <Field label="Ziua"><DateField value={date} onChange={(v) => setDate(v ?? today)} label="Ziua mesei" defaultDate={today} emptyLabel="Azi" /></Field>
      <Field label="Masa"><Chips>{['mic dejun', 'prânz', 'cină', 'gustare'].map((m) => <Chip key={m} small label={m} selected={meal === m} onPress={() => { setMeal(m); if (!touched) setServings(defServ(m)); }} />)}</Chips></Field>
      <Field label="Rețeta">
        <RecipePicker key={meal} value={recipeId} onChange={setRecipeId} recipes={recipes} meal={meal} freeText={{ value: title, onChange: setTitle }} />
        {meal === 'prânz' && r ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>{healthTags(r).includes('healthy_fats') ? 'Conține grăsimi sănătoase — potrivit pentru vitamina D de la prânz.' : 'Pentru vitamina D de la prânz, adaugă ceva cu grăsimi sănătoase.'}</T> : null}
        {tooSoon ? <T v="label" style={{ fontSize: 12, marginTop: 4, color: colors.warning }}>Ai avut-o pe {longDate(recent!)} — preferința ta e varietate la {k.varietyDays} zile.</T> : null}
      </Field>
      <Field label="Porții" hint={meal === DINNER && k.pairLunch !== false ? 'Cina devine prânzul de mâine (dacă e liber) — fără ingrediente în plus.' : k.leftovers ? 'Gătești pentru două zile (resturi).' : undefined}><Stepper value={servings} onChange={(v) => { setTouched(true); setServings(v); }} min={1} max={20} label="porțiile" /></Field>
      {r ? (
        <>
          {k.menuGrocery?.enabled ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Lista de cumpărături din meniu se actualizează singură.</T> : (
          <Pressable onPress={() => setAddMissing(!addMissing)} style={[kitStyles.row, { borderBottomWidth: 0 }]} accessibilityRole="checkbox" accessibilityState={{ checked: addMissing }}>
            <View style={[styles.box, addMissing && styles.boxOn]} />
            <T v="body" style={{ flex: 1 }}>Adaugă în Shopping ce lipsește{k.inventoryEnabled ? '' : ' (fără inventar: toate ingredientele)'}</T>
          </Pressable>
          )}
          <Field label="Rezervă timp de gătit în Planner" hint={`Durata: ~${recipeMinutes(r) || 45} min. Lasă gol dacă nu vrei.`}>
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
              <View style={{ flex: 1 }}><TimeField value={cookAt} onChange={setCookAt} label="Ora de gătit" /></View>
              <Chip small label={`Sugerat ${k.cookTimes?.[meal] ?? '18:30'}`} selected={false} onPress={() => setCookAt(k.cookTimes?.[meal] ?? '18:30')} />
            </View>
          </Field>
        </>
      ) : null}
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Costul estimat nu devine cheltuială. Stocul scade doar când apeși „Am gătit”.</T>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.faint },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});

