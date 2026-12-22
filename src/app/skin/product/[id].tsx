/**
 * Fișa unui produs de skincare — aceeași fișă e folosită în toate rutinele (fără duplicare).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { newId } from '@/data/ids';
import { useProfile, useStore } from '@/data/StoreProvider';
import {
  ACTIVE_LABEL, CATEGORY_LABEL, deleteProduct, ensureSkinDefaults, expiryInfo, productNotes, productUsage, replaceProductInSchedule, saveProduct,
  STATUS_LABEL, type ProductDraft,
} from '@/domain/skin';
import { toLocalDate } from '@/domain/time';
import type { SkinActive, SkinCategory, SkinProduct } from '@/domain/types';
import { pickImage } from '@/ui/attachments';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, Chip, Chips, DateField, Field, Input, kitStyles, Stepper } from '@/ui/kit';
import { ProductPicker, useSkinData, Warnings } from '@/ui/skinUi';
import { colors, radius, space } from '@/ui/theme';

const EMPTY: ProductDraft = { name: '', brand: '', category: 'serum', actives: [], activesText: '', benefits: '', usage: '', amount: '', photo: null, openedOn: null, paoMonths: null, status: 'in_use', notes: '', preferredSlot: null, alternativeOf: null };

export default function SkinProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const d = useSkinData();
  const existing = id && id !== 'new' ? d.products.find((p) => p.id === id && !p.deletedAt) : undefined;
  const [f, setF] = useState<ProductDraft>(EMPTY);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => { void ensureSkinDefaults(store); }, [store]);
  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      const { id: _i, createdAt: _c, updatedAt: _u, version: _v, deletedAt: _d, source: _s, isDemo: _x, ...rest } = existing;
      setF({ ...EMPTY, ...rest });
      setLoadedId(existing.id);
    }
  }, [existing, loadedId]);

  if (id !== 'new' && !existing) {
    return <Screen><BackButton fallback="/skin" /><T v="body">Produsul nu mai există.</T></Screen>;
  }
  const set = <K extends keyof ProductDraft>(k: K, v: ProductDraft[K]) => setF((x) => ({ ...x, [k]: v }));
  const toggleActive = (a: SkinActive) => set('actives', f.actives.includes(a) ? f.actives.filter((x) => x !== a) : [...f.actives, a]);
  const save = async () => {
    setErr(null);
    try {
      const pid = await saveProduct(store, f, existing?.id);
      setMsg('Salvat.');
      if (!existing) router.replace({ pathname: '/skin/product/[id]', params: { id: pid } });
    } catch (e) { setErr((e as Error).message); }
  };
  const photo = async () => {
    try {
      const p = await pickImage(700);
      if (p) set('photo', { id: newId(), kind: 'image', name: p.name, mime: p.mime, size: p.size, dataUrl: p.dataUrl, createdAt: new Date().toISOString() });
    } catch (e) { setErr((e as Error).message); }
  };
  const exp = existing ? expiryInfo({ ...existing, ...f } as SkinProduct, today) : null;
  const usage = existing ? productUsage(d, existing.id, today) : [];
  const notes = existing ? productNotes({ ...existing, ...f } as SkinProduct, d.products) : [];

  return (
    <Screen bottomInset={80}>
      <BackButton fallback="/skin" />
      <EditorialHeader title={existing ? f.name || 'Produs' : 'Produs nou.'} compact small />
      {f.brand ? <T v="label" style={{ marginTop: -space.md }}>{f.brand}</T> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.lg }}>
        {f.photo?.dataUrl ? <Image source={{ uri: f.photo.dataUrl }} style={{ width: 96, height: 96, borderRadius: radius.md }} accessibilityLabel="Fotografia produsului" />
          : <View style={{ width: 96, height: 96, borderRadius: radius.md, backgroundColor: colors.surfaceMilo, alignItems: 'center', justifyContent: 'center' }}><T v="label">Fără foto</T></View>}
        <View style={{ gap: space.sm }}>
          <Button label={f.photo ? 'Schimbă fotografia' : 'Adaugă fotografia ta'} variant="ghost" onPress={photo} />
          {f.photo ? <Pressable onPress={() => set('photo', null)} accessibilityRole="button" hitSlop={8}><T v="label">Elimină fotografia</T></Pressable> : null}
        </View>
      </View>

      {existing?.usage ? (
        <View style={kitStyles.box}>
          <T v="meta">Cum se aplică</T>
          <T v="body" style={{ marginTop: 4 }}>{existing.usage}</T>
          {existing.amount ? <T v="label" style={{ marginTop: 4 }}>Cantitate: {existing.amount}</T> : null}
        </View>
      ) : null}
      <Warnings items={notes} />
      {exp ? <T v="label" style={{ marginTop: space.md, color: exp.daysLeft < 0 ? colors.warning : colors.ink }}>{exp.daysLeft < 0 ? `A expirat pe ${longDate(exp.date)} (după deschidere).` : `Valabil până pe ${longDate(exp.date)} (${exp.daysLeft} zile).`}</T> : null}

      <Field label="Nume" error={err}><Input value={f.name} onChangeText={(v) => set('name', v)} placeholder="ex. Glow Rich Serum" /></Field>
      <Field label="Brand"><Input value={f.brand ?? ''} onChangeText={(v) => set('brand', v)} /></Field>
      <Field label="Categorie">
        <Chips>{(Object.keys(CATEGORY_LABEL) as SkinCategory[]).map((c) => <Chip key={c} small label={CATEGORY_LABEL[c]} selected={f.category === c} onPress={() => set('category', c)} />)}</Chips>
      </Field>
      <Field label="Ingrediente active" hint="Folosite pentru avertizări și statistici. Retinoid, exfoliant și acid azelaic sunt considerate potențial iritante.">
        <Chips>{(Object.keys(ACTIVE_LABEL) as SkinActive[]).map((a) => <Chip key={a} small label={ACTIVE_LABEL[a]} selected={f.actives.includes(a)} onPress={() => toggleActive(a)} />)}</Chips>
      </Field>
      <Field label="Concentrații / detalii"><Input value={f.activesText ?? ''} onChangeText={(v) => set('activesText', v)} placeholder="ex. vitamina C 10%, acid ferulic 1%" /></Field>
      <Field label="Beneficii"><Input value={f.benefits ?? ''} onChangeText={(v) => set('benefits', v)} multiline /></Field>
      <Field label="Instrucțiuni de utilizare"><Input value={f.usage ?? ''} onChangeText={(v) => set('usage', v)} multiline /></Field>
      <Field label="Cantitate recomandată"><Input value={f.amount ?? ''} onChangeText={(v) => set('amount', v)} placeholder="ex. 2–3 picături" /></Field>
      <Field label="Data deschiderii">
        <DateField label="Data deschiderii" value={f.openedOn ?? null} onChange={(v) => set('openedOn', v)} defaultDate={today} emptyLabel="Nedeschis / necunoscut" />
      </Field>
      <Field label="Valabilitate după deschidere (PAO)" hint="Simbolul cu borcănelul deschis de pe ambalaj, ex. 12M. 0 = necunoscut.">
        <Stepper value={f.paoMonths ?? 0} onChange={(v) => set('paoMonths', v || null)} min={0} max={60} label="Luni" suffix=" luni" />
      </Field>
      <Field label="Status">
        <Chips>{(Object.keys(STATUS_LABEL) as SkinProduct['status'][]).map((st) => <Chip key={st} small label={STATUS_LABEL[st]} selected={f.status === st} onPress={() => set('status', st)} />)}</Chips>
      </Field>
      <Field label="Momentul preferat">
        <Chips>
          <Chip small label="Oricând" selected={!f.preferredSlot} onPress={() => set('preferredSlot', null)} />
          <Chip small label="Dimineața" selected={f.preferredSlot === 'morning'} onPress={() => set('preferredSlot', 'morning')} />
          <Chip small label="Seara" selected={f.preferredSlot === 'evening'} onPress={() => set('preferredSlot', 'evening')} />
        </Chips>
      </Field>
      <Field label="Observații personale"><Input value={f.notes ?? ''} onChangeText={(v) => set('notes', v)} multiline /></Field>

      <View style={kitStyles.actions}><Button label="Salvează" onPress={save} /></View>
      {msg ? <StatusNote>{msg}</StatusNote> : null}

      {existing ? (
        <>
          <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Folosit în</T>
          <T v="label">{usage.length ? usage.join(', ') : 'Nu apare în programul curent.'}</T>
          <View style={kitStyles.actions}>
            {usage.length ? <Button label="Înlocuiește în program cu…" variant="ghost" onPress={() => setReplace(true)} /> : null}
            {!confirmDel ? <Button label="Șterge produsul" variant="ghost" onPress={() => setConfirmDel(true)} /> : null}
          </View>
          {confirmDel ? (
            <View style={kitStyles.box}>
              <T v="label" style={{ color: colors.ink }}>Ștergi „{existing.name}”? Istoricul rutinelor rămâne, dar fișa dispare. Dacă doar l-ai terminat, alege status „Terminat”.</T>
              <View style={kitStyles.actions}>
                <Button label="Da, șterge" variant="danger" onPress={async () => { try { await deleteProduct(store, d, existing, today); router.back(); } catch (e) { setErr((e as Error).message); setConfirmDel(false); } }} />
                <Button label="Renunță" variant="ghost" onPress={() => setConfirmDel(false)} />
              </View>
            </View>
          ) : null}
          {replace ? (
            <ProductPicker products={d.products} exclude={[existing.id]} title={`Înlocuiește ${existing.name} cu`} onClose={() => setReplace(false)}
              onPick={async (p) => { setReplace(false); try { await replaceProductInSchedule(store, d, today, existing.id, p.id); setMsg(`Înlocuit cu ${p.name} de azi înainte.`); } catch (e) { setErr((e as Error).message); } }} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
