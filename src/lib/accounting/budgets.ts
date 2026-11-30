import Decimal from "decimal.js";
import { computeMovements } from "./engine";
import { dec, round2 } from "./money";
import type { AccountType, Ledger } from "./types";

/** سطر موازنة سنوي لحساب واحد. */
export interface BudgetRecord {
  accountCode: string;
  fiscalYear: number;
  amount: number;
  note?: string | null;
}

export type BudgetStatus = "on_track" | "over" | "under" | "no_budget";

export interface BudgetComparisonLine {
  accountCode: string;
  accountName: string;
  type: AccountType;
  budget: Decimal;
  /** النشاط الفعلي في الفترة بموجب اتجاه الحساب الطبيعي (موجب دائماً). */
  actual: Decimal;
  /** الفعلي − الموازنة. */
  variance: Decimal;
  /** نسبة الاستهلاك من الموازنة (٪)؛ null عند غياب موازنة موجبة. */
  utilization: number | null;
  /** هل الفرق في الاتجاه المرغوب؟ الإيراد فوق الموازنة والمصروف تحتها مرغوبان. */
  favorable: boolean | null;
  status: BudgetStatus;
}

export interface BudgetComparisonTotals {
  budget: Decimal;
  actual: Decimal;
  variance: Decimal;
}

export interface BudgetComparison {
  fiscalYear: number;
  from: string;
  to: string;
  lines: BudgetComparisonLine[];
  revenue: BudgetComparisonTotals;
  expense: BudgetComparisonTotals;
  /** حسابات في الموازنة غير موجودة في دليل الحسابات. */
  unknownAccounts: string[];
  /** حسابات لها حركة في الفترة وبلا موازنة — تُعرض للتنبيه لا للاحتساب. */
  unbudgetedAccounts: string[];
  hasBudgets: boolean;
}

const TOLERANCE = new Decimal("0.01");

/** نطاق السنة المالية انطلاقاً من تاريخ بداية السنة المالية للشركة. */
export function fiscalYearRange(fiscalYear: number, fiscalYearStart: string): { from: string; to: string } {
  const monthDay = fiscalYearStart.slice(5, 10);
  const from = `${fiscalYear}-${monthDay}`;
  const next = `${fiscalYear + 1}-${monthDay}`;
  const end = new Date(`${next}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return { from, to: end.toISOString().slice(0, 10) };
}

/** السنة المالية التي يقع فيها تاريخ معيّن، بحسب بداية سنة الشركة. */
export function fiscalYearOf(date: string, fiscalYearStart: string): number {
  const year = Number(date.slice(0, 4));
  const startMonthDay = fiscalYearStart.slice(5, 10);
  return date.slice(5, 10) >= startMonthDay ? year : year - 1;
}

/**
 * النشاط بموجب طبيعة الحساب: الإيراد موجب بالدائن، والمصروف موجب بالمدين،
 * والحسابات المقابلة (مردودات، مجمع إهلاك) تُقلب لتبقى الموجبة مقداراً متوقعاً.
 */
function activityAmount(
  account: { type: AccountType; isContra?: boolean },
  debit: Decimal,
  credit: Decimal,
): Decimal {
  const debitPositive = account.type === "asset" || account.type === "expense";
  const net = debitPositive ? debit.minus(credit) : credit.minus(debit);
  return round2(account.isContra ? net.negated() : net);
}

/**
 * مقارنة الموازنة السنوية بالفعلي. الفعلي من القيود المرحّلة داخل النطاق فقط،
 * ولا يُقدَّر أي رقم غائب: الحساب بلا حركة يظهر بفعلي صفر.
 */
export function compareBudgets({
  ledger,
  budgets,
  fiscalYear,
  fiscalYearStart,
  range,
}: {
  ledger: Pick<Ledger, "accounts" | "entries">;
  budgets: BudgetRecord[];
  fiscalYear: number;
  fiscalYearStart: string;
  range?: { from: string; to: string };
}): BudgetComparison {
  const period = range ?? fiscalYearRange(fiscalYear, fiscalYearStart);
  const { movements } = computeMovements(ledger, period);
  const accounts = new Map(ledger.accounts.map((account) => [account.code, account]));

  const yearBudgets = budgets.filter((budget) => budget.fiscalYear === fiscalYear);
  const unknownAccounts: string[] = [];
  const lines: BudgetComparisonLine[] = [];

  for (const budget of yearBudgets) {
    const account = accounts.get(budget.accountCode);
    if (!account) {
      unknownAccounts.push(budget.accountCode);
      continue;
    }
    const movement = movements.get(budget.accountCode);
    // حركة الفترة فقط: الأرصدة الافتتاحية ليست نشاطاً ولا تُقارن بموازنة السنة.
    const actual = movement ? activityAmount(account, movement.debit, movement.credit) : dec(0);
    const budgetAmount = round2(dec(budget.amount));
    const variance = round2(actual.minus(budgetAmount));

    const utilization = budgetAmount.gt(0) ? Math.round(actual.div(budgetAmount).times(1000).toNumber()) / 10 : null;

    let status: BudgetStatus;
    let favorable: boolean | null;
    if (budgetAmount.lte(TOLERANCE)) {
      status = "no_budget";
      favorable = null;
    } else if (account.type === "revenue") {
      status = variance.lt(TOLERANCE.negated()) ? "under" : "on_track";
      favorable = variance.gte(TOLERANCE.negated());
    } else {
      status = variance.gt(TOLERANCE) ? "over" : "on_track";
      favorable = variance.lte(TOLERANCE);
    }

    lines.push({
      accountCode: account.code,
      accountName: account.name,
      type: account.type,
      budget: budgetAmount,
      actual,
      variance,
      utilization,
      favorable,
      status,
    });
  }

  lines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));

  const sumOf = (type: AccountType): BudgetComparisonTotals => {
    const subset = lines.filter((line) => line.type === type);
    const budget = subset.reduce((acc, line) => acc.plus(line.budget), dec(0));
    const actual = subset.reduce((acc, line) => acc.plus(line.actual), dec(0));
    return { budget: round2(budget), actual: round2(actual), variance: round2(actual.minus(budget)) };
  };

  const budgetedCodes = new Set(lines.map((line) => line.accountCode));
  const unbudgetedAccounts = [...movements.entries()]
    .filter(([code, movement]) => {
      const account = accounts.get(code);
      if (!account || budgetedCodes.has(code)) return false;
      if (account.type !== "revenue" && account.type !== "expense") return false;
      return !movement.debit.plus(movement.credit).isZero();
    })
    .map(([code]) => code)
    .sort();

  return {
    fiscalYear,
    from: period.from,
    to: period.to,
    lines,
    revenue: sumOf("revenue"),
    expense: sumOf("expense"),
    unknownAccounts,
    unbudgetedAccounts,
    hasBudgets: lines.length > 0,
  };
}
