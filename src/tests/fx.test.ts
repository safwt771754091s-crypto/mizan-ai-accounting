import { describe, expect, it } from "vitest";
import { buildTrialBalance, validateEntry } from "@/lib/accounting/engine";
import { convertToBase, fxRateOf, isForeignEntry, normalizeCurrency } from "@/lib/accounting/fx";
import { detectAuditFindings } from "@/lib/accounting/findings";
import { buildFinancialAnalysis } from "@/lib/accounting/ratios";
import { buildIncomeStatement } from "@/lib/accounting/statements";
import type { Account, JournalEntry, Ledger } from "@/lib/accounting/types";

const accounts: Account[] = [
  { id: "c1", code: "1010", name: "النقدية", type: "asset", subtype: "cash", isActive: true },
  { id: "c2", code: "4010", name: "المبيعات", type: "revenue", subtype: "sales", isActive: true },
  { id: "c3", code: "6010", name: "الرواتب", type: "expense", subtype: "admin_expense", isActive: true },
];

function entry(
  id: string,
  debitCode: string,
  creditCode: string,
  amount: string | number,
  extra: Partial<JournalEntry> = {},
): JournalEntry {
  return {
    id,
    entryNumber: `JE-${id}`,
    date: "2025-03-01",
    description: "قيد اختبار",
    source: "manual",
    status: "posted",
    ...extra,
    lines: [
      { id: `${id}-d`, accountCode: debitCode, debit: amount, credit: 0 },
      { id: `${id}-c`, accountCode: creditCode, debit: 0, credit: amount },
    ],
  };
}

function ledgerOf(entries: JournalEntry[], currency = "SAR"): Ledger {
  return { accounts, entries, currency };
}

const range = { from: "2025-01-01", to: "2025-12-31" };

describe("سعر الصرف: قواعد التحويل", () => {
  it("يعتبر القيد بعملة الأساس بسعر 1 وصالحاً", () => {
    const fx = fxRateOf({ currency: "SAR" }, "SAR");
    expect(fx.valid).toBe(true);
    expect(fx.rate.toNumber()).toBe(1);
  });

  it("يعتبر غياب العملة عملة الأساس", () => {
    const fx = fxRateOf({}, "SAR");
    expect(fx.currency).toBe("SAR");
    expect(fx.valid).toBe(true);
  });

  it("يقبل سعراً موجباً للعملة الأجنبية", () => {
    const fx = fxRateOf({ currency: "usd", exchangeRate: "3.75" }, "SAR");
    expect(fx.currency).toBe("USD");
    expect(fx.valid).toBe(true);
    expect(fx.rate.toNumber()).toBe(3.75);
  });

  it("يرفض السعر المفقود والصفر والسالب وغير الرقمي", () => {
    for (const exchangeRate of [undefined, null, "", "0", 0, "-2", "abc"]) {
      const fx = fxRateOf({ currency: "USD", exchangeRate: exchangeRate as never }, "SAR");
      expect(fx.valid).toBe(false);
    }
  });

  it("لا يخلط العملات ويرفض التحويل بلا سعر", () => {
    expect(isForeignEntry({ currency: "USD" }, "SAR")).toBe(true);
    expect(isForeignEntry({ currency: "SAR" }, "SAR")).toBe(false);
    expect(isForeignEntry({ currency: "sar" }, "SAR")).toBe(false);
    expect(normalizeCurrency(" usd ")).toBe("USD");
  });

  it("يحوّل المبلغ بدقة Decimal", () => {
    expect(convertToBase("1000", { currency: "USD", exchangeRate: "3.75" }, "SAR").toNumber()).toBe(3750);
    expect(convertToBase("1000", { currency: "SAR" }, "SAR").toNumber()).toBe(1000);
    // بلا سعر صالح يبقى المبلغ كما هو ولا يُخترع سعر.
    expect(convertToBase("1000", { currency: "USD" }, "SAR").toNumber()).toBe(1000);
  });

  it("يجمع بلا أخطاء عشرية", () => {
    const total = convertToBase("0.1", { currency: "USD", exchangeRate: "3" }, "SAR")
      .plus(convertToBase("0.2", { currency: "USD", exchangeRate: "3" }, "SAR"));
    expect(total.toNumber()).toBe(0.9);
  });
});

describe("ميزان المراجعة بعملات متعددة", () => {
  const ledger = ledgerOf([
    entry("1", "1010", "4010", "1000", { currency: "SAR" }),
    entry("2", "1010", "4010", "1000", { currency: "USD", exchangeRate: "2.5" }),
  ]);

  it("يحوّل القيد الأجنبي إلى عملة الأساس", () => {
    const trial = buildTrialBalance(ledger, range);
    const cash = trial.rows.find((row) => row.code === "1010");
    const sales = trial.rows.find((row) => row.code === "4010");
    expect(cash?.debit).toBe(3500); // 1000 + 1000×2.5
    expect(sales?.credit).toBe(3500);
  });

  it("يبقى الميزان متوازناً بعد التحويل", () => {
    const trial = buildTrialBalance(ledger, range);
    expect(trial.balanced).toBe(true);
    expect(trial.difference).toBe(0);
    expect(trial.foreignWithoutRate).toEqual([]);
  });

  it("لا يغيّر الأرقام حين تكون كل القيود بعملة الأساس", () => {
    const single = buildTrialBalance(ledgerOf([entry("1", "1010", "4010", "1000")]), range);
    expect(single.rows.find((row) => row.code === "1010")?.debit).toBe(1000);
  });

  it("يبلّغ عن القيد الأجنبي بلا سعر ويُبقي مبلغه دون تحويل", () => {
    const trial = buildTrialBalance(
      ledgerOf([entry("3", "1010", "4010", "1000", { currency: "USD" })]),
      range,
    );
    expect(trial.foreignWithoutRate).toEqual(["JE-3"]);
    expect(trial.rows.find((row) => row.code === "1010")?.debit).toBe(1000);
    expect(trial.balanced).toBe(true);
  });
});

describe("القوائم المالية بعملات متعددة", () => {
  const ledger = ledgerOf([
    entry("1", "1010", "4010", "1000", { currency: "USD", exchangeRate: "3.75" }),
    entry("2", "6010", "1010", "375", { currency: "SAR" }),
  ]);

  it("يعرض الإيرادات والمصروفات بعملة الأساس", () => {
    const income = buildIncomeStatement(ledger, range);
    expect(income.revenue).toBe(3750);
    expect(income.adminExpenses).toBe(375);
    expect(income.netProfit).toBe(3375);
  });

  it("يحذّر عند وجود قيد أجنبي بلا سعر صرف", () => {
    const income = buildIncomeStatement(
      ledgerOf([entry("9", "1010", "4010", "500", { currency: "USD" })]),
      range,
    );
    expect(income.warnings.some((w) => w.includes("بلا سعر صرف"))).toBe(true);
  });

  it("تحليل المصروفات يستخدم عملة الأساس", () => {
    const analysis = buildFinancialAnalysis(
      ledgerOf([entry("5", "6010", "1010", "100", { currency: "USD", exchangeRate: "3" })]),
      range,
    );
    const salaries = analysis.expenseBreakdown.find((row) => row.code === "6010");
    expect(salaries?.amount).toBe(300);
    expect(analysis.currency).toBe("SAR");
  });
});

describe("التحقق والفحص المحاسبي للعملات", () => {
  const foreignWithoutRate = entry("7", "1010", "4010", "1000", { currency: "USD" });

  it("يمنع ترحيل قيد أجنبي بلا سعر صرف", () => {
    const issues = validateEntry(foreignWithoutRate, accounts, { baseCurrency: "SAR" });
    const issue = issues.find((i) => i.code === "FOREIGN_WITHOUT_RATE");
    expect(issue?.severity).toBe("critical");
  });

  it("لا يعترض على قيد بعملة الأساس", () => {
    const issues = validateEntry(entry("8", "1010", "4010", "1000"), accounts, { baseCurrency: "SAR" });
    expect(issues.some((i) => i.code === "FOREIGN_WITHOUT_RATE")).toBe(false);
  });

  it("يسجّل ملاحظة بعملة أجنبية بلا سعر صرف", () => {
    const findings = detectAuditFindings(ledgerOf([foreignWithoutRate]), range);
    const finding = findings.find((f) => f.code === "CURRENCY_MISMATCH");
    expect(finding?.category).toBe("currency");
    expect(finding?.severity).toBe("high");
    expect(finding?.entryNumber).toBe("JE-7");
  });

  it("لا يسجّل ملاحظة حين يتوفر سعر صرف صالح", () => {
    const findings = detectAuditFindings(
      ledgerOf([entry("8", "1010", "4010", "1000", { currency: "USD", exchangeRate: "3.75" })]),
      range,
    );
    expect(findings.some((f) => f.code === "CURRENCY_MISMATCH")).toBe(false);
  });
});
