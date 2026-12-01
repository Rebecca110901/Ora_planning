/** Piese pentru Finance: formulare (tranzacție, cont, obligație, economii) și graficul donut. */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import {
  addTransaction, createAccount, createObligation, createSavingGoal, deleteTransaction, fmtMoney, parseAmount, txTypeLabel, updateAccount,
  updateObligation, updateTransaction, validateTx, type TxDraft,
} from '@/domain/finance';
import { addDays, toLocalDate } from '@/domain/time';
import type { Account, Obligation, Transaction } from '@/domain/types';
import { Button, T } from './components';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from './kit';
import { useTaskSheet } from './TaskSheet';
import { categoryColor, colors, fonts, space } from './theme';

export function useFinRun() {
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<ActionLogEntry | unknown>, msg?: string) => {
    try {
      const r = await fn();
      const id = r && typeof r === 'object' ? ('changes' in r ? (r as ActionLogEntry).id : 'actionId' in r ? (r as { actionId: string }).actionId : 'entry' in r ? (r as { entry: ActionLogEntry }).entry.id : undefined) : undefined;
      if (msg) notify(msg, id);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
}

export const ACCOUNT_TYPE_LABEL: Record<Account['type'], string> = {
  cash: 'Numerar', bank: 'Cont curent', card: 'Card de debit', credit_card: 'Card de credit', meal_voucher: 'Tichete', savings: 'Economii',
};

/* ---------- Donut ---------- */

export function Donut({ parts, size = 150, center }: { parts: { value: number; color: string; label: string }[]; size?: number; center?: React.ReactNode }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = size / 2 - 10;
  const c = size / 2;
  let a0 = -Math.PI / 2;
  const arcs = total > 0 ? parts.map((p) => {
    const a1 = a0 + (p.value / total) * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const gap = parts.length > 1 ? 0.012 : 0;
    const s0 = a0 + gap, s1 = a1 - gap;
    const d = `M ${c + r * Math.cos(s0)} ${c + r * Math.sin(s0)} A ${r} ${r} 0 ${large} 1 ${c + r * Math.cos(s1)} ${c + r * Math.sin(s1)}`;
    a0 = a1;
    return { d, color: p.color, full: p.value === total };
  }) : [];
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityLabel={`Distribuție: ${parts.map((p) => `${p.label} ${Math.round((p.value / (total || 1)) * 100)}%`).join(', ')}`}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={c} cy={c} r={r} stroke="#ECE6DA" strokeWidth={14} fill="none" />
        {arcs.map((a, i) => (a.full ? <Circle key={i} cx={c} cy={c} r={r} stroke={a.color} strokeWidth={14} fill="none" /> : <Path key={i} d={a.d} stroke={a.color} strokeWidth={14} fill="none" strokeLinecap="butt" />))}
      </Svg>
      {center}
    </View>
  );
}

/* ---------- Tranzacție ---------- */

export function TxForm({ tx, preset, onClose, onRefund }: { tx?: Transaction; preset?: Partial<TxDraft>; onClose: () => void; onRefund?: (t: Transaction) => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useFinRun();
  const today = toLocalDate(new Date(), profile.timezone);
  const accounts = useCollection('accounts').filter((a) => !a.deletedAt && !a.archived);
  const cats = useCollection('financeCategories').filter((c) => !c.deletedAt && !c.hidden).sort((a, b) => a.order - b.order);
  const [d, setD] = useState<TxDraft>(() => tx
    ? { type: tx.type, amountMinor: tx.amountMinor, accountId: tx.accountId, toAccountId: tx.toAccountId, date: tx.date, categoryId: tx.categoryId, merchant: tx.merchant, note: tx.note, refundOfId: tx.refundOfId }
    : { type: 'expense', amountMinor: 0, accountId: accounts.find((a) => a.type === 'card' || a.type === 'bank')?.id ?? accounts[0]?.id ?? '', date: today, ...preset });
  const [amount, setAmount] = useState(tx ? String(tx.amountMinor / 100).replace('.', ',') : preset?.amountMinor ? String(preset.amountMinor / 100).replace('.', ',') : '');
  const [error, setError] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (p: Partial<TxDraft>) => setD((x) => ({ ...x, ...p }));

  if (!accounts.length) {
    return (
      <BottomSheet title="Tranzacție" onClose={onClose}>
        <T v="body">Adaugă întâi un cont (numerar, card sau cont curent) din Overview › Conturi.</T>
      </BottomSheet>
    );
  }

  const save = async () => {
    const minor = parseAmount(amount);
    if (minor == null || minor <= 0) return setError('Scrie o sumă, ex. 45 sau 12,50.');
    const draft = { ...d, amountMinor: minor };
    const err = validateTx(store, tx ? { ...draft, obligationId: null } : draft);
    if (err) return setError(err);
    const ok = tx ? await run(() => updateTransaction(store, tx, draft), 'Salvat.') : await run(() => addTransaction(store, draft), `${txTypeLabel(d.type)} înregistrat${d.type === 'expense' || d.type === 'adjustment' ? 'ă' : ''}.`);
    if (ok) onClose();
  };
  const kindCats = cats.filter((c) => c.kind === (d.type === 'income' ? 'income' : 'expense'));

  return (
    <BottomSheet title={tx ? 'Editează tranzacția' : 'Tranzacție nouă'} onClose={onClose} footer={<Button label="Salvează" onPress={save} />}>
      <Chips>
        {(['expense', 'income', 'transfer'] as const).map((t) => <Chip key={t} label={txTypeLabel(t)} selected={d.type === t} onPress={() => set({ type: t, categoryId: undefined })} />)}
        {tx?.type === 'refund' || tx?.type === 'adjustment' ? <Chip label={txTypeLabel(tx.type)} selected onPress={() => undefined} /> : null}
      </Chips>
      <Field label="Suma (lei)" error={error}>
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0,00" autoFocus={!tx} accessibilityLabel="Suma în lei" style={{ fontSize: 24, fontFamily: fonts.sansMedium }} />
      </Field>
      <Field label={d.type === 'transfer' ? 'Din contul' : 'Cont'}>
        <Chips>{accounts.map((a) => <Chip key={a.id} small label={a.name} selected={d.accountId === a.id} onPress={() => set({ accountId: a.id })} />)}</Chips>
      </Field>
      {d.type === 'transfer' ? (
        <Field label="În contul" hint="Retragerea de numerar și plata cardului de credit sunt transferuri — nu cheltuieli.">
          <Chips>{accounts.filter((a) => a.id !== d.accountId).map((a) => <Chip key={a.id} small label={a.name} selected={d.toAccountId === a.id} onPress={() => set({ toAccountId: a.id })} />)}</Chips>
        </Field>
      ) : (
        <Field label="Categorie">
          <Chips>{kindCats.map((c) => <Chip key={c.id} small label={c.name} dot={categoryColor(c.color)} selected={d.categoryId === c.id} onPress={() => set({ categoryId: d.categoryId === c.id ? undefined : c.id })} />)}</Chips>
        </Field>
      )}
      {d.type !== 'transfer' ? (
        <Field label={d.type === 'income' ? 'De la' : 'Comerciant'}>
          <Input value={d.merchant ?? ''} onChangeText={(merchant) => set({ merchant })} placeholder={d.type === 'income' ? 'ex. Angajator' : 'ex. Lidl'} maxLength={80} accessibilityLabel="Comerciant" />
        </Field>
      ) : null}
      <Field label="Data">
        <DateField value={d.date} onChange={(date) => set({ date: date ?? today })} label="Data tranzacției" defaultDate={today} emptyLabel="Azi" />
      </Field>
      <Field label="Notă">
        <Input value={d.note ?? ''} onChangeText={(note) => set({ note })} placeholder="Opțional" maxLength={200} accessibilityLabel="Notă" />
      </Field>
      {tx ? (
        <View style={kitStyles.actions}>
          {tx.type === 'expense' && onRefund ? <Button label="Înregistrează o rambursare" variant="ghost" onPress={() => { onClose(); onRefund(tx); }} /> : null}
          {confirmDel
            ? <Button label="Confirm ștergerea" variant="danger" onPress={async () => { if (await run(() => deleteTransaction(store, tx), 'Tranzacție ștearsă.')) onClose(); }} />
            : <Button label="Șterge" variant="danger" onPress={() => setConfirmDel(true)} />}
        </View>
      ) : null}
      {tx?.obligationId ? <T v="label" style={{ marginTop: space.sm, fontSize: 13 }}>Plata unei obligații. Dacă o ștergi, obligația redevine neplătită.</T> : null}
    </BottomSheet>
  );
}

export function RefundForm({ of, onClose }: { of: Transaction; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useFinRun();
  const [amount, setAmount] = useState(String(of.amountMinor / 100).replace('.', ','));
  const today = toLocalDate(new Date(), profile.timezone);
  return (
    <BottomSheet title="Rambursare" onClose={onClose} footer={<Button label="Înregistrează" onPress={async () => { const m = parseAmount(amount); if (m && await run(() => addTransaction(store, { type: 'refund', amountMinor: m, accountId: of.accountId, date: today, refundOfId: of.id, merchant: of.merchant, categoryId: of.categoryId }), 'Rambursare înregistrată.')) onClose(); }} />}>
      <T v="label">Pentru {of.merchant ?? 'cheltuiala'} din {of.date} ({fmtMoney(of.amountMinor)}). Scade cheltuiala categoriei, nu e venit.</T>
      <Field label="Suma rambursată">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Suma rambursată" />
      </Field>
    </BottomSheet>
  );
}

/* ---------- Cont ---------- */

export function AccountForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useFinRun();
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<Account['type']>(account?.type ?? 'bank');
  const [opening, setOpening] = useState(account ? String(account.openingBalanceMinor / 100).replace('.', ',') : '');
  const [error, setError] = useState<string | null>(null);
  const today = toLocalDate(new Date(), profile.timezone);
  const save = async () => {
    const neg = opening.trim().startsWith('-');
    const m = parseAmount(opening.replace('-', '') || '0');
    if (m == null) return setError('Soldul nu e valid.');
    const value = neg ? -m : m;
    const ok = account
      ? await run(() => updateAccount(store, account, { name: name.trim(), type, openingBalanceMinor: value }), 'Salvat.')
      : await run(() => createAccount(store, { name, type, openingBalanceMinor: value, openingDate: today }), 'Cont adăugat.');
    if (ok) onClose();
  };
  return (
    <BottomSheet title={account ? 'Editează contul' : 'Cont nou'} onClose={onClose} footer={<Button label="Salvează" onPress={save} disabled={!name.trim()} />}>
      <Field label="Nume" error={error}>
        <Input value={name} onChangeText={setName} placeholder="ex. BT cont curent" maxLength={60} autoFocus={!account} accessibilityLabel="Numele contului" />
      </Field>
      <Field label="Tip">
        <Chips>{(Object.keys(ACCOUNT_TYPE_LABEL) as Account['type'][]).map((t) => <Chip key={t} small label={ACCOUNT_TYPE_LABEL[t]} selected={type === t} onPress={() => setType(t)} />)}</Chips>
      </Field>
      <Field label={account ? 'Sold inițial' : 'Soldul de azi'} hint={type === 'credit_card' ? 'Pentru cardul de credit, scrie datoria cu minus (ex. -350).' : 'Soldul manual nu se actualizează singur; îl poți reconcilia oricând.'}>
        <Input value={opening} onChangeText={setOpening} keyboardType="numbers-and-punctuation" placeholder="0" accessibilityLabel="Sold" />
      </Field>
      {account ? (
        <View style={kitStyles.actions}>
          <Button label={account.archived ? 'Reactivează' : 'Arhivează'} variant="ghost" onPress={async () => { if (await run(() => updateAccount(store, account, { archived: !account.archived }), account.archived ? 'Reactivat.' : 'Arhivat. Tranzacțiile rămân.')) onClose(); }} />
        </View>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Obligație ---------- */

export function ObligationForm({ obligation, direction = 'out', onClose }: { obligation?: Obligation; direction?: 'out' | 'in'; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useFinRun();
  const today = toLocalDate(new Date(), profile.timezone);
  const cats = useCollection('financeCategories').filter((c) => !c.deletedAt && !c.hidden && c.kind === (direction === 'in' ? 'income' : 'expense')).sort((a, b) => a.order - b.order);
  const [title, setTitle] = useState(obligation?.title ?? '');
  const [amount, setAmount] = useState(obligation ? String(obligation.amountMinor / 100).replace('.', ',') : '');
  const [due, setDue] = useState(obligation?.dueDate ?? addDays(today, 7));
  const [rule, setRule] = useState<'monthly' | 'quarterly' | 'yearly' | null>((obligation?.recurrenceRule as 'monthly') ?? (direction === 'in' ? 'monthly' : null));
  const [categoryId, setCat] = useState(obligation?.categoryId);
  const [variable, setVariable] = useState(!!obligation?.variable);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const m = parseAmount(amount);
    if (!m) return setError('Scrie suma.');
    const ok = obligation
      ? await run(() => updateObligation(store, obligation, { title: title.trim(), amountMinor: m, dueDate: due, recurrenceRule: rule, categoryId, variable }), 'Salvat.')
      : await run(() => createObligation(store, { title, amountMinor: m, dueDate: due, recurrenceRule: rule, categoryId, direction, variable }), direction === 'in' ? 'Venit așteptat adăugat.' : 'Obligație adăugată. Primești reminder înainte de scadență.');
    if (ok) onClose();
  };
  return (
    <BottomSheet title={obligation ? 'Editează' : direction === 'in' ? 'Venit așteptat' : 'Obligație nouă'} onClose={onClose} footer={<Button label="Salvează" onPress={save} disabled={!title.trim()} />}>
      <Field label={direction === 'in' ? 'Ce încasezi' : 'Ce plătești'} error={error}>
        <Input value={title} onChangeText={setTitle} placeholder={direction === 'in' ? 'ex. Salariu' : 'ex. Internet, chirie, rată'} maxLength={80} autoFocus={!obligation} accessibilityLabel="Titlu" />
      </Field>
      <Field label="Suma (lei)">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" accessibilityLabel="Suma" />
      </Field>
      <Field label={direction === 'in' ? 'Data' : 'Scadența'}>
        <DateField value={due} onChange={(v) => setDue(v ?? today)} label="Scadența" defaultDate={today} emptyLabel="Azi" />
      </Field>
      <Field label="Se repetă">
        <Chips>
          {([[null, 'O singură dată'], ['monthly', 'Lunar'], ['quarterly', 'Trimestrial'], ['yearly', 'Anual']] as const).map(([v, l]) => <Chip key={l} small label={l} selected={rule === v} onPress={() => setRule(v)} />)}
        </Chips>
      </Field>
      <Field label="Categorie">
        <Chips>{cats.map((c) => <Chip key={c.id} small label={c.name} dot={categoryColor(c.color)} selected={categoryId === c.id} onPress={() => setCat(categoryId === c.id ? undefined : c.id)} />)}</Chips>
      </Field>
      <View style={{ marginTop: space.md }}>
        <Chip small label={variable ? 'Suma variază (estimare) ✓' : 'Suma variază (ex. curent)?'} selected={variable} onPress={() => setVariable(!variable)} />
      </View>
    </BottomSheet>
  );
}

/* ---------- Economii ---------- */

export function SavingForm({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const run = useFinRun();
  const today = toLocalDate(new Date(), profile.timezone);
  const savingsAccounts = useCollection('accounts').filter((a) => !a.deletedAt && !a.archived && a.type === 'savings');
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | undefined>(savingsAccounts[0]?.id);
  return (
    <BottomSheet title="Obiectiv de economii" onClose={onClose} footer={<Button label="Creează" disabled={!title.trim()} onPress={async () => { const m = parseAmount(target); if (!m) return; if (await run(() => createSavingGoal(store, { title, targetMinor: m, deadline, accountId }), 'Creat.')) onClose(); }} />}>
      <Field label="Pentru ce"><Input value={title} onChangeText={setTitle} placeholder="ex. Fond de urgență" maxLength={80} autoFocus accessibilityLabel="Pentru ce economisești" /></Field>
      <Field label="Ținta (lei)"><Input value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="ex. 10000" accessibilityLabel="Ținta" /></Field>
      <Field label="Termen"><DateField value={deadline} onChange={setDeadline} label="Termen" emptyLabel="Fără termen" defaultDate={addDays(today, 180)} /></Field>
      <Field label="Cont de economii" hint="Opțional: contribuțiile devin transferuri reale în acest cont (nu cheltuieli).">
        <Chips>
          <Chip small label="Fără cont" selected={!accountId} onPress={() => setAccountId(undefined)} />
          {savingsAccounts.map((a) => <Chip key={a.id} small label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />)}
        </Chips>
      </Field>
    </BottomSheet>
  );
}

export function Legend({ items }: { items: { label: string; value: string; color: string }[] }) {
  return (
    <View style={{ flex: 1, gap: 6 }}>
      {items.map((x) => (
        <View key={x.label} style={styles.legendRow}>
          <View style={[styles.dot, { backgroundColor: x.color }]} />
          <T v="label" style={{ flex: 1, color: colors.ink }} numberOfLines={1}>{x.label}</T>
          <T v="label">{x.value}</T>
        </View>
      ))}
    </View>
  );
}

export function MoneyRow({ title, sub, amount, tone, onPress }: { title: string; sub?: string; amount: string; tone?: 'in' | 'out' | 'neutral'; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={kitStyles.row} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${title}, ${amount}${sub ? ', ' + sub : ''}`}>
      <View style={{ flex: 1 }}>
        <T v="body" numberOfLines={1}>{title}</T>
        {sub ? <T v="label" style={{ fontSize: 12 }} numberOfLines={1}>{sub}</T> : null}
      </View>
      <T v="body" style={{ fontFamily: fonts.sansMedium, color: tone === 'in' ? colors.primary : colors.ink }}>{amount}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
});
