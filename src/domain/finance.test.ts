import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@/data/adapters/memory';
import { Store } from '@/data/store';
import {
  addTransaction, afterObligations, balance, balances, budgetStatus, contribute, createAccount, createObligation, createSavingGoal,
  deleteTransaction, ensureFinanceDefaults, forecast, monthSummary, nextDue, parseAmount, reconcile, savedAmount, setBudget, settleObligation,
} from './finance';

let store: Store;
beforeEach(async () => {
  store = new Store(new MemoryAdapter());
  await store.init();
  await ensureFinanceDefaults(store);
});
const cat = (name: string) => store.all('financeCategories').find((c) => c.name === name)!.id;
const txs = () => store.all('transactions');

describe('sume și date', () => {
  it('parsează formate românești', () => {
    expect(parseAmount('12,50')).toBe(1250);
    expect(parseAmount('1.234,5')).toBe(123450);
    expect(parseAmount('1234.50')).toBe(123450);
    expect(parseAmount('45 lei')).toBe(4500);
    expect(parseAmount('-3')).toBeNull();
  });
  it('scadența lunară respectă lunile scurte', () => {
    expect(nextDue('2027-01-31', 'monthly')).toBe('2027-02-28');
    expect(nextDue('2028-01-31', 'monthly')).toBe('2028-02-29');
    expect(nextDue('2026-12-15', 'yearly')).toBe('2027-12-15');
    expect(nextDue('2026-12-15', null)).toBeNull();
  });
});

describe('reguli de calcul', () => {
  it('transferul, retragerea de numerar și plata cardului de credit nu sunt venit/cheltuială', async () => {
    const bank = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 500000 });
    const cash = await createAccount(store, { name: 'Numerar', type: 'cash', openingBalanceMinor: 0 });
    const cc = await createAccount(store, { name: 'Card credit', type: 'credit_card', openingBalanceMinor: 0 });
    await addTransaction(store, { type: 'transfer', amountMinor: 20000, accountId: bank.id, toAccountId: cash.id, date: '2026-12-02' });
    await addTransaction(store, { type: 'expense', amountMinor: 30000, accountId: cc.id, date: '2026-12-03', categoryId: cat('Haine') });
    await addTransaction(store, { type: 'transfer', amountMinor: 30000, accountId: bank.id, toAccountId: cc.id, date: '2026-12-10' });
    const s = monthSummary(txs(), '2026-12');
    expect(s.expense).toBe(30000); // o singură dată, la cumpărare
    expect(s.income).toBe(0);
    const b = balances(store.all('accounts'), txs());
    expect(b.available).toBe(500000 - 30000); // 500 − 300 plată card (200 mutați în numerar rămân disponibili)
    expect(b.creditDebt).toBe(0);
  });

  it('rambursarea e legată de cheltuială și scade categoria; nu poate depăși cheltuiala', async () => {
    const bank = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 0 });
    const t = await addTransaction(store, { type: 'expense', amountMinor: 20000, accountId: bank.id, date: '2026-12-02', categoryId: cat('Haine') });
    await addTransaction(store, { type: 'refund', amountMinor: 5000, accountId: bank.id, date: '2026-12-05', refundOfId: t.id });
    expect(monthSummary(txs(), '2026-12').byCategory[0]).toEqual({ categoryId: cat('Haine'), amount: 15000 });
    await expect(addTransaction(store, { type: 'refund', amountMinor: 20000, accountId: bank.id, date: '2026-12-06', refundOfId: t.id })).rejects.toThrow(/depășește/);
  });

  it('tichetele au sold separat; reconcilierea nu e venit/cheltuială', async () => {
    const bank = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 100000 });
    await createAccount(store, { name: 'Tichete', type: 'meal_voucher', openingBalanceMinor: 60000 });
    await reconcile(store, bank, 95000, '2026-12-01');
    const b = balances(store.all('accounts'), txs());
    expect(b.available).toBe(95000);
    expect(b.vouchers).toBe(60000);
    expect(monthSummary(txs(), '2026-12').expense).toBe(0);
    expect(balance(store.get('accounts', bank.id)!, txs())).toBe(95000);
  });
});

describe('obligații', () => {
  it('plata creează o singură tranzacție, programează următoarea scadență și nu poate fi dublată', async () => {
    const bank = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 100000 });
    const o = await createObligation(store, { title: 'Internet', amountMinor: 5000, dueDate: '2026-12-04', recurrenceRule: 'monthly', categoryId: cat('Locuință & utilități') });
    expect(afterObligations(balances(store.all('accounts'), txs()), store.all('obligations'), '2026-12-01').remaining).toBe(95000);
    const { transactionId } = await settleObligation(store, store.get('obligations', o.id)!, { accountId: bank.id, date: '2026-12-03' });
    expect(store.get('obligations', o.id)!.status).toBe('paid');
    expect(store.all('obligations').find((x) => x.dueDate === '2027-01-04')).toBeTruthy();
    await expect(addTransaction(store, { type: 'expense', amountMinor: 5000, accountId: bank.id, date: '2026-12-03', obligationId: o.id })).rejects.toThrow(/deja o plată/);
    await deleteTransaction(store, store.get('transactions', transactionId)!);
    expect(store.get('obligations', o.id)!.status).toBe('pending');
  });

  it('bugetul vede cheltuiala efectivă și obligațiile planificate separat', async () => {
    const bank = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 0 });
    await setBudget(store, cat('Alimente'), '2026-12', 100000);
    await addTransaction(store, { type: 'expense', amountMinor: 85000, accountId: bank.id, date: '2026-12-10', categoryId: cat('Alimente') });
    const st = budgetStatus(store.all('budgets'), txs(), store.all('obligations'), '2026-12')[0];
    expect(st.level).toBe('near');
    expect(st.spent).toBe(85000);
  });
});

describe('economii și previziune', () => {
  it('economiile = contribuții explicite; transferul nu e cheltuială', async () => {
    const bank = await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 200000 });
    const sav = await createAccount(store, { name: 'Economii', type: 'savings', openingBalanceMinor: 0 });
    const g = await createSavingGoal(store, { title: 'Vacanță', targetMinor: 300000, accountId: sav.id });
    await contribute(store, g, 50000, '2026-12-01', bank.id);
    expect(savedAmount(store.get('savingGoals', g.id)!)).toBe(50000);
    expect(monthSummary(txs(), '2026-12').expense).toBe(0);
    expect(balances(store.all('accounts'), txs()).savings).toBe(50000);
  });

  it('previziunea include veniturile așteptate și obligațiile recurente', async () => {
    await createAccount(store, { name: 'BT', type: 'bank', openingBalanceMinor: 100000 });
    await createObligation(store, { title: 'Salariu', amountMinor: 500000, dueDate: '2026-12-10', recurrenceRule: 'monthly', direction: 'in' });
    await createObligation(store, { title: 'Chirie', amountMinor: 200000, dueDate: '2026-12-05', recurrenceRule: 'monthly' });
    const f = forecast(balances(store.all('accounts'), txs()), txs(), store.all('obligations'), '2026-12-01', 2);
    expect(f.months[0]).toMatchObject({ expectedIncome: 500000, obligations: 200000, endBalance: 400000 });
    expect(f.months[1].endBalance).toBe(700000);
    expect(f.assumptions.join(' ')).toMatch(/optimistă/);
  });
});
