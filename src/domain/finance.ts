/**
 * Finance (spec cap. 7): evidență manuală, nu aplicație bancară; fără plăți efectuate de aplicație.
 * Reguli de calcul:
 *  - transferurile proprii (inclusiv retragerea de numerar și plata cardului de credit) NU sunt venit/cheltuială;
 *  - cumpărătura cu cardul de credit e cheltuială o singură dată, la cumpărare;
 *  - rambursarea e legată de tranzacția inițială și scade cheltuiala categoriei;
 *  - ajustarea (reconcilierea soldului) nu e venit/cheltuială;
 *  - tichetele au sold separat și nu intră în „disponibil”;
 *  - rezervările/obligațiile viitoare nu sunt cheltuieli efective; previziunile sunt marcate ca estimări;
 *  - economiile = contribuții explicite, nu tot ce a rămas necheltuit.
 */
import { newId } from '@/data/ids';
import type { Actor, Op, Store } from '@/data/store';
import { addDays, daysInMonth, pad } from './time';
import type { Account, Budget, FinanceCategory, ID, LocalDate, Obligation, SavingGoal, Transaction } from './types';

export const CURRENCY = 'RON';

/* ---------- Bani ---------- */

export function parseAmount(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(/lei|ron/i, '');
  if (!t) return null;
  // „1.234,50” sau „1234.50” sau „1234,5”
  const norm = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Number(norm);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export function fmtMoney(minor: number, currency = CURRENCY, opts: { sign?: boolean; decimals?: boolean } = {}) {
  const v = minor / 100;
  const s = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: opts.decimals === false || Number.isInteger(v) ? 0 : 2, maximumFractionDigits: opts.decimals === false ? 0 : 2 }).format(Math.abs(v));
  const unit = currency === 'RON' ? 'lei' : currency;
  return `${opts.sign ? (minor < 0 ? '−' : '+') : minor < 0 ? '−' : ''}${s} ${unit}`;
}

export function monthOf(date: LocalDate) {
  return date.slice(0, 7);
}

export function monthRange(month: string): [LocalDate, LocalDate] {
  const [y, m] = month.split('-').map(Number);
  return [`${month}-01`, `${month}-${pad(daysInMonth(y, m))}`];
}

export function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  const t = (y * 12 + (m - 1)) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

/** Aceeași zi în luna următoare (31 ian → 28/29 feb). */
export function nextDue(date: LocalDate, rule: string | null | undefined): LocalDate | null {
  if (!rule) return null;
  const [y, m, d] = date.split('-').map(Number);
  const months = rule === 'yearly' ? 12 : rule === 'quarterly' ? 3 : 1;
  const t = y * 12 + (m - 1) + months;
  const ny = Math.floor(t / 12), nm = (t % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, daysInMonth(ny, nm)))}`;
}

/* ---------- Categorii ---------- */

export const DEFAULT_FINANCE_CATEGORIES: { name: string; kind: 'expense' | 'income'; color: string }[] = [
  { name: 'Alimente', kind: 'expense', color: 'sage' },
  { name: 'Restaurante & cafea', kind: 'expense', color: 'clay' },
  { name: 'Locuință & utilități', kind: 'expense', color: 'softBlue' },
  { name: 'Transport', kind: 'expense', color: 'warmGold' },
  { name: 'Sănătate', kind: 'expense', color: 'sea' },
  { name: 'Îngrijire personală', kind: 'expense', color: 'dustyRose' },
  { name: 'Haine', kind: 'expense', color: 'lavender' },
  { name: 'Abonamente', kind: 'expense', color: 'moss' },
  { name: 'Educație', kind: 'expense', color: 'primary' },
  { name: 'Cadouri', kind: 'expense', color: 'dustyRose' },
  { name: 'Timp liber', kind: 'expense', color: 'lavender' },
  { name: 'Călătorii', kind: 'expense', color: 'sea' },
  { name: 'Casă', kind: 'expense', color: 'clay' },
  { name: 'Altele', kind: 'expense', color: 'faint' },
  { name: 'Salariu', kind: 'income', color: 'primary' },
  { name: 'Bonusuri', kind: 'income', color: 'moss' },
  { name: 'Alte venituri', kind: 'income', color: 'sage' },
];

export async function ensureFinanceDefaults(store: Store) {
  if (store.all('financeCategories').length) return;
  const ops: Op[] = DEFAULT_FINANCE_CATEGORIES.map((c, i) => ({ type: 'put', collection: 'financeCategories', record: { ...store.base('system'), ...c, order: i } as FinanceCategory }) as Op);
  await store.commit({ actor: 'system', kind: 'finance.defaults', description: 'Categorii financiare implicite', ops, idempotencyKey: 'finance.categories.v1' });
}

/* ---------- Solduri ---------- */

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

/** Efectul unei tranzacții asupra soldului unui cont (în subunități). */
export function effectOn(t: Transaction, accountId: ID): number {
  if (t.type === 'transfer') return (t.toAccountId === accountId ? t.amountMinor : 0) - (t.accountId === accountId ? t.amountMinor : 0);
  if (t.accountId !== accountId) return 0;
  if (t.type === 'income' || t.type === 'refund') return t.amountMinor;
  if (t.type === 'expense') return -t.amountMinor;
  return (t.sign ?? 1) * t.amountMinor;
}

export function balance(a: Account, txs: Transaction[], until?: LocalDate) {
  return live(txs).reduce((s, t) => (until && t.date > until) || (a.openingDate && t.date < a.openingDate) ? s : s + effectOn(t, a.id), a.openingBalanceMinor);
}

export interface Balances {
  /** bani disponibili: numerar, conturi curente, carduri de debit */
  available: number;
  vouchers: number;
  savings: number;
  /** datoria pe cardurile de credit (pozitivă = datorezi) */
  creditDebt: number;
  byAccount: { account: Account; balance: number }[];
}

export function balances(accounts: Account[], txs: Transaction[]): Balances {
  const by = live(accounts).filter((a) => !a.archived).map((account) => ({ account, balance: balance(account, txs) }));
  const sum = (types: Account['type'][]) => by.filter((x) => types.includes(x.account.type)).reduce((s, x) => s + x.balance, 0);
  return { available: sum(['cash', 'bank', 'card']), vouchers: sum(['meal_voucher']), savings: sum(['savings']), creditDebt: 0 - sum(['credit_card']) || 0, byAccount: by };
}

/* ---------- Luna ---------- */

export interface MonthSummary {
  income: number;
  expense: number;
  net: number;
  byCategory: { categoryId: ID | null; amount: number }[];
  count: number;
}

/** Venituri și cheltuieli efective; transferurile și ajustările sunt excluse; rambursările scad cheltuiala. */
export function monthSummary(txs: Transaction[], month: string): MonthSummary {
  const [from, to] = monthRange(month);
  const inMonth = live(txs).filter((t) => t.date >= from && t.date <= to);
  const cats = new Map<ID | null, number>();
  let income = 0, expense = 0;
  const all = live(txs);
  for (const t of inMonth) {
    if (t.type === 'income') income += t.amountMinor;
    else if (t.type === 'expense') {
      expense += t.amountMinor;
      cats.set(t.categoryId ?? null, (cats.get(t.categoryId ?? null) ?? 0) + t.amountMinor);
    } else if (t.type === 'refund') {
      const orig = t.refundOfId ? all.find((x) => x.id === t.refundOfId) : undefined;
      const cat = orig?.categoryId ?? t.categoryId ?? null;
      expense -= t.amountMinor;
      cats.set(cat, (cats.get(cat) ?? 0) - t.amountMinor);
    }
  }
  return {
    income, expense, net: income - expense, count: inMonth.length,
    byCategory: [...cats].map(([categoryId, amount]) => ({ categoryId, amount })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount),
  };
}

export interface BudgetStatus {
  categoryId: ID;
  limit: number;
  spent: number;
  /** cheltuieli planificate (obligații neplătite) din aceeași categorie, până la final de lună */
  planned: number;
  fraction: number;
  level: 'ok' | 'near' | 'over';
}

export function budgetStatus(budgets: { categoryId: ID; month: string; limitMinor: number; deletedAt?: string | null }[], txs: Transaction[], obligations: Obligation[], month: string): BudgetStatus[] {
  const sum = monthSummary(txs, month);
  const [, end] = monthRange(month);
  return live(budgets).filter((b) => b.month === month).map((b) => {
    const spent = sum.byCategory.find((c) => c.categoryId === b.categoryId)?.amount ?? 0;
    const planned = live(obligations).filter((o) => o.status === 'pending' && (o.direction ?? 'out') === 'out' && o.categoryId === b.categoryId && o.dueDate <= end && monthOf(o.dueDate) >= month).reduce((s, o) => s + o.amountMinor, 0);
    const fraction = b.limitMinor > 0 ? spent / b.limitMinor : 0;
    return { categoryId: b.categoryId, limit: b.limitMinor, spent, planned, fraction, level: fraction >= 1 ? 'over' : fraction >= 0.8 ? 'near' : 'ok' };
  });
}

/** Ce rămâne după rezervarea obligațiilor până la sfârșitul lunii (estimare, nu sold real). */
export function afterObligations(b: Balances, obligations: Obligation[], today: LocalDate) {
  const [, end] = monthRange(monthOf(today));
  const due = live(obligations).filter((o) => o.status === 'pending' && (o.direction ?? 'out') === 'out' && o.dueDate <= end);
  const reserved = due.reduce((s, o) => s + o.amountMinor, 0);
  return { reserved, remaining: b.available - reserved, items: due.sort((x, y) => x.dueDate.localeCompare(y.dueDate)) };
}

export function upcomingObligations(obligations: Obligation[], today: LocalDate, days = 30) {
  const to = addDays(today, days);
  return live(obligations).filter((o) => o.status === 'pending' && o.dueDate <= to).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/* ---------- Previziune (estimare) ---------- */

export interface ForecastMonth {
  month: string;
  expectedIncome: number;
  obligations: number;
  variableSpend: number;
  endBalance: number;
}

/**
 * Estimare pentru următoarele luni: disponibil + venituri așteptate − obligații − cheltuiala variabilă medie
 * (media ultimelor 3 luni încheiate, fără plățile de obligații). Totul e marcat ca estimare în UI.
 */
export function forecast(b: Balances, txs: Transaction[], obligations: Obligation[], today: LocalDate, months = 3): { months: ForecastMonth[]; assumptions: string[] } {
  const cur = monthOf(today);
  const past = [1, 2, 3].map((i) => addMonths(cur, -i));
  const variable = past.map((m) => {
    const [from, to] = monthRange(m);
    return live(txs).filter((t) => t.type === 'expense' && !t.obligationId && t.date >= from && t.date <= to).reduce((s, t) => s + t.amountMinor, 0);
  });
  const withData = variable.filter((v) => v > 0);
  const avgVar = withData.length ? Math.round(withData.reduce((s, v) => s + v, 0) / withData.length) : 0;

  // Proiectăm obligațiile recurente în lunile următoare.
  const projected: { date: LocalDate; amount: number; dir: 'in' | 'out' }[] = [];
  const horizon = monthRange(addMonths(cur, months - 1))[1];
  for (const o of live(obligations)) {
    if (o.status !== 'pending') continue;
    let d: LocalDate | null = o.dueDate;
    let guard = 0;
    while (d && d <= horizon && guard++ < 40) {
      if (d >= today) projected.push({ date: d, amount: o.amountMinor, dir: o.direction ?? 'out' });
      d = nextDue(d, o.recurrenceRule);
    }
  }
  let running = b.available;
  const out: ForecastMonth[] = [];
  for (let i = 0; i < months; i++) {
    const m = addMonths(cur, i);
    const inM = projected.filter((p) => monthOf(p.date) === m);
    const inc = inM.filter((p) => p.dir === 'in').reduce((s, p) => s + p.amount, 0);
    const obl = inM.filter((p) => p.dir === 'out').reduce((s, p) => s + p.amount, 0);
    let v = avgVar;
    if (i === 0) {
      const [from] = monthRange(m);
      const spentSoFar = live(txs).filter((t) => t.type === 'expense' && !t.obligationId && t.date >= from && t.date <= today).reduce((s, t) => s + t.amountMinor, 0);
      v = Math.max(0, avgVar - spentSoFar);
    }
    running += inc - obl - v;
    out.push({ month: m, expectedIncome: inc, obligations: obl, variableSpend: v, endBalance: running });
  }
  const assumptions = [
    'Pornește de la disponibilul actual (numerar, conturi curente, carduri de debit).',
    'Include veniturile așteptate și obligațiile din listă, cu recurențele lor.',
    withData.length ? `Cheltuiala variabilă = media ultimelor ${withData.length} luni încheiate cu date (${fmtMoney(avgVar)}/lună), fără plățile de facturi.` : 'Nu există încă luni încheiate cu cheltuieli, deci cheltuiala variabilă e 0 — estimarea e optimistă.',
  ];
  return { months: out, assumptions };
}

/* ---------- Operații ---------- */

export interface AccountDraft {
  name: string;
  type: Account['type'];
  openingBalanceMinor: number;
  openingDate?: LocalDate;
  currency?: string;
}

export async function createAccount(store: Store, d: AccountDraft, actor: Actor = 'user') {
  if (!d.name.trim()) throw new Error('Scrie un nume pentru cont.');
  if (!Number.isFinite(d.openingBalanceMinor)) throw new Error('Soldul nu e valid.');
  const a: Account = { ...store.base('manual'), name: d.name.trim(), type: d.type, currency: d.currency ?? CURRENCY, openingBalanceMinor: d.openingBalanceMinor, openingDate: d.openingDate, scope: 'personal', archived: false, order: live(store.all('accounts')).length };
  await store.commit({ actor, kind: 'account.create', description: `Cont nou: ${a.name}`, ops: [{ type: 'put', collection: 'accounts', record: a }] });
  return a;
}

export async function updateAccount(store: Store, a: Account, changes: Partial<Account>) {
  if (changes.name !== undefined && !changes.name.trim()) throw new Error('Numele nu poate fi gol.');
  return store.commit({ actor: 'user', kind: 'account.update', description: `Cont modificat: ${changes.name ?? a.name}`, ops: [{ type: 'patch', collection: 'accounts', id: a.id, changes, expectedVersion: a.version }] });
}

/** Reconciliere: soldul real diferă de cel calculat → o ajustare (nu e venit/cheltuială). */
export async function reconcile(store: Store, a: Account, actualMinor: number, date: LocalDate) {
  const diff = actualMinor - balance(a, store.all('transactions'));
  if (diff === 0) return null;
  const t: Transaction = { ...store.base('manual'), type: 'adjustment', accountId: a.id, amountMinor: Math.abs(diff), sign: diff > 0 ? 1 : -1, currency: a.currency, date, note: 'Reconciliere sold' };
  return store.commit({ actor: 'user', kind: 'account.reconcile', description: `Sold reconciliat: ${a.name} (${fmtMoney(diff, a.currency, { sign: true })})`, ops: [{ type: 'put', collection: 'transactions', record: t }] });
}

export interface TxDraft {
  type: Transaction['type'];
  amountMinor: number;
  accountId: ID;
  toAccountId?: ID | null;
  date: LocalDate;
  categoryId?: ID;
  merchant?: string;
  note?: string;
  refundOfId?: ID | null;
  obligationId?: ID | null;
  receiptId?: ID | null;
  savingGoalId?: ID | null;
}

export function validateTx(store: Store, d: TxDraft): string | null {
  if (!Number.isFinite(d.amountMinor) || d.amountMinor <= 0) return 'Suma trebuie să fie mai mare ca 0.';
  if (d.amountMinor > 1e11) return 'Suma e prea mare.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return 'Data nu e validă.';
  const acc = store.get('accounts', d.accountId);
  if (!acc || acc.deletedAt) return 'Alege un cont.';
  if (d.type === 'transfer') {
    if (!d.toAccountId) return 'Alege contul în care ajung banii.';
    if (d.toAccountId === d.accountId) return 'Transferul trebuie să fie între două conturi diferite.';
    const to = store.get('accounts', d.toAccountId);
    if (!to || to.deletedAt) return 'Contul destinație nu există.';
  }
  if (d.type === 'refund' && d.refundOfId) {
    const o = store.get('transactions', d.refundOfId);
    if (!o || o.type !== 'expense') return 'Rambursarea trebuie legată de o cheltuială.';
    const already = live(store.all('transactions')).filter((t) => t.type === 'refund' && t.refundOfId === o.id).reduce((s, t) => s + t.amountMinor, 0);
    if (already + d.amountMinor > o.amountMinor) return 'Rambursarea depășește cheltuiala inițială.';
  }
  if (d.obligationId && live(store.all('transactions')).some((t) => t.obligationId === d.obligationId && t.type !== 'refund')) return 'Factura are deja o plată înregistrată.';
  return null;
}

function txRecord(store: Store, d: TxDraft, actor: Actor): Transaction {
  const acc = store.get('accounts', d.accountId)!;
  return {
    ...store.base(actor === 'milo' ? 'milo' : d.receiptId ? 'receipt' : 'manual'),
    type: d.type, accountId: d.accountId, toAccountId: d.type === 'transfer' ? d.toAccountId : null, amountMinor: Math.round(d.amountMinor),
    currency: acc.currency, date: d.date, categoryId: d.type === 'transfer' ? undefined : d.categoryId, merchant: d.merchant?.trim() || undefined,
    note: d.note?.trim() || undefined, refundOfId: d.refundOfId ?? null, obligationId: d.obligationId ?? null, receiptId: d.receiptId ?? null, savingGoalId: d.savingGoalId ?? null,
  };
}

const TYPE_LABEL: Record<Transaction['type'], string> = { income: 'Venit', expense: 'Cheltuială', transfer: 'Transfer', refund: 'Rambursare', adjustment: 'Ajustare' };
export const txTypeLabel = (t: Transaction['type']) => TYPE_LABEL[t];

export async function addTransaction(store: Store, d: TxDraft, actor: Actor = 'user') {
  const err = validateTx(store, d);
  if (err) throw new Error(err);
  const t = txRecord(store, d, actor);
  const entry = await store.commit({ actor, kind: 'tx.create', description: `${TYPE_LABEL[t.type]}: ${fmtMoney(t.amountMinor, t.currency)}${t.merchant ? ` · ${t.merchant}` : ''}`, ops: [{ type: 'put', collection: 'transactions', record: t }] });
  return Object.assign(t, { actionId: entry.id });
}

export async function updateTransaction(store: Store, t: Transaction, d: TxDraft) {
  const err = validateTx(store, { ...d, obligationId: null });
  if (err) throw new Error(err);
  const r = txRecord(store, d, 'user');
  const { id: _i, createdAt: _c, updatedAt: _u, version: _v, source: _s, ...changes } = r;
  return store.commit({ actor: 'user', kind: 'tx.update', description: `Tranzacție modificată: ${fmtMoney(r.amountMinor)}`, ops: [{ type: 'patch', collection: 'transactions', id: t.id, changes: { ...changes, obligationId: t.obligationId, receiptId: t.receiptId, savingGoalId: t.savingGoalId }, expectedVersion: t.version }] });
}

/** Șterge o tranzacție; dacă plătea o obligație, obligația redevine neplătită (și reminderul revine). */
export async function deleteTransaction(store: Store, t: Transaction) {
  const ops: Op[] = [{ type: 'delete', collection: 'transactions', id: t.id, expectedVersion: t.version }];
  if (t.obligationId) {
    const o = store.get('obligations', t.obligationId);
    if (o && o.paidTransactionId === t.id) ops.push({ type: 'patch', collection: 'obligations', id: o.id, changes: { status: 'pending', paidTransactionId: null } });
  }
  if (t.savingGoalId) {
    const g = store.get('savingGoals', t.savingGoalId);
    if (g) ops.push({ type: 'patch', collection: 'savingGoals', id: g.id, changes: { contributions: (g.contributions ?? []).filter((c) => c.transactionId !== t.id) } });
  }
  return store.commit({ actor: 'user', kind: 'tx.delete', description: `Tranzacție ștearsă: ${fmtMoney(t.amountMinor, t.currency)}`, ops });
}

/* Bugete */

export async function setBudget(store: Store, categoryId: ID, month: string, limitMinor: number | null, actor: Actor = 'user') {
  const existing = live(store.all('budgets')).find((b) => b.categoryId === categoryId && b.month === month);
  if (limitMinor === null) {
    if (!existing) return null;
    return store.commit({ actor, kind: 'budget.delete', description: 'Buget șters', ops: [{ type: 'delete', collection: 'budgets', id: existing.id }] });
  }
  if (!Number.isFinite(limitMinor) || limitMinor <= 0) throw new Error('Limita trebuie să fie pozitivă.');
  const cat = store.get('financeCategories', categoryId);
  if (!cat) throw new Error('Categoria nu există.');
  const op: Op = existing
    ? { type: 'patch', collection: 'budgets', id: existing.id, changes: { limitMinor } }
    : { type: 'put', collection: 'budgets', record: { ...store.base(actor === 'milo' ? 'milo' : 'manual'), categoryId, month, limitMinor, currency: CURRENCY } as Budget };
  return store.commit({ actor, kind: 'budget.set', description: `Buget ${cat.name} (${month}): ${fmtMoney(limitMinor)}`, ops: [op] });
}

/** Copiază bugetele lunii anterioare în luna dată (doar categoriile fără buget). */
export async function copyBudgets(store: Store, fromMonth: string, toMonth: string) {
  const existing = new Set(live(store.all('budgets')).filter((b) => b.month === toMonth).map((b) => b.categoryId));
  const ops: Op[] = live(store.all('budgets')).filter((b) => b.month === fromMonth && !existing.has(b.categoryId))
    .map((b) => ({ type: 'put', collection: 'budgets', record: { ...store.base('manual'), categoryId: b.categoryId, month: toMonth, limitMinor: b.limitMinor, currency: b.currency } }) as Op);
  if (!ops.length) throw new Error('Nu există bugete noi de copiat.');
  return store.commit({ actor: 'user', kind: 'budget.copy', description: `Bugete copiate în ${toMonth}`, ops });
}

/* Obligații */

export interface ObligationDraft {
  title: string;
  amountMinor: number;
  dueDate: LocalDate;
  recurrenceRule?: 'monthly' | 'quarterly' | 'yearly' | null;
  accountId?: ID;
  categoryId?: ID;
  direction?: 'out' | 'in';
  kind?: Obligation['kind'];
  variable?: boolean;
}

export async function createObligation(store: Store, d: ObligationDraft, actor: Actor = 'user') {
  if (!d.title.trim()) throw new Error('Scrie ce trebuie plătit.');
  if (!Number.isFinite(d.amountMinor) || d.amountMinor <= 0) throw new Error('Suma trebuie să fie pozitivă.');
  const o: Obligation = {
    ...store.base(actor === 'milo' ? 'milo' : 'manual'), title: d.title.trim(), amountMinor: d.amountMinor, currency: CURRENCY, dueDate: d.dueDate,
    recurrenceRule: d.recurrenceRule ?? null, accountId: d.accountId, categoryId: d.categoryId, direction: d.direction ?? 'out', kind: d.kind ?? (d.direction === 'in' ? 'income' : 'bill'),
    variable: !!d.variable, status: 'pending', paidTransactionId: null,
  };
  o.seriesId = o.id;
  await store.commit({ actor, kind: 'obligation.create', description: `${o.direction === 'in' ? 'Venit așteptat' : 'Obligație'}: ${o.title}`, ops: [{ type: 'put', collection: 'obligations', record: o }] });
  return o;
}

export async function updateObligation(store: Store, o: Obligation, changes: Partial<Obligation>) {
  return store.commit({ actor: 'user', kind: 'obligation.update', description: `Modificat: ${changes.title ?? o.title}`, ops: [{ type: 'patch', collection: 'obligations', id: o.id, changes, expectedVersion: o.version }] });
}

/**
 * Marchează o obligație ca plătită (sau un venit ca încasat): creează O SINGURĂ tranzacție legată,
 * iar pentru cele recurente programează următoarea scadență. Reminderul se anulează automat.
 */
export async function settleObligation(store: Store, o: Obligation, opts: { accountId: ID; amountMinor?: number; date: LocalDate }, actor: Actor = 'user') {
  if (o.status !== 'pending') throw new Error('E deja marcată.');
  const amount = opts.amountMinor ?? o.amountMinor;
  const d: TxDraft = { type: (o.direction ?? 'out') === 'in' ? 'income' : 'expense', amountMinor: amount, accountId: opts.accountId, date: opts.date, categoryId: o.categoryId, merchant: o.title, obligationId: o.id };
  const err = validateTx(store, d);
  if (err) throw new Error(err);
  const t = txRecord(store, d, actor);
  const ops: Op[] = [
    { type: 'put', collection: 'transactions', record: t },
    { type: 'patch', collection: 'obligations', id: o.id, changes: { status: 'paid', paidTransactionId: t.id }, expectedVersion: o.version },
  ];
  const next = nextDue(o.dueDate, o.recurrenceRule);
  if (next && !live(store.all('obligations')).some((x) => x.seriesId === (o.seriesId ?? o.id) && x.dueDate === next)) {
    const n: Obligation = { ...o, ...store.base(o.source), dueDate: next, status: 'pending', paidTransactionId: null, seriesId: o.seriesId ?? o.id };
    ops.push({ type: 'put', collection: 'obligations', record: n });
  }
  const entry = await store.commit({ actor, kind: 'obligation.settle', description: `${(o.direction ?? 'out') === 'in' ? 'Încasat' : 'Plătit'}: ${o.title} (${fmtMoney(amount)})`, ops });
  return { entry, transactionId: t.id };
}

export async function cancelObligation(store: Store, o: Obligation, allFuture = false) {
  const ops: Op[] = [{ type: 'patch', collection: 'obligations', id: o.id, changes: { status: 'cancelled' } }];
  if (allFuture) for (const x of live(store.all('obligations')).filter((x) => x.seriesId === (o.seriesId ?? o.id) && x.id !== o.id && x.status === 'pending')) ops.push({ type: 'patch', collection: 'obligations', id: x.id, changes: { status: 'cancelled' } });
  return store.commit({ actor: 'user', kind: 'obligation.cancel', description: `Anulat: ${o.title}`, ops });
}

/* Economii */

export function savedAmount(g: SavingGoal) {
  return (g.contributions ?? []).reduce((s, c) => s + c.amountMinor, 0);
}

export async function createSavingGoal(store: Store, d: { title: string; targetMinor: number; deadline?: LocalDate | null; accountId?: ID }, actor: Actor = 'user') {
  if (!d.title.trim()) throw new Error('Scrie pentru ce economisești.');
  if (!Number.isFinite(d.targetMinor) || d.targetMinor <= 0) throw new Error('Ținta trebuie să fie pozitivă.');
  const g: SavingGoal = { ...store.base(actor === 'milo' ? 'milo' : 'manual'), title: d.title.trim(), targetMinor: d.targetMinor, currency: CURRENCY, deadline: d.deadline ?? null, accountId: d.accountId, contributions: [], status: 'active' };
  await store.commit({ actor, kind: 'saving.create', description: `Economii: ${g.title}`, ops: [{ type: 'put', collection: 'savingGoals', record: g }] });
  return g;
}

/**
 * Contribuție explicită. Dacă obiectivul are un cont de economii și indici contul sursă,
 * se înregistrează și transferul (nu e cheltuială).
 */
export async function contribute(store: Store, g: SavingGoal, amountMinor: number, date: LocalDate, fromAccountId?: ID, note?: string, actor: Actor = 'user') {
  if (!Number.isFinite(amountMinor) || amountMinor === 0) throw new Error('Suma nu e validă.');
  if (amountMinor < 0 && savedAmount(g) + amountMinor < 0) throw new Error('Nu poți retrage mai mult decât ai economisit.');
  const ops: Op[] = [];
  let transactionId: ID | null = null;
  if (fromAccountId && g.accountId && fromAccountId !== g.accountId) {
    const d: TxDraft = amountMinor > 0
      ? { type: 'transfer', amountMinor, accountId: fromAccountId, toAccountId: g.accountId, date, savingGoalId: g.id, note: `Economii: ${g.title}` }
      : { type: 'transfer', amountMinor: -amountMinor, accountId: g.accountId, toAccountId: fromAccountId, date, savingGoalId: g.id, note: `Retragere: ${g.title}` };
    const err = validateTx(store, d);
    if (err) throw new Error(err);
    const t = txRecord(store, d, actor);
    transactionId = t.id;
    ops.push({ type: 'put', collection: 'transactions', record: t });
  }
  const c = { id: newId(), date, amountMinor, note: note?.trim() || undefined, transactionId };
  const contributions = [...(g.contributions ?? []), c];
  const done = contributions.reduce((s, x) => s + x.amountMinor, 0) >= g.targetMinor;
  ops.push({ type: 'patch', collection: 'savingGoals', id: g.id, changes: { contributions, status: done ? 'done' : 'active' } });
  return store.commit({ actor, kind: 'saving.contribute', description: `${amountMinor > 0 ? 'Contribuție' : 'Retragere'}: ${g.title} (${fmtMoney(Math.abs(amountMinor))})`, ops });
}

export function categoryName(cats: FinanceCategory[], id?: ID | null) {
  return (id && cats.find((c) => c.id === id)?.name) || 'Necategorisit';
}

/** Ultimele 6 luni: venituri și cheltuieli (pentru rapoarte). */
export function lastMonths(txs: Transaction[], today: LocalDate, n = 6) {
  const cur = monthOf(today);
  return Array.from({ length: n }, (_, i) => addMonths(cur, i - n + 1)).map((m) => ({ month: m, ...monthSummary(txs, m) }));
}

/* ---------- Remindere ---------- */

/** Facturi neplătite: cu o zi înainte și în ziua scadenței (09:00); bugete aproape depășite: o dată pe lună. Plătit → dispare. */
export function financeReminderItems(obligations: Obligation[], budgetsSt: BudgetStatus[], cats: FinanceCategory[], today: LocalDate, proactive: boolean) {
  const out: { key: string; date: LocalDate; time: string; title: string; body: string; url: string }[] = [];
  for (const o of live(obligations)) {
    if (o.status !== 'pending' || (o.direction ?? 'out') !== 'out') continue;
    for (const [d, label] of [[addDays(o.dueDate, -1), 'mâine'], [o.dueDate, 'azi']] as const) {
      if (d < today || d > addDays(today, 3)) continue;
      out.push({ key: `bill:${o.id}:${d}`, date: d, time: '09:00', title: `De plătit ${label}: ${o.title}`, body: `${fmtMoney(o.amountMinor)}${o.variable ? ' (estimare)' : ''} · Marchează „Plătit” după ce plătești.`, url: '/finance' });
    }
  }
  if (proactive) {
    for (const b of budgetsSt) {
      if (b.level === 'ok') continue;
      const name = categoryName(cats, b.categoryId);
      out.push({ key: `budget:${b.categoryId}:${monthOf(today)}:${b.level}`, date: today, time: '19:00', title: b.level === 'over' ? `Buget depășit: ${name}` : `Buget aproape atins: ${name}`, body: `${fmtMoney(b.spent)} din ${fmtMoney(b.limit)} luna aceasta.`, url: '/finance' });
    }
  }
  return out;
}
