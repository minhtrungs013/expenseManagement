import { fromISODate, inRange, monthRange, toISODate } from './dates';
import type { Account, Budget, CategoryType, DateRange, ISODate, Money, Transaction } from './types';

/**
 * Balance of every account = initial balance + effect of all its transactions.
 * This is the single source of truth for balance math; balances are never stored.
 */
export function computeBalances(accounts: Account[], txs: Transaction[]): Map<number, Money> {
  const balances = new Map<number, Money>();
  for (const a of accounts) balances.set(a.id, a.initialBalance);
  const add = (id: number | null, delta: Money) => {
    if (id != null && balances.has(id)) balances.set(id, balances.get(id)! + delta);
  };
  for (const tx of txs) {
    if (tx.type === 'income') add(tx.accountId, tx.amount);
    else if (tx.type === 'expense') add(tx.accountId, -tx.amount);
    else {
      add(tx.fromAccountId, -tx.amount);
      add(tx.toAccountId, tx.amount);
    }
  }
  return balances;
}

/** Signed effect of a transaction on one account's balance; 0 when the account is not involved. */
export function accountDelta(tx: Transaction, accountId: number): Money {
  if (tx.type === 'transfer') return tx.toAccountId === accountId ? tx.amount : tx.fromAccountId === accountId ? -tx.amount : 0;
  if (tx.accountId !== accountId) return 0;
  return tx.type === 'income' ? tx.amount : -tx.amount;
}

export interface AccountFlow {
  income: Money;
  expense: Money;
  transferIn: Money;
  transferOut: Money;
  /** Change of the account's balance over the period. */
  net: Money;
}

/** Money in and out of one account in a range, split by kind. */
export function accountFlow(txs: Transaction[], accountId: number, range: DateRange): AccountFlow {
  const f: AccountFlow = { income: 0, expense: 0, transferIn: 0, transferOut: 0, net: 0 };
  for (const tx of txs) {
    if (!inRange(tx.date, range)) continue;
    if (tx.type === 'transfer') {
      if (tx.toAccountId === accountId) f.transferIn += tx.amount;
      else if (tx.fromAccountId === accountId) f.transferOut += tx.amount;
    } else if (tx.accountId === accountId) {
      if (tx.type === 'income') f.income += tx.amount;
      else f.expense += tx.amount;
    }
  }
  f.net = f.income + f.transferIn - f.expense - f.transferOut;
  return f;
}

const sumBalances = (accounts: Account[], balances: Map<number, Money>) => accounts.reduce((sum, a) => sum + (balances.get(a.id) ?? 0), 0);

/**
 * Spendable total: active, non-savings accounts only.
 * Archived accounts are kept for history; savings accounts are reported by `savingsBalance`.
 */
export function totalBalance(accounts: Account[], balances: Map<number, Money>): Money {
  return sumBalances(accounts.filter((a) => a.isActive && !a.isSavings), balances);
}

/** Money set aside in active savings accounts, kept apart from the spendable total. */
export function savingsBalance(accounts: Account[], balances: Map<number, Money>): Money {
  return sumBalances(accounts.filter((a) => a.isActive && a.isSavings), balances);
}

export interface PeriodSummary {
  income: Money;
  expense: Money;
  net: Money;
  /** null when there is no income in the period */
  savingRate: number | null;
}

/** Income and expense for a period. Transfers are never counted. */
export function summarize(txs: Transaction[], range: DateRange): PeriodSummary {
  let income = 0;
  let expense = 0;
  for (const tx of txs) {
    if (!inRange(tx.date, range)) continue;
    if (tx.type === 'income') income += tx.amount;
    else if (tx.type === 'expense') expense += tx.amount;
  }
  const net = income - expense;
  return { income, expense, net, savingRate: savingRate(income, expense) };
}

export function savingRate(income: Money, expense: Money): number | null {
  if (income <= 0) return null;
  return ((income - expense) / income) * 100;
}

/** Income or expense totals per category in a range, largest first. Transfers are never counted. */
export function totalsByCategory(txs: Transaction[], range: DateRange, type: CategoryType): { categoryId: number; total: Money }[] {
  const totals = new Map<number, Money>();
  for (const tx of txs) {
    if (tx.type !== type || tx.categoryId == null || !inRange(tx.date, range)) continue;
    totals.set(tx.categoryId, (totals.get(tx.categoryId) ?? 0) + tx.amount);
  }
  return [...totals.entries()].map(([categoryId, total]) => ({ categoryId, total })).sort((a, b) => b.total - a.total);
}

export function expensesByCategory(txs: Transaction[], range: DateRange): { categoryId: number; total: Money }[] {
  return totalsByCategory(txs, range, 'expense');
}

// ---------- Budgets ----------

export type BudgetStatus = 'normal' | 'warning' | 'exceeded';

export const BUDGET_WARNING_RATIO = 0.8;

/** < 80% normal, 80–99% warning, ≥ 100% exceeded */
export function budgetStatus(spent: Money, limit: Money): BudgetStatus {
  if (limit <= 0) return spent > 0 ? 'exceeded' : 'normal';
  const ratio = spent / limit;
  if (ratio >= 1) return 'exceeded';
  if (ratio >= BUDGET_WARNING_RATIO) return 'warning';
  return 'normal';
}

export interface BudgetProgress {
  budget: Budget;
  spent: Money;
  remaining: Money;
  /** 0–100+, can exceed 100 */
  percent: number;
  status: BudgetStatus;
}

/** Spent = sum of expense transactions in the budget's category within the range. */
export function budgetProgress(budget: Budget, txs: Transaction[], range: DateRange): BudgetProgress {
  let spent = 0;
  for (const tx of txs) {
    if (tx.type === 'expense' && tx.categoryId === budget.categoryId && inRange(tx.date, range)) spent += tx.amount;
  }
  const percent = budget.amount > 0 ? (spent / budget.amount) * 100 : 0;
  return {
    budget,
    spent,
    remaining: budget.amount - spent,
    percent,
    status: budgetStatus(spent, budget.amount),
  };
}

// ---------- Trend ----------

export type Granularity = 'week' | 'month' | 'year';

export interface TrendBucket {
  label: string;
  range: DateRange;
  income: Money;
  expense: Money;
}

function bucketRanges(granularity: Granularity, anchor: ISODate, count: number): { label: string; range: DateRange }[] {
  const a = fromISODate(anchor);
  const out: { label: string; range: DateRange }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    if (granularity === 'month') {
      const d = new Date(a.getFullYear(), a.getMonth() - i, 1);
      out.push({ label: `T${d.getMonth() + 1}`, range: monthRange(d.getFullYear(), d.getMonth()) });
    } else if (granularity === 'year') {
      const y = a.getFullYear() - i;
      out.push({ label: String(y), range: { from: `${y}-01-01`, to: `${y}-12-31` } });
    } else {
      // Weeks start on Monday.
      const monday = new Date(a);
      monday.setDate(a.getDate() - ((a.getDay() + 6) % 7) - i * 7);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      out.push({
        label: `${monday.getDate()}/${monday.getMonth() + 1}`,
        range: { from: toISODate(monday), to: toISODate(sunday) },
      });
    }
  }
  return out;
}

export function trend(txs: Transaction[], granularity: Granularity, anchor: ISODate, count: number): TrendBucket[] {
  return bucketRanges(granularity, anchor, count).map(({ label, range }) => {
    const s = summarize(txs, range);
    return { label, range, income: s.income, expense: s.expense };
  });
}
