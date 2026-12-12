/**
 * Shopping. — liste pe magazine/scopuri, produse pe categorii cu cantități și sursă,
 * shopping mode (bife mari, progres, ascunde bifate) și bonuri citite cu AI.
 */
import { useLocalSearchParams } from 'expo-router';
import { Camera, Check, EyeOff, Eye, MoreHorizontal } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { miloClient } from '@/data/miloClient';
import { getAccessCode } from '@/data/secret';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { budgetStatus, fmtMoney, monthOf, parseAmount } from '@/domain/finance';
import { readReceipt } from '@/domain/milo/receipt';
import { addPurchasesToInventory, receiptInventoryItems } from '@/domain/inventory';
import {
  activeLists, addItems, clearChecked, confirmReceipt, createList, deleteItem, deleteList, duplicateList, findDuplicateReceipt, fmtQty, hashString,
  listItems, listTotals, matchReceiptItems, parseQuickItems, SHOP_CATEGORIES, toggleItem, updateItem, updateList, type ReceiptProposal,
} from '@/domain/shopping';
import { excludeFromMenuGrocery, groceryText, isMenuGroceryItem } from '@/domain/menu';
import { toLocalDate } from '@/domain/time';
import type { ShoppingItem, ShoppingList } from '@/domain/types';
import { pickReceiptImage } from '@/ui/attachments';
import { Button, EditorialHeader, EmptyState, Screen, StatusNote, T } from '@/ui/components';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar } from '@/ui/kit';
import { copyText } from '@/ui/menuUi';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, radius, space } from '@/ui/theme';

function useRun() {
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      const r = await fn();
      const id = r && typeof r === 'object' ? ('changes' in r ? (r as unknown as { id: string }).id : 'entry' in r ? (r as { entry: { id: string } }).entry.id : undefined) : undefined;
      if (msg) notify(msg, id);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
}

const originLabel = (it: ShoppingItem, recipes: { id: string; title: string }[]) => {
  const fromRecipe = it.origin.filter((o) => o.type === 'recipe' || o.type === 'meal_plan').map((o) => recipes.find((r) => r.id === o.refId)?.title).filter(Boolean);
  if (fromRecipe.length) return `din ${[...new Set(fromRecipe)].join(', ')}`;
  if (it.origin.some((o) => o.type === 'conversation')) return 'de la Milo';
  return '';
};

export default function ShoppingScreen() {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const { notify } = useTaskSheet();
  const today = toLocalDate(new Date(), profile.timezone);
  const lists = activeLists(useCollection('shoppingLists'));
  const allItems = useCollection('shoppingItems');
  const recipes = useCollection('recipes');
  const params = useLocalSearchParams<{ mode?: string; list?: string }>();
  const [listId, setListId] = useState<string | null>(params.list ?? null);
  const list = lists.find((l) => l.id === listId) ?? lists[0];
  const items = list ? listItems(allItems, list.id) : [];
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'list' | 'shop'>(params.mode === 'shop' ? 'shop' : 'list');
  const [hideDone, setHideDone] = useState(false);
  const [edit, setEdit] = useState<ShoppingItem | null>(null);
  const [listOpts, setListOpts] = useState(false);
  const [newList, setNewList] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const totals = listTotals(items);
  const food = useCollection('financeCategories').find((c) => c.name === 'Alimente');
  const foodBudget = food ? budgetStatus(useCollection('budgets'), useCollection('transactions'), useCollection('obligations'), monthOf(today)).find((b) => b.categoryId === food.id) : undefined;

  const add = async () => {
    if (!text.trim()) return;
    const l = list ?? (await createList(store, 'Cumpărături'));
    const r = await addItems(store, l.id, parseQuickItems(text)).catch((e) => { run(() => Promise.reject(e)); return null; });
    if (r) {
      setText('');
      run(async () => r.entry, r.merged ? `Adăugat. ${r.merged} ${r.merged === 1 ? 'produs a fost însumat' : 'produse au fost însumate'} cu ce era deja.` : 'Adăugat.');
    }
  };

  const visible = items.filter((i) => !(hideDone && i.checked));
  const cats = [...SHOP_CATEGORIES, ...new Set(items.map((i) => i.category ?? 'Altele').filter((c) => !SHOP_CATEGORIES.includes(c)))];

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={mode === 'shop' ? 40 : 64}>
        <BackButton />
        <EditorialHeader title={mode === 'shop' ? (list?.title ?? 'Shopping') + '.' : 'Shopping.'} compact right={list ? (
          <Pressable onPress={() => setListOpts(true)} accessibilityRole="button" accessibilityLabel="Opțiuni listă" style={kitStyles.iconBtn}><MoreHorizontal size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
        ) : undefined} />

        {mode === 'list' ? (
          <Chips>
            {lists.map((l) => <Chip key={l.id} small label={`${l.title}${l.store ? ` · ${l.store}` : ''}`} selected={list?.id === l.id} onPress={() => setListId(l.id)} />)}
            <Chip small label="+ Listă" selected={false} onPress={() => setNewList(true)} />
          </Chips>
        ) : null}

        {list ? (
          <View style={{ marginTop: space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <T v="label" style={{ flex: 1 }}>{totals.done} din {totals.total} în coș{totals.estimated ? ` · estimat ${fmtMoney(totals.estimated)}` : ''}</T>
              {mode === 'shop' ? (
                <Pressable onPress={() => setHideDone(!hideDone)} accessibilityRole="button" accessibilityLabel={hideDone ? 'Arată produsele bifate' : 'Ascunde produsele bifate'} style={kitStyles.iconBtn}>
                  {hideDone ? <Eye size={20} color={colors.ink} strokeWidth={1.5} /> : <EyeOff size={20} color={colors.ink} strokeWidth={1.5} />}
                </Pressable>
              ) : null}
            </View>
            <ProgressBar value={totals.total ? totals.done / totals.total : null} label="Progres cumpărături" />
            {foodBudget && totals.estimated ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Buget Alimente rămas luna asta: {fmtMoney(foodBudget.limit - foodBudget.spent)} {totals.estimated > foodBudget.limit - foodBudget.spent ? '— estimarea îl depășește' : ''}</T> : null}
          </View>
        ) : null}

        {mode === 'list' ? (
          <View style={{ marginTop: space.lg }}>
            <Input value={text} onChangeText={setText} placeholder="ex. 2 kg cartofi, lapte, 6 ouă, detergent" onSubmitEditing={add} returnKeyType="done" accessibilityLabel="Adaugă produse" />
            <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
              <Button label="Adaugă" onPress={add} disabled={!text.trim()} />
              {items.length ? <Button label="Sunt în magazin" variant="ghost" onPress={() => setMode('shop')} /> : null}
            </View>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md, flexWrap: 'wrap' }}>
            <Button label="Gata cu cumpărăturile" variant="ghost" onPress={() => setMode('list')} />
          </View>
        )}

        {!list || !items.length ? (
          <EmptyState title="Lista e goală." body="Scrie produsele separate prin virgulă. Le grupez pe raioane și însumez cantitățile când se potrivesc. Bifarea nu înseamnă cheltuială — aceea vine din bon." />
        ) : null}

        {cats.map((c) => {
          const inCat = visible.filter((i) => (i.category ?? 'Altele') === c).sort((a, b) => Number(a.checked) - Number(b.checked) || a.name.localeCompare(b.name));
          if (!inCat.length) return null;
          return (
            <View key={c} style={{ marginTop: space.lg }}>
              <T v="meta" style={{ marginBottom: space.xs }}>{c}</T>
              {inCat.map((i) => {
                const src = originLabel(i, recipes);
                return (
                  <View key={i.id} style={[kitStyles.row, mode === 'shop' && { minHeight: 64 }]}>
                    <Pressable onPress={() => run(() => toggleItem(store, i))} accessibilityRole="checkbox" accessibilityState={{ checked: i.checked }} accessibilityLabel={`${i.name} ${fmtQty(i)}`} style={[styles.check, mode === 'shop' && styles.checkBig, i.checked && styles.checkOn]}>
                      {i.checked ? <Check size={mode === 'shop' ? 22 : 15} color={colors.onPrimary} strokeWidth={2.4} /> : null}
                    </Pressable>
                    <Pressable style={{ flex: 1 }} onPress={() => (mode === 'shop' ? run(() => toggleItem(store, i)) : setEdit(i))} accessibilityRole="button" accessibilityHint={mode === 'shop' ? 'Bifează' : 'Editează'}>
                      <T v="body" style={[mode === 'shop' && { fontSize: 19 }, i.checked && { color: colors.muted, textDecorationLine: 'line-through' }]}>{i.name}</T>
                      {fmtQty(i) || src || i.note ? <T v="label" style={{ fontSize: 12 }}>{[fmtQty(i), src, i.note].filter(Boolean).join(' · ')}</T> : null}
                    </Pressable>
                    {i.actualPriceMinor != null ? <T v="label">{fmtMoney(i.actualPriceMinor)}</T> : i.estimatedPriceMinor != null ? <T v="label">~{fmtMoney(i.estimatedPriceMinor)}</T> : null}
                  </View>
                );
              })}
            </View>
          );
        })}

        {list && items.length ? (
          <View style={kitStyles.actions}>
            <Pressable onPress={() => setReceipt(true)} accessibilityRole="button" style={styles.receiptBtn}>
              <Camera size={18} color={colors.onPrimary} strokeWidth={1.6} />
              <T v="button" style={{ color: colors.onPrimary, fontFamily: fonts.sansSemi }}>Am un bon</T>
            </Pressable>
            {totals.done ? <Button label="Scoate cumpărate" variant="ghost" onPress={() => run(async () => { await excludeFromMenuGrocery(store, items.filter((i) => i.checked && isMenuGroceryItem(i)).map((i) => i.name)); return clearChecked(store, list.id); }, 'Scoase. Ce n-ai găsit rămâne pentru data viitoare.')} /> : null}
            {totals.total > totals.done ? <Button label="Copiază lista" variant="ghost" onPress={async () => { const r = await copyText(groceryText(items)); notify(r === 'copied' ? 'Lista e copiată.' : r === 'shared' ? 'Gata.' : 'Nu am putut copia lista.'); }} /> : null}
          </View>
        ) : list ? (
          <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}>
            <Button label="Am un bon (fără listă)" variant="ghost" onPress={() => setReceipt(true)} />
          </View>
        ) : null}
      </Screen>

      {edit ? <ItemSheet it={edit} onClose={() => setEdit(null)} /> : null}
      {newList ? <NewListSheet onClose={(id) => { setNewList(false); if (id) setListId(id); }} /> : null}
      {listOpts && list ? <ListSheet l={list} onClose={() => setListOpts(false)} onSwitch={setListId} /> : null}
      {receipt && list ? <ReceiptSheet list={list} items={items} today={today} onClose={() => setReceipt(false)} /> : null}
    </View>
  );
}

function ItemSheet({ it, onClose }: { it: ShoppingItem; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const [name, setName] = useState(it.name);
  const [qty, setQty] = useState(it.quantity != null ? String(it.quantity).replace('.', ',') : '');
  const [unit, setUnit] = useState(it.unit ?? '');
  const [cat, setCat] = useState(it.category ?? 'Altele');
  const [price, setPrice] = useState(it.estimatedPriceMinor != null ? String(it.estimatedPriceMinor / 100).replace('.', ',') : '');
  const [note, setNote] = useState(it.note ?? '');
  const save = async () => {
    const q = qty.trim() ? Number(qty.replace(',', '.')) : null;
    if (q != null && (!Number.isFinite(q) || q <= 0)) return;
    if (await run(() => updateItem(store, it, { name: name.trim(), quantity: q, unit: unit.trim() || null, category: cat, estimatedPriceMinor: price.trim() ? parseAmount(price) : null, note: note.trim() || undefined }), 'Salvat.')) onClose();
  };
  return (
    <BottomSheet title="Produs" onClose={onClose} footer={<Button label="Salvează" onPress={save} disabled={!name.trim()} />}>
      <Field label="Nume"><Input value={name} onChangeText={setName} maxLength={80} accessibilityLabel="Numele produsului" /></Field>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label="Cantitate"><Input value={qty} onChangeText={setQty} keyboardType="decimal-pad" accessibilityLabel="Cantitate" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Unitate"><Input value={unit} onChangeText={setUnit} placeholder="kg, buc…" maxLength={10} accessibilityLabel="Unitate" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Preț estimat"><Input value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="lei" accessibilityLabel="Preț estimat" /></Field></View>
      </View>
      <Field label="Raion"><Chips>{SHOP_CATEGORIES.map((c) => <Chip key={c} small label={c} selected={cat === c} onPress={() => setCat(c)} />)}</Chips></Field>
      <Field label="Notă"><Input value={note} onChangeText={setNote} placeholder="ex. marca preferată" maxLength={120} accessibilityLabel="Notă" /></Field>
      {it.origin.length > 1 ? <T v="label" style={{ marginTop: space.sm, fontSize: 12 }}>Adunat din {it.origin.length} surse.</T> : null}
      <View style={kitStyles.actions}><Button label="Șterge" variant="danger" onPress={async () => { if (await run(async () => { if (isMenuGroceryItem(it)) await excludeFromMenuGrocery(store, it.name); return deleteItem(store, it); }, 'Șters.')) onClose(); }} /></View>
    </BottomSheet>
  );
}

function NewListSheet({ onClose }: { onClose: (id?: string) => void }) {
  const store = useStore();
  const [title, setTitle] = useState('');
  const [shop, setShop] = useState('');
  return (
    <BottomSheet title="Listă nouă" onClose={() => onClose()} footer={<Button label="Creează" disabled={!title.trim()} onPress={async () => { const l = await createList(store, title, shop); onClose(l.id); }} />}>
      <Field label="Nume"><Input value={title} onChangeText={setTitle} placeholder="ex. Săptămânal, Petrecere, Farmacie" maxLength={60} autoFocus accessibilityLabel="Numele listei" /></Field>
      <Field label="Magazin (opțional)"><Input value={shop} onChangeText={setShop} placeholder="ex. Lidl" maxLength={40} accessibilityLabel="Magazin" /></Field>
    </BottomSheet>
  );
}

function ListSheet({ l, onClose, onSwitch }: { l: ShoppingList; onClose: () => void; onSwitch: (id: string) => void }) {
  const store = useStore();
  const run = useRun();
  const [title, setTitle] = useState(l.title);
  const [shop, setShop] = useState(l.store ?? '');
  const [confirm, setConfirm] = useState(false);
  return (
    <BottomSheet title="Listă" onClose={onClose} footer={<Button label="Salvează" onPress={async () => { if (await run(() => updateList(store, l, { title: title.trim() || l.title, store: shop.trim() || undefined }), 'Salvat.')) onClose(); }} />}>
      <Field label="Nume"><Input value={title} onChangeText={setTitle} maxLength={60} accessibilityLabel="Numele listei" /></Field>
      <Field label="Magazin"><Input value={shop} onChangeText={setShop} maxLength={40} accessibilityLabel="Magazin" /></Field>
      <View style={kitStyles.actions}>
        <Button label="Refolosește lista" variant="ghost" onPress={async () => { const n = await duplicateList(store, l); onSwitch(n.id); onClose(); }} />
        <Button label="Arhivează" variant="ghost" onPress={async () => { if (await run(() => updateList(store, l, { archived: true }), 'Arhivată.')) onClose(); }} />
        {confirm ? <Button label="Confirm ștergerea" variant="danger" onPress={async () => { if (await run(() => deleteList(store, l), 'Listă ștearsă.')) onClose(); }} /> : <Button label="Șterge" variant="danger" onPress={() => setConfirm(true)} />}
      </View>
    </BottomSheet>
  );
}

/* ---------- Bon ---------- */

function ReceiptSheet({ list, items, today, onClose }: { list: ShoppingList; items: ShoppingItem[]; today: string; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const accounts = useCollection('accounts').filter((a) => !a.deletedAt && !a.archived);
  const cats = useCollection('financeCategories').filter((c) => !c.deletedAt && !c.hidden && c.kind === 'expense').sort((a, b) => a.order - b.order);
  const [img, setImg] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [merchant, setMerchant] = useState(list.store ?? '');
  const [date, setDate] = useState(today);
  const [total, setTotal] = useState('');
  const [accountId, setAccountId] = useState(accounts.find((a) => a.type === 'card')?.id ?? accounts[0]?.id);
  const [categoryId, setCategoryId] = useState(cats.find((c) => c.name === 'Alimente')?.id);
  const [matched, setMatched] = useState<{ itemId: string; name: string; priceMinor: number | null; on: boolean }[]>([]);
  const [proposal, setProposal] = useState<ReceiptProposal | null>(null);
  const [toInventory, setToInventory] = useState(true);

  const photo = async (fromGallery = false) => {
    setNote(null);
    try {
      const f = await pickReceiptImage(fromGallery);
      if (!f) return;
      setImg(f.dataUrl);
      if (!getAccessCode()) { setNote('Milo nu e conectat (codul de acces lipsește din Setări › Milo), așa că nu pot citi bonul. Completează manual sau conectează-l și încearcă din nou.'); return; }
      setReading(true);
      const p = await readReceipt(store, profile, miloClient, f.dataUrl);
      setProposal(p);
      if (p.merchant) setMerchant(p.merchant);
      if (p.date) setDate(p.date);
      if (p.totalMinor != null) setTotal(String(p.totalMinor / 100).replace('.', ','));
      setMatched(matchReceiptItems(p, items).map((m) => ({ ...m, on: true })));
      const dup = findDuplicateReceipt(store, { contentHash: hashString(f.dataUrl), merchant: p.merchant, date: p.date, totalMinor: p.totalMinor });
      setNote(dup ? `Atenție: pare deja înregistrat (${dup.merchant ?? 'bon'}, ${dup.date}).` : p.notes ? `Milo: ${p.notes}` : 'Verifică datele înainte să confirmi.');
    } catch (e) {
      setNote(`${(e as Error).message} Poți completa manual.`);
    } finally {
      setReading(false);
    }
  };

  const confirm = async () => {
    const m = parseAmount(total);
    if (!m || !accountId) return;
    const ok = await run(() => confirmReceipt(store, {
      imageUri: img, contentHash: img ? hashString(img) : undefined, merchant: merchant || 'Cumpărături', date, totalMinor: m, accountId, categoryId,
      listId: list.id, matched: matched.filter((x) => x.on).map((x) => ({ itemId: x.itemId, priceMinor: x.priceMinor })),
    }), `Bon înregistrat: o cheltuială de ${fmtMoney(m)} în Finance.`);
    const food = proposal ? receiptInventoryItems(proposal.items) : [];
    if (ok && toInventory && food.length) await run(() => addPurchasesToInventory(store, food.map((f) => ({ name: f.name, quantity: f.quantity, unit: f.unit })), date), `Bon înregistrat și ${food.length} produse în inventar.`);
    if (ok) onClose();
  };

  return (
    <BottomSheet title="Bon" onClose={onClose} footer={<Button label={total ? `Confirmă ${fmtMoney(parseAmount(total) ?? 0)}` : 'Confirmă'} onPress={confirm} disabled={!total.trim() || !accountId || reading} />}>
      {!accounts.length ? <StatusNote>Adaugă întâi un cont în Finance, ca bonul să aibă de unde plăti.</StatusNote> : null}
      {img ? <Image source={{ uri: img }} style={styles.receiptImg} resizeMode="contain" accessibilityLabel="Fotografia bonului" /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm, flexWrap: 'wrap' }}>
        <Button label={img ? 'Altă fotografie' : 'Fotografiază bonul'} variant={img ? 'ghost' : 'primary'} onPress={() => photo(false)} disabled={reading} />
        {!reading ? <Button label="Din galerie" variant="ghost" onPress={() => photo(true)} /> : null}
        {reading ? <><ActivityIndicator color={colors.primary} /><T v="label">Milo citește bonul…</T></> : null}
      </View>
      {!img ? <T v="label" style={{ fontSize: 12, marginTop: 6 }}>Fotografia e trimisă lui Milo doar pentru citire (~1–2 cenți din limita lunară) și rămâne pe telefon. Poți și completa manual mai jos.</T> : null}
      {note ? <StatusNote>{note}</StatusNote> : null}
      <Field label="Magazin"><Input value={merchant} onChangeText={setMerchant} maxLength={80} accessibilityLabel="Magazin" /></Field>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label="Total (lei)"><Input value={total} onChangeText={setTotal} keyboardType="decimal-pad" placeholder="0,00" accessibilityLabel="Totalul bonului" style={{ fontFamily: fonts.sansSemi }} /></Field></View>
      </View>
      <Field label="Data"><DateField value={date} onChange={(v) => setDate(v ?? today)} label="Data bonului" defaultDate={today} emptyLabel="Azi" /></Field>
      <Field label="Plătit din"><Chips>{accounts.map((a) => <Chip key={a.id} small label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />)}</Chips></Field>
      <Field label="Categorie"><Chips>{cats.map((c) => <Chip key={c.id} small label={c.name} selected={categoryId === c.id} onPress={() => setCategoryId(c.id)} />)}</Chips></Field>
      {matched.length ? (
        <Field label="Bifez din listă" hint="Produsele găsite pe bon; debifează ce nu se potrivește.">
          {matched.map((m) => (
            <Pressable key={m.itemId} onPress={() => setMatched((xs) => xs.map((x) => (x.itemId === m.itemId ? { ...x, on: !x.on } : x)))} style={kitStyles.row} accessibilityRole="checkbox" accessibilityState={{ checked: m.on }}>
              <View style={[styles.check, m.on && styles.checkOn]}>{m.on ? <Check size={14} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
              <T v="body" style={{ flex: 1 }}>{m.name}</T>
              {m.priceMinor != null ? <T v="label">{fmtMoney(m.priceMinor)}</T> : null}
            </Pressable>
          ))}
        </Field>
      ) : proposal?.items.length ? <T v="label" style={{ marginTop: space.md, fontSize: 12 }}>{proposal.items.length} produse pe bon, niciunul din lista curentă.</T> : null}
      {proposal && receiptInventoryItems(proposal.items).length ? (
        <Pressable onPress={() => setToInventory(!toInventory)} style={[kitStyles.row, { marginTop: space.sm }]} accessibilityRole="checkbox" accessibilityState={{ checked: toInventory }}>
          <View style={[styles.check, toInventory && styles.checkOn]}>{toInventory ? <Check size={14} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
          <View style={{ flex: 1 }}>
            <T v="body">Adaugă și în inventar</T>
            <T v="label" style={{ fontSize: 12 }} numberOfLines={2}>{receiptInventoryItems(proposal.items).map((f) => f.name).join(', ')}</T>
          </View>
        </Pressable>
      ) : null}
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Se înregistrează o singură cheltuială. Un bon deja confirmat nu poate fi adăugat a doua oară.</T>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  check: { width: 28, height: 28, borderRadius: 8, borderWidth: 1.5, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' },
  checkBig: { width: 40, height: 40, borderRadius: 12 },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  receiptBtn: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: space.lg, minHeight: 48 },
  receiptImg: { width: '100%', height: 220, borderRadius: radius.sm, backgroundColor: '#EFEBDF' },
});

