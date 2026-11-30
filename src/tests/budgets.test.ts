import { describe, expect, it } from "vitest";
import { compareBudgets, fiscalYearRange } from "@/lib/accounting/budgets";
import type { Account, JournalEntry } from "@/lib/accounting/types";

const accounts: Account[] = [
  { id: "a1", code: "1020", name: "البنك", type: "asset", subtype: "bank", isActive: true },
  { id: "a2", code: "4010", name: "المبيعات", type: "revenue", subtype: "sales", isActive: true },
  { id: "a3", code: "4020", name: "مردودات المبيعات", type: "revenue", subtype: "sales_returns", isActive: true, isContra: true },
  { id: "a4", code: "6010", name: "الرواتب", type: "expense", subtype: "admin_expense", isActive: true },
  { id: "a5", code: "6020", name: "الإيجار", type: "expense", subtype: "admin_expense", isActive: true },
  { id: "a6", code: "6030", name: "مصروف بلا موازنة", type: "expense", subtype: "admin_expense", isActive: true },
];

function entry(
  id: string,
  date: string,
  lines: Array<{ code: string; debit?: number; credit?: number }>,
  status: "posted" | "draft" = "posted",
): JournalEntry {
  return {
    id,
    entryNumber: id.toUpperCase(),
    date,
    description: "قيد اختبار",
    source: "manual",
    status,
    currency: "SAR",
    lines: lines.map((line, index) => ({
      id: `${id}-l${index}`,
      entryId: id,
      accountCode: line.code,
      debit: line.debit ?? 0,
      credit: line.credit ?? 0,
      description: "قيد اختبار",
    })),
  };
}

const entries: JournalEntry[] = [
  entry("e1", "2025-02-01", [{ code: "1020", debit: 120000 }, { code: "4010", credit: 120000 }]),
  entry("e2", "2025-03-01", [{ code: "4020", debit: 20000 }, { code: "1020", credit: 20000 }]),
  entry("e3", "2025-04-01", [{ code: "6010", debit: 12000 }, { code: "1020", credit: 12000 }]),
  entry("e4", "2025-05-01", [{ code: "6020", debit: 9000 }, { code: "1020", credit: 9000 }]),
  entry("e5", "2025-06-01", [{ code: "6030", debit: 5000 }, { code: "1020", credit: 5000 }]),
  entry("e6", "2024-12-31", [{ code: "6010", debit: 99000 }, { code: "1020", credit: 99000 }]),
  entry("e7", "2025-07-01", [{ code: "6010", debit: 77000 }, { code: "1020", credit: 77000 }], "draft"),
];

const ledger = { accounts, entries };

const budgets = [
  { accountCode: "4010", fiscalYear: 2025, amount: 100000 },
  { accountCode: "4020", fiscalYear: 2025, amount: 25000 },
  { accountCode: "6010", fiscalYear: 2025, amount: 10000 },
  { accountCode: "6020", fiscalYear: 2025, amount: 9000 },
  { accountCode: "9999", fiscalYear: 2025, amount: 1000 },
];

describe("نطاق السنة المالية", () => {
  it("يحسب السنة الميلادية", () => {
    expect(fiscalYearRange(2025, "2025-01-01")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });

  it("يحسب السنة المالية غير الميلادية", () => {
    expect(fiscalYearRange(2025, "2025-07-01")).toEqual({ from: "2025-07-01", to: "2026-06-30" });
  });

  it("يتعامل مع فبراير في سنة كبيسة", () => {
    expect(fiscalYearRange(2024, "2024-03-01")).toEqual({ from: "2024-03-01", to: "2025-02-28" });
  });
});

describe("مقارنة الموازنة بالفعلي", () => {
  const result = compareBudgets({ ledger, budgets, fiscalYear: 2025, fiscalYearStart: "2025-01-01" });

  it("يحسب الفعلي من حركة الفترة فقط دون الأرصدة الافتتاحية ولا القيود غير المرحّلة", () => {
    const salaries = result.lines.find((line) => line.accountCode === "6010");
    expect(salaries?.actual.toNumber()).toBe(12000);
  });

  it("يعلّم تجاوز موازنة المصروف", () => {
    const salaries = result.lines.find((line) => line.accountCode === "6010");
    expect(salaries?.budget.toNumber()).toBe(10000);
    expect(salaries?.variance.toNumber()).toBe(2000);
    expect(salaries?.status).toBe("over");
    expect(salaries?.favorable).toBe(false);
    expect(salaries?.utilization).toBe(120);
  });

  it("يعلّم المصروف المطابق للموازنة", () => {
    const rent = result.lines.find((line) => line.accountCode === "6020");
    expect(rent?.status).toBe("on_track");
    expect(rent?.variance.toNumber()).toBe(0);
    expect(rent?.utilization).toBe(100);
  });

  it("يجعل الإيراد فوق الموازنة في الاتجاه المرغوب", () => {
    const sales = result.lines.find((line) => line.accountCode === "4010");
    expect(sales?.actual.toNumber()).toBe(120000);
    expect(sales?.variance.toNumber()).toBe(20000);
    expect(sales?.status).toBe("on_track");
    expect(sales?.favorable).toBe(true);
  });

  it("يقرأ الحسابات المقابلة بمقدار موجب", () => {
    const returns = result.lines.find((line) => line.accountCode === "4020");
    expect(returns?.actual.toNumber()).toBe(20000);
    expect(returns?.variance.toNumber()).toBe(-5000);
    expect(returns?.status).toBe("under");
  });

  it("يبلغ بالحسابات غير الموجودة في الدليل", () => {
    expect(result.unknownAccounts).toEqual(["9999"]);
  });

  it("يبلغ بالحسابات ذات الحركة بلا موازنة", () => {
    expect(result.unbudgetedAccounts).toEqual(["6030"]);
  });

  it("يجمع الإيرادات والمصروفات", () => {
    expect(result.revenue.budget.toNumber()).toBe(125000);
    expect(result.revenue.actual.toNumber()).toBe(140000);
    expect(result.revenue.variance.toNumber()).toBe(15000);
    expect(result.expense.budget.toNumber()).toBe(19000);
    expect(result.expense.actual.toNumber()).toBe(21000);
    expect(result.expense.variance.toNumber()).toBe(2000);
  });

  it("يظهر حسابات الموازنة بلا حركة بفعلي صفر", () => {
    const empty = compareBudgets({
      ledger,
      budgets: [{ accountCode: "6020", fiscalYear: 2024, amount: 5000 }],
      fiscalYear: 2024,
      fiscalYearStart: "2024-01-01",
    });
    const rent = empty.lines[0];
    expect(rent.actual.toNumber()).toBe(0);
    expect(rent.utilization).toBe(0);
  });

  it("يعلّم الموازنة الصفرية بلا نسبة استهلاك", () => {
    const zero = compareBudgets({
      ledger,
      budgets: [{ accountCode: "6010", fiscalYear: 2025, amount: 0 }],
      fiscalYear: 2025,
      fiscalYearStart: "2025-01-01",
    });
    expect(zero.lines[0].status).toBe("no_budget");
    expect(zero.lines[0].utilization).toBeNull();
    expect(zero.lines[0].favorable).toBeNull();
  });

  it("يستبعد موازنة سنة أخرى من المقارنة", () => {
    const other = compareBudgets({
      ledger,
      budgets: [{ accountCode: "4010", fiscalYear: 2026, amount: 5000 }],
      fiscalYear: 2025,
      fiscalYearStart: "2025-01-01",
    });
    expect(other.lines).toHaveLength(0);
    expect(other.hasBudgets).toBe(false);
  });
});
