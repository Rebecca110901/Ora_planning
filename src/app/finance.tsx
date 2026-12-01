/**
 * Finance. — Overview · Tranzacții · Bugete · Obligații · Economii · Rapoarte.
 * Evidență manuală; valorile reale sunt separate de estimări (marcate ca atare).
 */
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import {
  addMonths, afterObligations, balances, budgetStatus, cancelObligation, categoryName, contribute, copyBudgets, fmtMoney, forecast, lastMonths,
  monthOf, monthSummary, parseAmount, reconcile, savedAmount, setBudget, settleObligation, upcomingObligations,
} from '@/domain/finance';
import { toLocalDate } from '@/domain/time';
import type { Account, Obligation, SavingGoal, Transaction } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, StatusNote, T } from '@/ui/components';
import { longDate, monthName } from '@/ui/format';
import { AccountForm, ACCOUNT_TYPE_LABEL, Donut, Legend, MoneyRow, ObligationForm, RefundForm, SavingForm, TxForm, useFinRun } from '@/ui/financeUi';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar, Stat, Tabs } from '@/ui/kit';
import { categoryColor, colors, fonts, hairline, radius, space } from '@/ui/theme';

type Tab = 'overview' | 'tx' | 'budgets' | 'obligations' | 'savings' | 'reports';
const monthLabel = (m: string) => `${monthName(Number(m.slice(5, 7)))} ${m.slice(0, 4)}`;

export default function FinanceScreen() {
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [tab, setTab] = useState<Tab>('overview');
  const [txForm, setTxForm] = useState<Transaction | 'new' | null>(null);
  const [refund, setRefund] = useState<Transaction | null>(null);

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={110}>
        <BackButton />
        <EditorialHeader title="Finance." compact />
        <Tabs value={tab} onChange={(v) => setTab(v as Tab)} options={[
          { value: 'overview', label: 'Overview' }, { value: 'tx', label: 'Tranzacții' }, { value: 'budgets', label: 'Bugete' },
          { value: 'obligations', label: 'Obligații' }, { value: 'savings', label: 'Economii' }, { value: 'reports', label: 'Rapoarte' },
        ]} />
        {tab === 'overview' ? <Overview today={today} onTx={setTxForm} onTab={setTab} /> : null}
        {tab === 'tx' ? <Transactions today={today} onTx={setTxForm} /> : null}
        {tab === 'budgets' ? <Budgets today={today} /> : null}
        {tab === 'obligations' ? <Obligations today={today} /> : null}
        {tab === 'savings' ? <Savings today={today} /> : null}
        {tab === 'reports' ? <Reports today={today} /> : null}
      </Screen>
      <Pressable onPress={() => setTxForm('new')} accessibilityRole="button" accessibilityLabel="Adaugă tranzacție" style={styles.fab}>
        <Plus size={28} color={colors.onPrimary} strokeWidth={1.6} />
      </Pressable>
      {txForm ? <TxForm tx={txForm === 'new' ? undefined : txForm} onClose={() => setTxForm(null)} onRefund={setRefund} /> : null}
      {refund ? <RefundForm of={refund} onClose={() => setRefund(null)} /> : null}
    </View>
  );
}

/* ---------- Overview ---------- */

function Overview({ today, onTx, onTab }: { today: string; onTx: (t: Transaction) => void; onTab: (t: Tab) => void }) {
  const accounts = useCollection('accounts');
  const txs = useCollection('transactions');
  const obligations = useCollection('obligations');
  const cats = useCollection('financeCategories');
  const [acc, setAcc] = useState<Account | 'new' | null>(null);
  const [rec, setRec] = useState<Account | null>(null);
  const b = balances(accounts, txs);
  const after = afterObligations(b, obligations, today);
  const month = monthOf(today);
  const sum = monthSummary(txs, month);
  const up = upcomingObligations(obligations, today, 14);
  const recent = txs.filter((t) => !t.deletedAt).sort((a, x) => x.date.localeCompare(a.date) || x.createdAt.localeCompare(a.createdAt)).slice(0, 6);
  const top = sum.byCategory.slice(0, 5);
  const rest = sum.byCategory.slice(5).reduce((s, x) => s + x.amount, 0);
  const parts = [...top.map((c) => ({ value: c.amount, color: categoryColor(cats.find((x) => x.id === c.categoryId)?.color), label: categoryName(cats, c.categoryId) })), ...(rest ? [{ value: rest, color: colors.faint, label: 'Altele' }] : [])];

  if (!b.byAccount.length) {
    return (
      <View>
        <EmptyState title="Începe cu un cont." body="Adaugă numerarul, contul curent sau cardul, cu soldul de azi. Totul e evidență manuală — aplicația nu se conectează la bancă și nu face plăți." action={<Button label="Adaugă un cont" onPress={() => setAcc('new')} />} />
        {acc ? <AccountForm account={acc === 'new' ? undefined : acc} onClose={() => setAcc(null)} /> : null}
      </View>
    );
  }

  return (
    <View>
      <T v="meta">Disponibil acum</T>
      <T v="title" style={{ fontSize: 40, lineHeight: 46 }}>{fmtMoney(b.available)}</T>
      <T v="label">După obligațiile până la final de lună: <T v="label" style={{ color: after.remaining < 0 ? colors.warning : colors.ink, fontFamily: fonts.sansMedium }}>{fmtMoney(after.remaining)}</T> <T v="label" style={{ fontSize: 12 }}>(estimare)</T></T>
      {b.vouchers || b.savings || b.creditDebt ? (
        <T v="label" style={{ marginTop: 4 }}>
          {[b.vouchers ? `Tichete ${fmtMoney(b.vouchers)}` : '', b.savings ? `Economii ${fmtMoney(b.savings)}` : '', b.creditDebt > 0 ? `Datorie card credit ${fmtMoney(b.creditDebt)}` : ''].filter(Boolean).join(' · ')}
        </T>
      ) : null}

      <View style={styles.stats}>
        <Stat value={fmtMoney(sum.income, 'RON', { decimals: false })} label={`Venituri ${monthName(Number(month.slice(5)))}`} />
        <Stat value={fmtMoney(sum.expense, 'RON', { decimals: false })} label="Cheltuieli" />
      </View>

      {parts.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.lg }}>
          <Donut parts={parts} size={140} center={<T v="label" style={{ textAlign: 'center', fontSize: 12 }}>pe categorii{'\n'}luna asta</T>} />
          <Legend items={parts.map((p) => ({ label: p.label, value: fmtMoney(p.value, 'RON', { decimals: false }), color: p.color }))} />
        </View>
      ) : <T v="label" style={{ marginTop: space.md }}>Nicio cheltuială luna aceasta.</T>}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Plăți apropiate · 14 zile</T>
      {up.length ? up.slice(0, 5).map((o) => <MoneyRow key={o.id} title={o.title} sub={`${longDate(o.dueDate)}${o.variable ? ' · estimare' : ''}`} amount={`${(o.direction ?? 'out') === 'in' ? '+' : ''}${fmtMoney(o.amountMinor)}`} tone={(o.direction ?? 'out') === 'in' ? 'in' : 'out'} onPress={() => onTab('obligations')} />)
        : <T v="label">Nimic în următoarele 14 zile.</T>}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Recente</T>
      {recent.length ? recent.map((t) => <TxRow key={t.id} t={t} onPress={() => onTx(t)} />) : <T v="label">Nicio tranzacție încă. Apasă + ca să adaugi.</T>}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Conturi</T>
      {b.byAccount.map(({ account, balance }) => (
        <View key={account.id} style={kitStyles.row}>
          <Pressable style={{ flex: 1 }} onPress={() => setAcc(account)} accessibilityRole="button">
            <T v="body">{account.name}</T>
            <T v="label" style={{ fontSize: 12 }}>{ACCOUNT_TYPE_LABEL[account.type]}</T>
          </Pressable>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>{fmtMoney(balance, account.currency)}</T>
          <Pressable onPress={() => setRec(account)} accessibilityRole="button" accessibilityLabel={`Reconciliază ${account.name}`} style={{ paddingHorizontal: space.sm, minHeight: 44, justifyContent: 'center' }}>
            <T v="label" style={{ fontSize: 12 }}>Verifică</T>
          </Pressable>
        </View>
      ))}
      <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label="Adaugă un cont" variant="ghost" onPress={() => setAcc('new')} /></View>
      <StatusNote>Soldurile sunt manuale: nu se actualizează singure. Cu „Verifică” le aduci la valoarea reală din bancă (diferența devine o ajustare, nu cheltuială).</StatusNote>

      {acc ? <AccountForm account={acc === 'new' ? undefined : acc} onClose={() => setAcc(null)} /> : null}
      {rec ? <ReconcileSheet a={rec} today={today} onClose={() => setRec(null)} /> : null}
    </View>
  );
}

function ReconcileSheet({ a, today, onClose }: { a: Account; today: string; onClose: () => void }) {
  const store = useStore();
  const run = useFinRun();
  const [v, setV] = useState('');
  return (
    <BottomSheet title={`Verifică: ${a.name}`} onClose={onClose} footer={<Button label="Aliniază soldul" disabled={!v.trim()} onPress={async () => {
      const neg = v.trim().startsWith('-');
      const m = parseAmount(v.replace('-', ''));
      if (m == null) return;
      if (await run(() => reconcile(store, a, neg ? -m : m, today).then((r) => r ?? Promise.reject(new Error('Soldul e deja corect.'))), 'Sold aliniat.')) onClose();
    }} />}>
      <T v="label">Scrie soldul real (din aplicația băncii sau din portofel). Diferența se înregistrează ca ajustare.</T>
      <Field label="Soldul real (lei)"><Input value={v} onChangeText={setV} keyboardType="numbers-and-punctuation" autoFocus accessibilityLabel="Soldul real" /></Field>
    </BottomSheet>
  );
}

function TxRow({ t, onPress }: { t: Transaction; onPress: () => void }) {
  const cats = useCollection('financeCategories');
  const accounts = useCollection('accounts');
  const acc = (id?: string | null) => accounts.find((a) => a.id === id)?.name ?? '?';
  const title = t.type === 'transfer' ? `${acc(t.accountId)} → ${acc(t.toAccountId)}` : t.type === 'adjustment' ? `Ajustare · ${acc(t.accountId)}` : t.merchant || categoryName(cats, t.categoryId);
  const sub = [longDate(t.date), t.type === 'transfer' ? 'transfer' : t.type === 'refund' ? 'rambursare' : t.type === 'adjustment' ? 'reconciliere' : categoryName(cats, t.categoryId), t.receiptId ? 'din bon' : '', t.obligationId ? 'plată obligație' : ''].filter(Boolean).join(' · ');
  const sign = t.type === 'income' || t.type === 'refund' ? '+' : t.type === 'expense' ? '−' : t.type === 'adjustment' ? (t.sign === -1 ? '−' : '+') : '';
  return <MoneyRow title={title} sub={sub} amount={`${sign}${fmtMoney(t.amountMinor, t.currency)}`} tone={t.type === 'income' || t.type === 'refund' ? 'in' : 'out'} onPress={onPress} />;
}

/* ---------- Tranzacții ---------- */

function MonthNav({ month, setMonth, max }: { month: string; setMonth: (m: string) => void; max?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.sm }}>
      <Pressable onPress={() => setMonth(addMonths(month, -1))} accessibilityRole="button" accessibilityLabel="Luna anterioară" style={kitStyles.iconBtn}><ChevronLeft size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
      <T v="heading" style={{ flex: 1, textAlign: 'center', fontSize: 22 }}>{monthLabel(month)}</T>
      <Pressable onPress={() => setMonth(addMonths(month, 1))} disabled={!!max && month >= max} accessibilityRole="button" accessibilityLabel="Luna următoare" style={[kitStyles.iconBtn, !!max && month >= max && { opacity: 0.25 }]}><ChevronRight size={22} color={colors.ink} strokeWidth={1.5} /></Pressable>
    </View>
  );
}

function Transactions({ today, onTx }: { today: string; onTx: (t: Transaction) => void }) {
  const txs = useCollection('transactions');
  const cats = useCollection('financeCategories');
  const [month, setMonth] = useState(monthOf(today));
  const [filter, setFilter] = useState<'all' | Transaction['type']>('all');
  const [q, setQ] = useState('');
  const list = txs.filter((t) => !t.deletedAt && monthOf(t.date) === month && (filter === 'all' || t.type === filter))
    .filter((t) => !q.trim() || `${t.merchant ?? ''} ${t.note ?? ''} ${categoryName(cats, t.categoryId)}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const sum = monthSummary(txs, month);
  return (
    <View>
      <MonthNav month={month} setMonth={setMonth} max={monthOf(today)} />
      <T v="label" style={{ textAlign: 'center', marginBottom: space.md }}>+{fmtMoney(sum.income)} · −{fmtMoney(sum.expense)} · net {fmtMoney(sum.net, 'RON', { sign: true })}</T>
      <Chips>
        {([['all', 'Toate'], ['expense', 'Cheltuieli'], ['income', 'Venituri'], ['transfer', 'Transferuri'], ['refund', 'Rambursări']] as const).map(([v, l]) => <Chip key={v} small label={l} selected={filter === v} onPress={() => setFilter(v)} />)}
      </Chips>
      <View style={{ height: space.sm }} />
      <Input value={q} onChangeText={setQ} placeholder="Caută comerciant, notă, categorie" accessibilityLabel="Caută tranzacții" />
      {list.length ? list.map((t) => <TxRow key={t.id} t={t} onPress={() => onTx(t)} />) : <EmptyState title="Nimic în luna aceasta." />}
    </View>
  );
}

/* ---------- Bugete ---------- */

function Budgets({ today }: { today: string }) {
  const store = useStore();
  const run = useFinRun();
  const budgets = useCollection('budgets');
  const txs = useCollection('transactions');
  const obligations = useCollection('obligations');
  const cats = useCollection('financeCategories').filter((c) => !c.deletedAt && !c.hidden && c.kind === 'expense').sort((a, b) => a.order - b.order);
  const [month, setMonth] = useState(monthOf(today));
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const status = budgetStatus(budgets, txs, obligations, month);
  const sum = monthSummary(txs, month);
  const totalLimit = status.reduce((s, x) => s + x.limit, 0);
  const totalSpent = status.reduce((s, x) => s + x.spent, 0);
  return (
    <View>
      <MonthNav month={month} setMonth={setMonth} />
      {status.length ? (
        <View style={{ marginBottom: space.lg }}>
          <T v="label">Bugetat {fmtMoney(totalLimit)} · cheltuit {fmtMoney(totalSpent)} în categoriile cu buget</T>
          <View style={{ marginTop: 6 }}><ProgressBar value={totalLimit ? totalSpent / totalLimit : null} color={totalSpent > totalLimit ? colors.warning : colors.primary} label="Total bugete" /></View>
        </View>
      ) : (
        <StatusNote>Nicio limită pentru {monthLabel(month)}. Atinge o categorie ca să pui una.{budgets.some((b) => !b.deletedAt && b.month === addMonths(month, -1)) ? '' : ''}</StatusNote>
      )}
      {budgets.some((b) => !b.deletedAt && b.month === addMonths(month, -1)) && !status.length ? (
        <View style={{ alignSelf: 'flex-start', marginBottom: space.md }}><Button label="Copiază bugetele lunii trecute" variant="ghost" onPress={() => run(() => copyBudgets(store, addMonths(month, -1), month), 'Bugete copiate.')} /></View>
      ) : null}
      {cats.map((c) => {
        const st = status.find((s) => s.categoryId === c.id);
        const spent = st?.spent ?? sum.byCategory.find((x) => x.categoryId === c.id)?.amount ?? 0;
        if (!st && !spent && editing !== c.id) {
          return (
            <Pressable key={c.id} onPress={() => { setEditing(c.id); setValue(''); }} style={[kitStyles.row, { minHeight: 48 }]} accessibilityRole="button" accessibilityLabel={`Pune buget pentru ${c.name}`}>
              <View style={[styles.dot, { backgroundColor: categoryColor(c.color) }]} />
              <T v="label" style={{ flex: 1 }}>{c.name}</T>
              <T v="label" style={{ fontSize: 12 }}>fără buget</T>
            </Pressable>
          );
        }
        const color = st?.level === 'over' ? colors.warning : st?.level === 'near' ? colors.warmGold : categoryColor(c.color);
        return (
          <View key={c.id} style={{ paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider }}>
            <Pressable onPress={() => { setEditing(editing === c.id ? null : c.id); setValue(st ? String(st.limit / 100) : ''); }} accessibilityRole="button" accessibilityHint="Schimbă limita">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.dot, { backgroundColor: categoryColor(c.color) }]} />
                <T v="body" style={{ flex: 1 }}>{c.name}</T>
                <T v="label" style={{ color: st?.level === 'over' ? colors.warning : colors.ink }}>{fmtMoney(spent, 'RON', { decimals: false })}{st ? ` / ${fmtMoney(st.limit, 'RON', { decimals: false })}` : ''}</T>
              </View>
              {st ? <View style={{ marginTop: 6 }}><ProgressBar value={st.fraction} color={color} height={5} label={`Buget ${c.name}`} /></View> : null}
              {st?.planned ? <T v="label" style={{ fontSize: 12, marginTop: 2 }}>+ {fmtMoney(st.planned)} obligații planificate până la final de lună</T> : null}
              {st?.level === 'over' ? <T v="label" style={{ fontSize: 12, color: colors.warning }}>Depășit cu {fmtMoney(st.spent - st.limit)}</T> : null}
            </Pressable>
            {editing === c.id ? (
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', marginTop: space.sm }}>
                <View style={{ flex: 1 }}><Input value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="Limita lunară (lei)" autoFocus accessibilityLabel={`Limita pentru ${c.name}`} /></View>
                <Button label="Salvează" onPress={async () => { const m = parseAmount(value); if (!m) return; if (await run(() => setBudget(store, c.id, month, m), 'Buget salvat.')) setEditing(null); }} />
                {st ? <Button label="Scoate" variant="ghost" onPress={async () => { if (await run(() => setBudget(store, c.id, month, null), 'Buget scos.')) setEditing(null); }} /> : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/* ---------- Obligații ---------- */

function Obligations({ today }: { today: string }) {
  const store = useStore();
  const run = useFinRun();
  const obligations = useCollection('obligations').filter((o) => !o.deletedAt);
  const accounts = useCollection('accounts').filter((a) => !a.deletedAt && !a.archived);
  const [form, setForm] = useState<{ o?: Obligation; dir: 'out' | 'in' } | null>(null);
  const [settle, setSettle] = useState<Obligation | null>(null);
  const pending = obligations.filter((o) => o.status === 'pending').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const out = pending.filter((o) => (o.direction ?? 'out') === 'out');
  const inc = pending.filter((o) => o.direction === 'in');
  const paid = obligations.filter((o) => o.status === 'paid').sort((a, b) => b.dueDate.localeCompare(a.dueDate)).slice(0, 8);
  const Row = ({ o }: { o: Obligation }) => {
    const late = o.dueDate < today;
    return (
      <View style={kitStyles.row}>
        <Pressable style={{ flex: 1 }} onPress={() => setForm({ o, dir: o.direction ?? 'out' })} accessibilityRole="button">
          <T v="body">{o.title}</T>
          <T v="label" style={{ fontSize: 12, color: late ? colors.warning : colors.muted }}>{late ? 'restantă · ' : ''}{longDate(o.dueDate)}{o.recurrenceRule ? ` · ${{ monthly: 'lunar', quarterly: 'trimestrial', yearly: 'anual' }[o.recurrenceRule as 'monthly']}` : ''}{o.variable ? ' · estimare' : ''}</T>
        </Pressable>
        <T v="body" style={{ fontFamily: fonts.sansMedium }}>{fmtMoney(o.amountMinor)}</T>
        <Pressable onPress={() => setSettle(o)} accessibilityRole="button" accessibilityLabel={(o.direction ?? 'out') === 'in' ? `Marchează încasat: ${o.title}` : `Marchează plătit: ${o.title}`} style={styles.payBtn}>
          <T v="label" style={{ color: colors.ink, fontFamily: fonts.sansSemi, fontSize: 13 }}>{(o.direction ?? 'out') === 'in' ? 'Încasat' : 'Plătit'}</T>
        </Pressable>
      </View>
    );
  };
  return (
    <View>
      <T v="label" style={{ marginBottom: space.md }}>Facturi, abonamente, rate — și veniturile așteptate. „Plătit” înregistrează o singură tranzacție și oprește reminderul; nu face plata.</T>
      <T v="meta" style={{ marginBottom: space.xs }}>De plătit · {out.length}</T>
      {out.length ? out.map((o) => <Row key={o.id} o={o} />) : <T v="label">Nimic.</T>}
      <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label="Adaugă obligație" variant="ghost" onPress={() => setForm({ dir: 'out' })} /></View>
      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Venituri așteptate · {inc.length}</T>
      {inc.length ? inc.map((o) => <Row key={o.id} o={o} />) : <T v="label">Adaugă salariul ca să vezi o previziune realistă.</T>}
      <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label="Adaugă venit așteptat" variant="ghost" onPress={() => setForm({ dir: 'in' })} /></View>
      {paid.length ? (
        <>
          <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Plătite recent</T>
          {paid.map((o) => <MoneyRow key={o.id} title={o.title} sub={longDate(o.dueDate)} amount={fmtMoney(o.amountMinor)} />)}
        </>
      ) : null}
      {form ? <ObligationForm obligation={form.o} direction={form.dir} onClose={() => setForm(null)} /> : null}
      {settle ? <SettleSheet o={settle} accounts={accounts} today={today} onClose={() => setSettle(null)} onCancel={async (all) => { if (await run(() => cancelObligation(store, settle, all), 'Anulată.')) setSettle(null); }} /> : null}
    </View>
  );
}

function SettleSheet({ o, accounts, today, onClose, onCancel }: { o: Obligation; accounts: Account[]; today: string; onClose: () => void; onCancel: (all: boolean) => void }) {
  const store = useStore();
  const run = useFinRun();
  const [accountId, setAccountId] = useState(o.accountId ?? accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id);
  const [amount, setAmount] = useState(String(o.amountMinor / 100).replace('.', ','));
  const [date, setDate] = useState(today);
  const incoming = o.direction === 'in';
  return (
    <BottomSheet title={o.title} onClose={onClose} footer={<Button label={incoming ? 'Confirm încasarea' : 'Confirm plata'} disabled={!accountId} onPress={async () => {
      const m = parseAmount(amount);
      if (!m || !accountId) return;
      if (await run(() => settleObligation(store, o, { accountId, amountMinor: m, date }), incoming ? 'Încasare înregistrată.' : 'Plată înregistrată. Reminderul s-a oprit.')) onClose();
    }} />}>
      {!accounts.length ? <StatusNote>Adaugă întâi un cont în Overview.</StatusNote> : null}
      <Field label={incoming ? 'În contul' : 'Din contul'}>
        <Chips>{accounts.map((a) => <Chip key={a.id} small label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />)}</Chips>
      </Field>
      <Field label="Suma efectivă" hint={o.variable ? 'Suma era estimată — pune valoarea reală.' : undefined}>
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Suma efectivă" />
      </Field>
      <Field label="Data"><DateField value={date} onChange={(v) => setDate(v ?? today)} label="Data plății" defaultDate={today} emptyLabel="Azi" /></Field>
      <View style={kitStyles.actions}>
        <Button label="Anulează doar aceasta" variant="ghost" onPress={() => onCancel(false)} />
        {o.recurrenceRule ? <Button label="Oprește toată seria" variant="danger" onPress={() => onCancel(true)} /> : null}
      </View>
    </BottomSheet>
  );
}

/* ---------- Economii ---------- */

function Savings({ today }: { today: string }) {
  const goals = useCollection('savingGoals').filter((g) => !g.deletedAt);
  const [form, setForm] = useState(false);
  const [contrib, setContrib] = useState<SavingGoal | null>(null);
  return (
    <View>
      <T v="label" style={{ marginBottom: space.md }}>Economiile sunt contribuțiile pe care le faci explicit — nu tot ce rămâne necheltuit.</T>
      {goals.length ? goals.map((g) => {
        const saved = savedAmount(g);
        return (
          <Pressable key={g.id} onPress={() => setContrib(g)} style={{ paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider }} accessibilityRole="button" accessibilityHint="Adaugă o contribuție">
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <T v="itemTitle" style={{ flex: 1, fontSize: 19 }}>{g.title}</T>
              <T v="label">{fmtMoney(saved, 'RON', { decimals: false })} / {fmtMoney(g.targetMinor, 'RON', { decimals: false })}</T>
            </View>
            <View style={{ marginTop: 6 }}><ProgressBar value={saved / g.targetMinor} label={`Economii ${g.title}`} /></View>
            <T v="label" style={{ fontSize: 12, marginTop: 4 }}>{g.status === 'done' ? 'Ținta atinsă.' : g.deadline ? `Până pe ${longDate(g.deadline)}` : 'Fără termen'}{g.contributions?.length ? ` · ${g.contributions.length} contribuții` : ''}</T>
          </Pressable>
        );
      }) : <EmptyState title="Niciun obiectiv de economii." body="Ex. fond de urgență, vacanță, un curs." />}
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Obiectiv de economii nou" variant="ghost" onPress={() => setForm(true)} /></View>
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>Îl poți lega de un obiectiv din My goals (măsura „economii”) completând suma acolo.</T>
      {form ? <SavingForm onClose={() => setForm(false)} /> : null}
      {contrib ? <ContributeSheet g={contrib} today={today} onClose={() => setContrib(null)} /> : null}
    </View>
  );
}

function ContributeSheet({ g, today, onClose }: { g: SavingGoal; today: string; onClose: () => void }) {
  const store = useStore();
  const run = useFinRun();
  const accounts = useCollection('accounts').filter((a) => !a.deletedAt && !a.archived && a.id !== g.accountId && a.type !== 'savings');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState<string | undefined>(accounts.find((a) => a.type === 'bank')?.id);
  const [withdraw, setWithdraw] = useState(false);
  return (
    <BottomSheet title={g.title} onClose={onClose} footer={<Button label={withdraw ? 'Retrage' : 'Adaugă contribuția'} disabled={!amount.trim()} onPress={async () => {
      const m = parseAmount(amount);
      if (!m) return;
      if (await run(() => contribute(store, g, withdraw ? -m : m, today, g.accountId ? from : undefined), withdraw ? 'Retragere înregistrată.' : 'Contribuție adăugată.')) onClose();
    }} />}>
      <T v="label">Economisit: {fmtMoney(savedAmount(g))} din {fmtMoney(g.targetMinor)}.</T>
      <View style={{ marginTop: space.md }}><Chips><Chip small label="Contribuție" selected={!withdraw} onPress={() => setWithdraw(false)} /><Chip small label="Retragere" selected={withdraw} onPress={() => setWithdraw(true)} /></Chips></View>
      <Field label="Suma (lei)"><Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" autoFocus accessibilityLabel="Suma" /></Field>
      {g.accountId ? (
        <Field label={withdraw ? 'Înapoi în contul' : 'Din contul'} hint="Se înregistrează ca transfer în contul de economii — nu e cheltuială.">
          <Chips>{accounts.map((a) => <Chip key={a.id} small label={a.name} selected={from === a.id} onPress={() => setFrom(a.id)} />)}</Chips>
        </Field>
      ) : null}
      {(g.contributions ?? []).length ? (
        <Field label="Istoric">
          {[...(g.contributions ?? [])].reverse().slice(0, 8).map((c) => <MoneyRow key={c.id} title={longDate(c.date)} sub={c.note} amount={fmtMoney(c.amountMinor, 'RON', { sign: true })} tone={c.amountMinor > 0 ? 'in' : 'out'} />)}
        </Field>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Rapoarte ---------- */

function Reports({ today }: { today: string }) {
  const accounts = useCollection('accounts');
  const txs = useCollection('transactions');
  const obligations = useCollection('obligations');
  const cats = useCollection('financeCategories');
  const months = lastMonths(txs, today, 6);
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  const fc = forecast(balances(accounts, txs), txs, obligations, today, 3);
  const cur = monthSummary(txs, monthOf(today));
  const prev = monthSummary(txs, addMonths(monthOf(today), -1));
  return (
    <View>
      <T v="meta" style={{ marginBottom: space.sm }}>Venituri și cheltuieli · 6 luni</T>
      <View style={styles.chart} accessible accessibilityLabel={months.map((m) => `${monthLabel(m.month)}: venituri ${fmtMoney(m.income)}, cheltuieli ${fmtMoney(m.expense)}`).join('; ')}>
        {months.map((m) => (
          <View key={m.month} style={styles.col}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 110 }}>
              <View style={[styles.bar, { height: Math.max(2, (m.income / max) * 110), backgroundColor: colors.primary }]} />
              <View style={[styles.bar, { height: Math.max(2, (m.expense / max) * 110), backgroundColor: colors.clay }]} />
            </View>
            <T v="label" style={{ fontSize: 10 }}>{monthName(Number(m.month.slice(5))).slice(0, 3)}</T>
          </View>
        ))}
      </View>
      <Legend items={[{ label: 'Venituri', value: '', color: colors.primary }, { label: 'Cheltuieli', value: '', color: colors.clay }]} />

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Luna asta față de luna trecută</T>
      {cur.byCategory.slice(0, 6).map((c) => {
        const p = prev.byCategory.find((x) => x.categoryId === c.categoryId)?.amount ?? 0;
        const diff = c.amount - p;
        return <MoneyRow key={c.categoryId ?? 'none'} title={categoryName(cats, c.categoryId)} sub={p ? `${diff >= 0 ? '+' : '−'}${fmtMoney(Math.abs(diff), 'RON', { decimals: false })} față de luna trecută` : 'nou luna aceasta'} amount={fmtMoney(c.amount, 'RON', { decimals: false })} />;
      })}
      {!cur.byCategory.length ? <T v="label">Nicio cheltuială luna aceasta.</T> : null}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Previziune · estimare</T>
      <View style={styles.estimate}>
        {fc.months.map((m) => (
          <View key={m.month} style={{ paddingVertical: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <T v="body" style={{ flex: 1 }}>{monthLabel(m.month)}</T>
              <T v="body" style={{ fontFamily: fonts.sansMedium, color: m.endBalance < 0 ? colors.warning : colors.ink }}>≈ {fmtMoney(m.endBalance, 'RON', { decimals: false })}</T>
            </View>
            <T v="label" style={{ fontSize: 12 }}>+{fmtMoney(m.expectedIncome, 'RON', { decimals: false })} venituri · −{fmtMoney(m.obligations, 'RON', { decimals: false })} obligații · −{fmtMoney(m.variableSpend, 'RON', { decimals: false })} cheltuieli variabile</T>
          </View>
        ))}
        {fc.assumptions.map((a) => <T key={a} v="label" style={{ fontSize: 12, marginTop: 4 }}>• {a}</T>)}
      </View>
      <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}>
        <Button label="Discută bugetul cu Milo" variant="ghost" onPress={() => router.push({ pathname: '/milo', params: { draft: 'Uită-te la finanțele mele din luna asta și spune-mi pe scurt ce observi și unde aș putea ajusta.' } })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.lg, marginTop: space.lg, paddingTop: space.md, borderTopWidth: hairline, borderTopColor: colors.divider },
  dot: { width: 9, height: 9, borderRadius: 5 },
  payBtn: { minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider, justifyContent: 'center', marginLeft: space.sm },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginBottom: space.sm },
  col: { flex: 1, alignItems: 'center', gap: 4 },
  bar: { width: 10, borderRadius: 3 },
  estimate: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.divider, borderRadius: radius.md, padding: space.md },
  fab: {
    position: 'absolute', right: 20, bottom: 28, width: 60, height: 60, borderRadius: 30, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#393D35', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
});
